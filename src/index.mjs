import { readCredential, variableFor } from './credentials.mjs';
import { MailConfigError, MailSendError } from './errors.mjs';
import { accessToken, sendRaw } from './gmail.mjs';
import { buildRawMessage } from './mime.mjs';

export { MailConfigError, MailSendError, variableFor };

const ATTEMPTS = 3;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withDefaults = (options = {}) => ({
  env: options.env ?? process.env,
  fetch: options.fetch ?? globalThis.fetch,
  now: options.now ?? Date.now,
  pause: options.pause ?? wait,
});

const requireField = (mail, field) => {
  if (!mail?.[field] || (Array.isArray(mail[field]) && !mail[field].length))
    throw new MailConfigError(`A mail needs ${field}`);
};

/**
 * Sends `mail` as `mail.from`, through Gmail, with the credential of its domain's variable (`variableFor`). A failure
 * Google may get over (no answer, 429, 5xx) is tried three times in all. Throws `MailConfigError` when the sender
 * cannot send until its configuration changes, `MailSendError` when Google did not take the message.
 */
export const sendMail = async (mail, options) => {
  ['from', 'to', 'subject'].forEach((field) => requireField(mail, field));
  const settings = withDefaults(options);
  const credential = readCredential(mail.from, settings.env);
  const raw = buildRawMessage(mail);
  for (let attempt = 1; ; attempt++) {
    try {
      return await sendRaw(credential, mail.from.trim().toLowerCase(), raw, settings);
    } catch (error) {
      if (!(error instanceof MailSendError && error.temporary && attempt < ATTEMPTS)) throw error;
      await settings.pause(500 * 2 ** (attempt - 1));
    }
  }
};

/** Whether Google gives a token to send as `address`, without sending anything: throws as `sendMail` would. */
export const checkSender = async (address, options) => {
  const settings = withDefaults(options);
  await accessToken(readCredential(address, settings.env), address.trim().toLowerCase(), settings);
};
