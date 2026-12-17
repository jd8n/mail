import { MailConfigError } from './errors.mjs';

/** The environment variable that holds the Google credential of an address's domain: `MAIL_GOOGLE_TRINSERHOF_AT` for `hotel@trinserhof.at`. */
export const variableFor = (address) => {
  const domain = String(address).trim().toLowerCase().split('@')[1];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain))
    throw new MailConfigError(`Not an email address: ${address}`);
  return `MAIL_GOOGLE_${domain.replace(/[.-]/g, '_').toUpperCase()}`;
};

/**
 * The credential to send as `address` with, from its domain's variable: Google's JSON key of a service account with
 * domain-wide delegation (`"type": "service_account"`, it may send as any mailbox of the domain), or the login of one
 * user (`"type": "authorized_user"` with `client_id`, `client_secret`, `refresh_token` and `email`, it may send as that
 * address only).
 */
export const readCredential = (address, env) => {
  const name = variableFor(address);
  const value = env[name];
  if (!value) throw new MailConfigError(`${name} is not set, so nothing can be sent as ${address}`);
  let credential;
  try {
    credential = JSON.parse(value);
  } catch {
    throw new MailConfigError(`${name} is not JSON: paste the whole credential file`);
  }
  if (credential?.type === 'service_account') {
    if (!credential.client_email || !credential.private_key)
      throw new MailConfigError(`${name} lacks client_email or private_key`);
    return {
      kind: 'service_account',
      name,
      clientEmail: credential.client_email,
      privateKey: credential.private_key,
    };
  }
  if (credential?.type === 'authorized_user') {
    const missing = ['client_id', 'client_secret', 'refresh_token', 'email'].filter(
      (key) => !credential[key],
    );
    if (missing.length) throw new MailConfigError(`${name} lacks ${missing.join(', ')}`);
    if (credential.email.toLowerCase() !== String(address).trim().toLowerCase())
      throw new MailConfigError(
        `${name} is the login of ${credential.email}; it cannot send as ${address}`,
      );
    return {
      kind: 'authorized_user',
      name,
      clientId: credential.client_id,
      clientSecret: credential.client_secret,
      refreshToken: credential.refresh_token,
    };
  }
  throw new MailConfigError(
    `${name} has type ${credential?.type}, not service_account or authorized_user`,
  );
};
