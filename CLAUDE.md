# CLAUDE.md

`@jd8n/mail`: one way to send mail through Gmail for all my projects; read `README.md`.

- Plain ES modules (`src/*.mjs`), no dependencies and no build step; `src/index.d.ts` is
  the types of what `src/index.mjs` exports, and changes with it.
- `npm test` (node:test) never sends: every test runs against a fake Google.
- Every error names the variable, the address and Google's answer.
- This repository is public: never a key, a token or a client's address in it, not even
  in a test.
- Prettier: 100 width, single quotes.
- A release changes `version` in `package.json` and gets the tag `v<version>`; a change
  that breaks a caller is a new major version. The projects pin a tag, so a release
  reaches none by itself.

## Git

- Always commit as `Jesse <45066435+jd8n@users.noreply.github.com>`.
- Never co-author commits as Claude: no `Co-Authored-By` or `Claude-Session` trailers.
- Never create pull requests unless asked.
- Push every change straight to `main`, without asking first. Never force-push unless asked.
