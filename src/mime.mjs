const ASCII = /^[\x20-\x7e]*$/;

const oneLine = (value) =>
  String(value)
    .replace(/[\r\n]+/g, ' ')
    .trim();
const encodeWord = (value) =>
  ASCII.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;
const base64Lines = (content) =>
  Buffer.from(content)
    .toString('base64')
    .replace(/(.{76})/g, '$1\r\n');

/** A display name for a From: an encoded word when it is not ASCII, quoted when it holds characters that mean something there. */
const displayName = (value) => {
  const name = oneLine(value);
  if (!ASCII.test(name)) return encodeWord(name);
  return /[()<>[\]:;@\\,."]/.test(name) ? `"${name.replace(/["\\]/g, '\\$&')}"` : name;
};

const addresses = (value) => (Array.isArray(value) ? value : [value]).map(oneLine).join(', ');

const part = (type, content) => [
  `Content-Type: ${type}`,
  'Content-Transfer-Encoding: base64',
  '',
  base64Lines(content),
];

const multipart = (subtype, boundary, parts) => [
  `Content-Type: multipart/${subtype}; boundary="${boundary}"`,
  '',
  ...parts.flatMap((lines) => [`--${boundary}`, ...lines]),
  `--${boundary}--`,
];

/** The RFC 5322 message of `mail`, base64url-encoded the way the Gmail API wants it. `boundary` makes it reproducible in tests. */
export const buildRawMessage = (mail, boundary = `b_${crypto.randomUUID()}`) => {
  const from = mail.fromName
    ? `${displayName(mail.fromName)} <${oneLine(mail.from)}>`
    : oneLine(mail.from);
  const headers = [
    `From: ${from}`,
    `To: ${addresses(mail.to)}`,
    ...(mail.cc ? [`Cc: ${addresses(mail.cc)}`] : []),
    ...(mail.bcc ? [`Bcc: ${addresses(mail.bcc)}`] : []),
    ...(mail.replyTo ? [`Reply-To: ${addresses(mail.replyTo)}`] : []),
    ...(mail.inReplyTo
      ? [`In-Reply-To: ${oneLine(mail.inReplyTo)}`, `References: ${oneLine(mail.inReplyTo)}`]
      : []),
    `Subject: ${encodeWord(oneLine(mail.subject))}`,
    'MIME-Version: 1.0',
  ];
  const text = part('text/plain; charset=UTF-8', mail.text ?? '');
  const body = mail.html
    ? multipart('alternative', `${boundary}_alt`, [
        text,
        part('text/html; charset=UTF-8', mail.html),
      ])
    : text;
  const attachments = (mail.attachments ?? []).map(({ filename, contentType, content }) => {
    const name = oneLine(filename).replace(/"/g, '');
    return [
      `Content-Type: ${contentType ?? 'application/octet-stream'}; name="${name}"`,
      `Content-Disposition: attachment; filename="${name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(content),
    ];
  });
  const lines = attachments.length ? multipart('mixed', boundary, [body, ...attachments]) : body;
  return Buffer.from([...headers, ...lines].join('\r\n')).toString('base64url');
};
