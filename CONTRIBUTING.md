# Contributing to MailPilot

Bug reports, fixes, translations and ideas are welcome.

## Before you start
- For anything larger than a small fix, open an issue first so we can agree on the approach.
- Never include real contact lists, passwords or API keys in an issue, a commit or a test.

## Running it
```
npm ci
npm test
node server.js
```
Set `MAILPILOT_DATA` to an empty folder to work on a throwaway database.

## Code
- Node.js 22.13+, ES modules, no build step. `ARCHITECTURE.md` shows where things live.
- Add or update a test in `test/` for behaviour you change.
- Write on-screen text in plain words.
- Public-page wording is in `lib/i18n.js`. A new string needs an entry in every language. Improvements to the Hausa, Yoruba and Igbo drafts are especially welcome.
- Only contribute code you wrote or are allowed to share under the AGPL.

## Licence of contributions
By contributing, you agree that your contribution is licensed under the GNU AGPL v3.0, like the rest of MailPilot.
