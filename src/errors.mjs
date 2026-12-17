/** A mailbox that cannot send until its configuration changes: a missing or invalid variable, a key Google refused. */
export class MailConfigError extends Error {
  name = 'MailConfigError';
}

/** A message Google did not take; `temporary` when sending it again later may work. */
export class MailSendError extends Error {
  name = 'MailSendError';
  constructor(message, temporary, options) {
    super(message, options);
    this.temporary = temporary;
  }
}
