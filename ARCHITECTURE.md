# MailPilot: how it works (for developers)

A small, deliberate stack. Read this first, then `server.js` top to bottom (it is long, but it is one flat list of routes).

## Stack
- **Node.js 22.13 or newer** (developed on 24), ES modules, no build step, no TypeScript.
- **No web framework.** `server.js` uses Node's built-in `http` and a hand-written route table.
- **SQLite via `node:sqlite`** (built into Node). No ORM; SQL is written inline.
- **Front end:** plain JavaScript modules in `public/`, hash-routed single page app. No React, no bundler. `public/vendor/` holds third-party files.
- **Only four runtime packages:** `nodemailer` (SMTP), `@aws-sdk/client-sesv2` (Amazon SES), `imapflow` and `mailparser` (reading the inbox and bounce messages). Keep it that way: every package is something the next developer must learn.

Do not add Docker-only features, a framework, or a build step without a written reason in this file.

## Run and test
```
npm install --omit=dev     # first time
node server.js             # or start.bat (Windows) / start.command (Mac); http://localhost:3417
npm test                   # node --test test/*.test.mjs
```
Environment variables are listed in `.env.example` and `HOSTING.md`. The important ones: `PORT`, `HOST`, `MAILPILOT_DATA` (data folder), `MAILPILOT_ADMIN_PASSWORD`, `MAILPILOT_OPERATOR_PASSWORD`, `MAILPILOT_SECRET_KEY`.

## The map
| Path | What lives there |
|---|---|
| `server.js` | The HTTP server, the route table (`route(method, pattern, handler)`), sign-in, public pages |
| `lib/db.js` | SQLite handles, schema, **workspaces** (one database per client), settings |
| `lib/worker.js` | Background sender: schedules campaigns, advances automations, sends at the configured pace |
| `lib/mail.js` | Sending providers (SMTP, SES, the test "sink"), account tests |
| `lib/render.js` | Builds the final email: header, footer, tracking, unsubscribe link |
| `lib/imagecare.js` | Checks and fixes pictures so they show in the recipient's inbox |
| `lib/bounces.js`, `lib/blocklist.js`, `lib/deliverability.js`, `lib/delivhealth.js` | Bounce and complaint handling, blocklist lookups, sending-health checks |
| `lib/automations.js`, `lib/segments.js` | Automations (trigger then steps) and saved segments compiled to SQL |
| `lib/report.js`, `lib/reportSchedule.js`, `lib/portal.js`, `lib/approvals.js` | Client reports, scheduled report emails, the client portal, campaign approval |
| `lib/webhooks.js`, `lib/apiV1.js` | Outgoing webhooks and the public API (`/api/v1`, API-key protected) |
| `lib/secrets.js` | Encryption of stored passwords and tokens |
| `lib/backup.js`, `lib/restore.js` | Daily backups, download, restore |
| `lib/roles.js` | Who may do what (admin and operator) |
| `lib/netutil.js`, `lib/geo.js` | Who is on the other end of a request; approximate reader location |
| `public/app.js` | The shell: navigation, settings, shared helpers. Other `public/*.js` files are one screen each |
| `test/` | `node --test` suites |

## How a request is handled
`server.js` sends every request through the same ordered chain and stops at the first that answers:

1. Health check (`/healthz`) and maintenance mode (503 while a backup is being restored).
2. **Public, no sign-in needed** (recipients and providers): open/click tracking, unsubscribe and confirm links, provider webhooks, signup forms, shared report pages, approval and portal links, the key-protected `/api/v1`.
3. **`handleAuth`**: login, Google sign-in, logout, `/api/security/*`. Everything after this point needs a signed-in person.
4. **`/api/*` routes** from the route table, behind the **role gate** (see below).
5. Anything else is a static file from `public/` (the single page app).

Rule of thumb: if a link is in an email a stranger can open, it is in step 2 and must never expose admin data.

