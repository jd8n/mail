export interface Attachment {
  filename: string;
  /** Defaults to application/octet-stream. */
  contentType?: string;
  content: Uint8Array | string;
}

export interface Mail {
  /** The mailbox it is sent as; its domain names the variable with the credential (`variableFor`). */
  from: string;
  fromName?: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string | string[];
  /** The Message-ID this answers, for In-Reply-To and References. */
  inReplyTo?: string;
  subject: string;
  text: string;
  /** Sent beside `text` as multipart/alternative. */
  html?: string;
  attachments?: Attachment[];
}

export interface MailOptions {
  /** Where the credentials are read; defaults to process.env. */
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => number;
  pause?: (ms: number) => Promise<unknown>;
}

/** Sends `mail` through Gmail as `mail.from`; the id Gmail gave it. */
export function sendMail(mail: Mail, options?: MailOptions): Promise<{ id: string | null }>;

/** Throws as `sendMail` would when Google gives no token to send as `address`; sends nothing. */
export function checkSender(address: string, options?: MailOptions): Promise<void>;

/** The variable with the credential of an address's domain: `MAIL_GOOGLE_TRINSERHOF_AT`. */
export function variableFor(address: string): string;

export class MailConfigError extends Error {}

export class MailSendError extends Error {
  readonly temporary: boolean;
}
