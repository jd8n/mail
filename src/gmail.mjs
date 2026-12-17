import { createSign } from 'node:crypto';
import { MailConfigError, MailSendError } from './errors.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const TIMEOUT_MS = 20000;

/** Access tokens by credential and mailbox, kept while a warm function lives. */
const tokens = new Map();

export const forgetTokens = () => tokens.clear();

const jwtFor = ({ clientEmail, privateKey }, address, nowSeconds) => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: clientEmail,
    sub: address,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  })}`;
  let signature;
  try {
    signature = createSign('RSA-SHA256').update(input).sign(privateKey);
  } catch (error) {
    throw new MailConfigError(`The private_key of ${clientEmail} is not a valid key`, {
      cause: error,
    });
  }
  return `${input}.${signature.toString('base64url')}`;
};

const tokenRequest = (credential, address, now) =>
  credential.kind === 'service_account'
    ? {
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwtFor(credential, address, Math.floor(now / 1000)),
      }
    : {
        grant_type: 'refresh_token',
        client_id: credential.clientId,
        client_secret: credential.clientSecret,
        refresh_token: credential.refreshToken,
      };

const call = async (fetcher, url, init, what) => {
  try {
    return await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new MailSendError(`${what}: Google could not be reached`, true, { cause: error });
  }
};

/** An access token to send as `address`, from the cache or from Google. */
export const accessToken = async (credential, address, { fetch: fetcher, now }) => {
  const key = `${credential.name}:${address}`;
  const cached = tokens.get(key);
  if (cached && cached.expires > now() + 60_000) return cached.value;
  const response = await call(
    fetcher,
    TOKEN_URL,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(tokenRequest(credential, address, now())),
    },
    `A token for ${address}`,
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason =
      [body.error, body.error_description].filter(Boolean).join(': ') || response.status;
    if (response.status === 400 || response.status === 401)
      throw new MailConfigError(
        credential.kind === 'service_account'
          ? `Google refused ${credential.name} for ${address} (${reason}): check the key and the domain-wide delegation of the scope ${SCOPE}`
          : `Google refused ${credential.name} (${reason}): sign in as ${address} again and replace its refresh_token`,
      );
    throw new MailSendError(
      `A token for ${address}: Google answered ${response.status} (${reason})`,
      response.status === 429 || response.status >= 500,
    );
  }
  if (!body.access_token)
    throw new MailSendError(`A token for ${address}: Google returned none`, true);
  tokens.set(key, { value: body.access_token, expires: now() + (body.expires_in ?? 3600) * 1000 });
  return body.access_token;
};

/** Hands `raw` to Gmail as `address`: the id Gmail gave the message. */
export const sendRaw = async (credential, address, raw, options) => {
  const token = await accessToken(credential, address, options);
  const response = await call(
    options.fetch,
    SEND_URL,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ raw }),
    },
    `Sending as ${address}`,
  );
  const body = await response.json().catch(() => ({}));
  if (response.ok) return { id: typeof body.id === 'string' ? body.id : null };
  if (response.status === 401) tokens.delete(`${credential.name}:${address}`);
  const reason = body.error?.message ?? response.status;
  throw new MailSendError(
    `Gmail refused the message from ${address} (${response.status}: ${reason})`,
    response.status === 401 || response.status === 429 || response.status >= 500,
  );
};