## Clients are workspaces
Each client is a **workspace** with its **own SQLite file** (contacts, lists, campaigns, accounts, events). The main workspace (id 1) also holds the list of workspaces and global settings such as sign-in. The current workspace travels in an `AsyncLocalStorage` (`inWorkspace(id, fn)`); the helpers `get`, `all`, `run`, `tx` always talk to the current one. The browser selects it with the `X-Workspace` header, `?ws=`, or the `mp_ws` cookie; links in emails carry it as `w<id>x…`. **No query may span two clients.** Because a client's data is a file, backup, restore, move and delete are file operations.

## Sign-in and roles
- One **admin password** (`MAILPILOT_ADMIN_PASSWORD` or set in Settings, stored as a salted scrypt hash), and optional **Google sign-in** (OpenID Connect with PKCE, allow-list of emails).
- With no password and no Google, the admin screens open **only on localhost** and are locked on any other address.
- Sessions are in memory (`sessions` map, 30 days, `HttpOnly`, `SameSite=Strict`, `Secure` behind HTTPS). They end on restart. Failed logins are throttled per IP.
- **Roles** (`lib/roles.js`): `admin` and `operator`. An operator signs in with `MAILPILOT_OPERATOR_PASSWORD` (or the Settings equivalent), or with a Google email listed as an operator. The gate is **one function**, `operatorDenied(method, path)`, applied once in the dispatcher and once in `handleAuth` for `/api/security`. **When you add a route that exposes a secret or changes access, add it to the list in `lib/roles.js` and extend `test/roles.test.mjs`.**
- Operator password only works while an admin password exists, so the owner can never be locked out.

## How a campaign goes out
1. A campaign (draft, scheduled, or sent now) is saved with an **audience** (`{lists, segments, tags, all}`) and a sending **account**.
2. `lib/worker.js` ticks regularly: it resolves the audience to contacts (skipping suppressed and unsubscribed), writes queue rows, and sends them at the account's pace and daily limit (including warm-up).
3. `lib/render.js` builds each message (personalisation, header and footer, tracked links, open pixel, unsubscribe link and list headers, optional Bcc copy); `lib/mail.js` delivers through the account's provider.
4. Opens, clicks and unsubscribes come back through the tracking routes; bounces and complaints come from provider webhooks or from `lib/bounces.js` reading the mailbox. They update contacts, suppressions and reports.
5. The **sink** account type writes the email to a "Test outbox" instead of sending. The **practice client** (`POST /api/workspaces/sample`) uses only that, so a new person can learn without risk.

## Secrets
Sending-account passwords, API tokens, webhook secrets and the Google client secret are encrypted at rest (`lib/secrets.js`). The key is `MAILPILOT_SECRET_KEY`, or a file next to the data that is **not** included in backups. Never log a secret and never return one from an API (accounts return a mask).

## Rules that must never break
1. Unsubscribe always works, on every email, and a suppressed address is never mailed again.
2. Every send goes through the worker and `lib/mail.js`; do not send mail from a route handler.
3. No query or file operation may cross client (workspace) boundaries.
4. Public (step 2) endpoints expose no admin data and no contact details beyond the recipient's own.
5. Secrets are encrypted at rest, masked in responses, and never logged.
6. Run **one** copy per data folder (the database is files and the worker is in-process).
7. Estimates (spam score, send-time advice, geo) are labelled as estimates, never promised.

## Conventions
- Plain-language wording for non-experts, using standard email-marketing terms (see the glossary in the README).
- Small functions and comments that explain **why**. Keep modules separate: `lib/` modules do not import `server.js`.
- A change to sign-in, roles, sending or a public endpoint needs a test.

## Deploying
`Dockerfile`, `render.yaml`, `fly.toml` and `docker-compose.yml` exist for hosting; `HOSTING.md` has the steps and `COLLEAGUE-SETUP.md` the handover for a person who will run their own copy. A host needs **one always-on instance and one persistent disk** at `MAILPILOT_DATA`. Serverless platforms (Vercel, Netlify) do not fit: the worker is a long-running process and the data is local files.
