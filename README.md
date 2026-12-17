# @jd8n/mail

Sends mail through the Gmail API as a Google Workspace mailbox. Every project that mails
uses this package instead of its own copy, and every mail domain is one environment
variable, kept once as a team-wide variable on Vercel and linked to the projects that
send from it. There is no mail service in between: each project sends itself, so one
project being down never stops another's mail.

No dependencies, no build step: plain ES modules with a TypeScript types file.

## Use it

```sh
npm install github:jd8n/mail#<commit of the release>
```

```js
import { sendMail } from '@jd8n/mail';

await sendMail({
  from: 'hotel@trinserhof.at',
  fromName: 'Hotel Trinserhof',
  to: 'guest@example.com',
  replyTo: 'hotel@trinserhof.at',
  subject: 'Ihre Buchung',
  text: 'Plain text, always',
  html: '<p>Optional, sent beside the text</p>',
  attachments: [{ filename: 'a.pdf', contentType: 'application/pdf', content: bytes }],
});
```

- `sendMail` answers `{ id }`, the id Gmail gave the message. It throws `MailConfigError`
  when the sender cannot send until its configuration changes (a missing variable, a key
  Google refuses) and `MailSendError` when Google did not take the message; `temporary`
  says whether trying later may work. A failure Google may get over (no answer, 429,
  5xx) is tried three times in all.
- `checkSender(address)` asks Google for a token to send as `address` and sends nothing:
  a health check.
- `variableFor(address)` names the variable of an address's domain.
- Every function takes `{ env, fetch }` as its last argument, for tests; they default to
  `process.env` and the global `fetch`.

## Versions

A release is a commit that changes `version` in `package.json`; its tag (`v1.0.0`) is
added on GitHub (Releases › Draft a new release) when one is wanted. A project pins the
release's full commit id in its `package.json` (`github:jd8n/mail#<commit>`), which,
unlike a tag, can never be moved, and keeps it until it is moved to another, so a release
reaches no project by itself. To move a project: change the commit in its
`package.json`, `npm install`, push. Semver: a change that breaks a caller is a new major
version.

| Version | Commit                                     |
| ------- | ------------------------------------------ |
| 1.0.0   | `e234e8430e062140714d82e7555f77cdf8cc8e13` |

This repository is public, so Vercel and GitHub Actions install it without a login. It
holds code only, never a key or an address of a client.

## The variables

One per mail domain: `MAIL_GOOGLE_` and the domain in capitals, with `.` and `-` as `_`
(`MAIL_GOOGLE_TRINSERHOF_AT`, `MAIL_GOOGLE_JD5_NL`). Its value is Google's own credential
file, pasted whole, of one of two kinds:

- **A service account** (`"type": "service_account"`), the JSON key Google Cloud gives
  you. With domain-wide delegation of the scope `https://www.googleapis.com/auth/gmail.send`
  (Workspace Admin › Security › API controls › Domain-wide delegation), it may send as
  any mailbox of its domain. This is the usual kind.
- **The login of one user** (`"type": "authorized_user"`), for a mailbox without a
  service account: `client_id` and `client_secret` of an OAuth client, the user's
  `refresh_token` and their `email`, the one address it may send as.

  ```json
  {
    "type": "authorized_user",
    "client_id": "…",
    "client_secret": "…",
    "refresh_token": "…",
    "email": "jesse@jd5.nl"
  }
  ```

### On Vercel

1. Team › Settings › Environment Variables: add the variable once, for Production (and
   Preview, if previews should mail), marked Sensitive.
2. Link it to every project that sends from that domain. A project linked to it can send
   as every mailbox of the domain, so link it only where it is needed.
3. Redeploy the linked projects: a deployment keeps the variables it started with.

A new project needs no key of its own: link the variables it sends from, install the
package, and redeploy.

## Develop

`npm test` (node:test, against a fake Google: nothing is sent), `npm run format:check`
(Prettier, 100 columns, single quotes).
