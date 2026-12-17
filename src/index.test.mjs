import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { forgetTokens } from './gmail.mjs';
import { checkSender, MailConfigError, MailSendError, sendMail, variableFor } from './index.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  client_email: 'mailer@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const USER = JSON.stringify({
  type: 'authorized_user',
  client_id: 'id',
  client_secret: 'secret',
  refresh_token: 'refresh',
  email: 'me@example.org',
});
const ENV = { MAIL_GOOGLE_EXAMPLE_COM: SERVICE_ACCOUNT, MAIL_GOOGLE_EXAMPLE_ORG: USER };

/** A fake Google: answers the token and send endpoints from `answers` (by URL, in order), and records every call. */
const google = (answers = {}) => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers });
    const queue = answers[url];
    const next = queue?.length ? queue.shift() : null;
    if (next) return Response.json(next.body, { status: next.status });
    return url.includes('token')
      ? Response.json({ access_token: `token-${calls.length}`, expires_in: 3600 })
      : Response.json({ id: 'message-1' });
  };
  return { fetch, calls, pause: async () => {} };
};

const MAIL = { from: 'hotel@example.com', to: 'guest@example.net', subject: 'Hi', text: 'Hello' };
const decode = (call) => Buffer.from(JSON.parse(call.body).raw, 'base64url').toString();

beforeEach(forgetTokens);

test('names one variable per domain', () => {
  assert.equal(variableFor('hotel@trinserhof.at'), 'MAIL_GOOGLE_TRINSERHOF_AT');
  assert.equal(variableFor(' Praxis@Tier-und-Arzt.at '), 'MAIL_GOOGLE_TIER_UND_ARZT_AT');
  assert.throws(() => variableFor('nobody'), MailConfigError);
});

test('sends as a mailbox of a service account, signed for that mailbox', async () => {
  const fake = google();
  assert.deepEqual(await sendMail(MAIL, { env: ENV, ...fake }), { id: 'message-1' });
  const token = new URLSearchParams(fake.calls[0].body);
  assert.equal(token.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [header, claims, signature] = token.get('assertion').split('.');
  assert.ok(
    createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(publicKey, Buffer.from(signature, 'base64url')),
  );
  const claimed = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.equal(claimed.sub, 'hotel@example.com');
  assert.equal(claimed.iss, 'mailer@example.iam.gserviceaccount.com');
  assert.equal(claimed.scope, 'https://www.googleapis.com/auth/gmail.send');
  assert.equal(fake.calls[1].headers.authorization, 'Bearer token-1');
  assert.match(decode(fake.calls[1]), /^From: hotel@example\.com\r\nTo: guest@example\.net\r\n/);
});

test('sends as the one user of a login, and as no one else', async () => {
  const fake = google();
  await sendMail({ ...MAIL, from: 'me@example.org' }, { env: ENV, ...fake });
  const token = new URLSearchParams(fake.calls[0].body);
  assert.equal(token.get('grant_type'), 'refresh_token');
  assert.equal(token.get('refresh_token'), 'refresh');
  await assert.rejects(
    sendMail({ ...MAIL, from: 'other@example.org' }, { env: ENV, ...fake }),
    /MAIL_GOOGLE_EXAMPLE_ORG is the login of me@example\.org; it cannot send as other@example\.org/,
  );
});

test('says which variable is missing or wrong, before calling Google', async () => {
  const fake = google();
  await assert.rejects(
    sendMail({ ...MAIL, from: 'a@unknown.at' }, { env: ENV, ...fake }),
    /MAIL_GOOGLE_UNKNOWN_AT is not set, so nothing can be sent as a@unknown\.at/,
  );
  await assert.rejects(
    sendMail(MAIL, { env: { MAIL_GOOGLE_EXAMPLE_COM: 'nope' }, ...fake }),
    /MAIL_GOOGLE_EXAMPLE_COM is not JSON/,
  );
  await assert.rejects(
    sendMail(MAIL, { env: { MAIL_GOOGLE_EXAMPLE_COM: '{"type":"other"}' }, ...fake }),
    /has type other/,
  );
  await assert.rejects(sendMail({ ...MAIL, to: [] }, { env: ENV, ...fake }), /A mail needs to/);
  assert.equal(fake.calls.length, 0);
});

test('tries a temporary failure again, and a refusal never', async () => {
  const send = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
  const flaky = google({
    [send]: [
      { status: 503, body: {} },
      { status: 500, body: {} },
    ],
  });
  assert.deepEqual(await sendMail(MAIL, { env: ENV, ...flaky }), { id: 'message-1' });
  assert.equal(flaky.calls.filter(({ url }) => url === send).length, 3);

  forgetTokens();
  const refused = google({ [send]: [{ status: 403, body: { error: { message: 'Forbidden' } } }] });
  await assert.rejects(sendMail(MAIL, { env: ENV, ...refused }), (error) => {
    assert.ok(error instanceof MailSendError);
    assert.equal(error.temporary, false);
    assert.match(
      error.message,
      /Gmail refused the message from hotel@example\.com \(403: Forbidden\)/,
    );
    return true;
  });
  assert.equal(refused.calls.filter(({ url }) => url === send).length, 1);
});

test('names the delegation when Google refuses a service account', async () => {
  const fake = google({
    'https://oauth2.googleapis.com/token': [
      {
        status: 401,
        body: { error: 'unauthorized_client', error_description: 'Client is unauthorized' },
      },
    ],
  });
  await assert.rejects(
    sendMail(MAIL, { env: ENV, ...fake }),
    /Google refused MAIL_GOOGLE_EXAMPLE_COM for hotel@example\.com \(unauthorized_client: Client is unauthorized\): check the key and the domain-wide delegation/,
  );
});

test('keeps the token for the next mail', async () => {
  const fake = google();
  await sendMail(MAIL, { env: ENV, ...fake });
  await sendMail(MAIL, { env: ENV, ...fake });
  assert.equal(fake.calls.filter(({ url }) => url.includes('token')).length, 1);
});

test('checks a sender without sending', async () => {
  const fake = google();
  await checkSender('hotel@example.com', { env: ENV, ...fake });
  assert.equal(fake.calls.length, 1);
  assert.ok(fake.calls[0].url.includes('token'));
});

test('writes names, subjects, HTML and attachments as mail clients read them', async () => {
  const fake = google();
  await sendMail(
    {
      ...MAIL,
      fromName: 'Hotel Trinserhof, Tirol',
      to: ['a@example.net', 'b@example.net'],
      replyTo: 'guest@example.net',
      subject: 'Ihre Buchung: Bestätigung',
      html: '<p>Hello</p>',
      attachments: [{ filename: 'a.txt', contentType: 'text/plain', content: 'file' }],
    },
    { env: ENV, ...fake },
  );
  const message = decode(fake.calls[1]);
  assert.match(message, /^From: "Hotel Trinserhof, Tirol" <hotel@example\.com>\r\n/);
  assert.match(message, /\r\nTo: a@example\.net, b@example\.net\r\n/);
  assert.match(message, /\r\nReply-To: guest@example\.net\r\n/);
  assert.match(message, /\r\nSubject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/);
  assert.match(message, /Content-Type: multipart\/mixed/);
  assert.match(message, /Content-Type: multipart\/alternative/);
  assert.match(message, /Content-Disposition: attachment; filename="a\.txt"/);
  const subject = message.match(/Subject: =\?UTF-8\?B\?(.+?)\?=/)[1];
  assert.equal(Buffer.from(subject, 'base64').toString(), 'Ihre Buchung: Bestätigung');
});
