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
| `public/qr.js` | QR code generator (no dependency; runs in the browser and in tests) |
| `lib/coach.js` | The email coach: subject and preheader scoring, ideas, learning from past results, advice before sending |
| `lib/surveys.js` | Surveys (CSAT, NPS, pick-one): storage, the answer maths, the `{{survey_N}}` email buttons, CSV |
| `lib/activity.js` | The activity log: what is worth recording (`ACTIONS`), recording and listing it |
| `lib/clientguard.js` | The client-wide automatic pause (see below) |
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
- **Transactional send** (`lib/transactional.js`, `POST /api/v1/send`): `buildEmail` with `personal:true, preview:true` (no footer, no tracking), values from `data` merged over the contact's fields, sent straight through `sendMail` (not queued), recorded in `tx_log` (90 days; also the idempotency record). Only suppressions with reason bounce/complaint/soft_bounce/erased block it. `apiV1.route` may return a promise.
- **Segments** (`lib/segments.js`): a rule is `{type, ..., not?}` and `type:'group'` holds `{match, rules}`; `compile` handles `not`, `compileRule` the types, `validateRules` limits depth (4) and size (60) and runs on save and on every use. Field-rule text is escaped for `LIKE`, numeric operators check the value looks numeric. `previewSegment` is shared by the app, `/api/v1/segments/count` and the MCP server.
- **MCP server** (`mcp/mailpilot-mcp.mjs`): hand-written JSON-RPC over stdio (initialize, tools/list, tools/call), no dependencies, one tool per `/api/v1` call with the API key from `MAILPILOT_API_KEY`. `createServer({url,key,fetchImpl})` is the testable core. Rule of thumb when adding a tool: it must be something the key could already do, and never a mass send.
- **Speed with large lists**: `scripts/loadtest.mjs` times the main screens and the send rate on a throwaway database. The send queue reads `idx_msg_queue` (queued rows in id order) and per-campaign counts use `(campaign_id, status)`. `paced()` in `lib/worker.js` gives each account its own schedule and catches up at most one worker wake, so an account can send faster than one email per wake without ever flooding.
- **From addresses and headers**: `lib/sender.js`. An account lists extra From addresses (`accounts.from_extra`), a campaign picks one (`campaigns.from_addr`) and may add headers (`campaigns.headers`). An address that is not listed is never used, and headers that control identity, unsubscribe or message structure are refused. Campaigns, automation email steps, one-off and inbox emails (`public/sender.js` draws the fields) and `POST /api/v1/send` (`from`, `headers`) all go through it.
- **Long jobs**: imports and campaign queuing commit in batches and call `breathe()` between them (never inside `tx()`, the connection is shared). `campaigns.queuing=1` keeps a half-queued campaign from being marked sent, and the worker finishes it after a restart. `all/get/run` reuse prepared statements; building one per call caused multi-second memory-cleanup stalls.
- **Screenshots**: `scripts/screenshots.mjs` redraws `docs/screenshots` from the practice client with headless Chrome or Edge.
- **Delivery tooling**: `lib/linkcheck.js` (find links, judge them statically, open them with a private-address guard; HEAD then GET, up to 4 redirects), `lib/provreport.js` (groups recipient domains into providers, hints when one stands out, needs 30+ emails), `lib/bulkrules.js` (the Gmail/Yahoo rules from saved domain checks and 30-day complaint rate), `lib/domainwatch.js` (daily re-check; a change is an item whose status got worse; `runWatch` takes an injectable `check` and `notify`). The worker runs the watch every 24 hours per client.
- **Zapier support** (`lib/apiV1.js`): REST-hook subscriptions are rows in `webhooks` named `API: …`, so delivery, signing and retries are the existing outgoing-webhook code. `integrations/zapier` is plain CommonJS and is exercised against a real server in `test/delivery.test.mjs`.
- **List insights** (`lib/listinsights.js`): read-only numbers for one list (`GET /api/lists/:id/insights`). `list_members.added_at` is filled by a trigger, older rows fall back to `contacts.created_at`.
- **Import modes** (`importContacts` in `server.js`): `mode` add|new|overwrite|unsubscribe|blocklist|remove, `dryRun` runs inside the transaction and rolls back, and every skipped row lands in `problems` for the CSV report.
- **Public page style** (`lib/pagestyle.js`): `renderPage()` is the one shell for every public page (`pageShell` in `server.js` calls it); setting `page_style` (brand on/off, logo, font, background, corners, footer, custom CSS cleaned by `cleanCss`) plus the client's `brand_kit` give the accent colour and logo. Buttons use `.mp-btn`, the card `.mp-card`.
- **Conditional content** (`lib/conditions.js`): `mergeTags` first runs `expandConditionals`, which parses `{{#if}}/{{#elseif}}/{{#else}}/{{/if}}` into a tree (depth 5, 40 blocks) and evaluates a fixed set of comparisons. `contactData` exposes `tags` and a lazy `lists` getter. `checkConditionals` feeds `analyze()` (error level, blocks the editor) and `startCampaign` (refuses to send), so an unreadable template is never half-shown to anyone.
- **Bounce sources**: `handleWebhook` in `server.js` has one branch per provider (postmark, resend, mailjet, mailersend, generic, plus the older ones), all ending in `handleProviderEvent`; `reportBounce` maps plain words and backs `POST /api/v1/bounces` (via `apiV1.handlers`).
- **Languages** (`lib/i18n.js`): one catalog per language keyed by word (`unsub.yes`, `form.subscribe`...); `t(lang, key)` falls back to English then to the key. The per-client setting `language` is `auto` or a code; `pageLang(acceptLanguageHeader)` serves pages, `emailLang()` serves emails (English for `auto`). Used by the `/u/` pages, `renderForm`, `lib/archive.js` and the footer in `lib/render.js`. Text the team stored (form button, footer wording) is shown as written; only the untouched defaults follow the language.
- **Texts** (`lib/texts.js`, `public/texts.js`): tables `text_campaigns`, `text_messages`, `phone_suppressions`; contact columns `phone`, `sms_status`, `wa_status` (`none|subscribed|unsubscribed`), `text_consent_at/source`. `eligible()` is the single gate (valid number, opted in on that channel, not suppressed, one text per number). `processTexts()` runs from the worker tick: due scheduled campaigns start, queued messages are sent inside the allowed hours at `per_minute`, consent is re-checked at send time, a permanent provider error (STOP, bad number) suppresses the number, a temporary one retries up to 3 times. Providers are `deliverText()` over `fetch` (Twilio form API, Termii JSON; base URLs overridable with `TWILIO_BASE_URL` / `TERMII_BASE_URL` for tests). Replies and delivery reports arrive at `/webhook/<secret>/twilio` (the secret in the address is the authentication). Keys are sealed with `lib/secrets.js`; `/api/texts/settings` is admin-only for writes (`lib/roles.js`).
- **Soft bounces** (`lib/softbounce.js`): table `soft_bounces`; `recordSoft` is called from `applyBounce` (non-hard DSNs and provider reports), from the worker (final 4xx at `RCPT TO`). The active count only includes events inside `soft_days` and after the contact's last open/click; reaching `soft_limit` sets status `bounced`, suppresses with reason `soft_bounce` and stops enrollments. Settings `soft_limit`/`soft_days` live in `deliv_settings`.
- **Two-step sign-in** (`lib/twofactor.js`): TOTP (RFC 6238, SHA-1, 6 digits, 30 s, one step either side) built on `node:crypto`. State is the setting `two_factor` (sealed secret, SHA-256 of unused recovery codes, last accepted step so a code works once). `/api/login` returns `{needs_code, ticket}` instead of a session when the password is right and 2FA is on; `/api/login/2fa` completes it (ticket kept in memory 5 min, 5 wrong tries, shares the login rate limit). Only the admin-password path is covered; Google and the operator password are not. `MAILPILOT_DISABLE_2FA=1` ignores it at the server (the lock-out escape). `MAILPILOT_LOGIN_LIMIT` changes the 8-wrong-attempts limit (tests raise it).
- **Web version and archive** (`lib/archive.js`): `/v/<token>` rebuilds the recipient's own email with `buildEmail` (no pixel; `{{view_url}}` is excluded from click tracking); `/archive/w<ws>x[/<id>|/feed.xml]` serves only campaigns with `public_archive=1`, built for an anonymous contact (`preview` mode). Both are served with a script-free CSP.
- **Per-client operator access:** setting `operator_access` (root DB) maps the shared password, exact emails and `@domain` / `*@domain` patterns to client ids (null/missing = all). `accessFor` and `cleanAccess` live in `lib/roles.js`; `server.js` filters `/api/workspaces`, summaries, calendar, reports and diagnostics by `allowed`, and `requestedWs` returns 403 for a forbidden client. A new route that lists or reads across clients must filter by `allowed`.
- **Privacy** (`lib/privacy.js`): setting `privacy_rules` per client (domain allow/block, disposable block, captcha with sealed secret, `record_ip` default off, export/erase toggles). `checkEmail` is the single signup gate used by forms, API v1 and imports. The preference centre is the `/u/<token>` handler: per-list opt-outs live in `list_optouts` and `resolveAudience` excludes them; `eraseContact` removes personal data but keeps a suppression row (reason `erased`) and never writes the address to the activity log. Captcha verification fails closed; tests redirect it with `CAPTCHA_VERIFY_URL`.

## How a campaign goes out
1. A campaign (draft, scheduled, or sent now) is saved with an **audience** (`{lists, segments, tags, all}`) and a sending **account**.
2. `lib/worker.js` ticks regularly: it resolves the audience to contacts (skipping suppressed and unsubscribed), writes queue rows, and sends them at the account's pace and daily limit (including warm-up).
3. `lib/render.js` builds each message (personalisation, header and footer, tracked links, open pixel, unsubscribe link and list headers, optional Bcc copy); `lib/mail.js` delivers through the account's provider.
4. Opens, clicks and unsubscribes come back through the tracking routes; bounces and complaints come from provider webhooks or from `lib/bounces.js` reading the mailbox. They update contacts, suppressions and reports.
5. The **sink** account type writes the email to a "Test outbox" instead of sending. The **practice client** (`POST /api/workspaces/sample`) uses only that, so a new person can learn without risk.

## The email coach
`lib/coach.js` is advice, never a gate. `scoreSubject` and `coachPreheader` are **pure** (a subject in, checks out), so every rule is covered by a plain test; `learn` is pure too and only reports a finding when each side has at least 3 emails of 30 or more people and the gap is at least 3 points. `subjectHistory` reads sent campaigns (an A/B test counts as two subject lines) and `sendCoach` reads the audience's recent sending. Routes: `POST /api/coach/subject`, `GET /api/coach/history`, `GET /api/campaigns/:id/coach`. Rules to keep: it must never send text outside this system (there is no AI service behind it), a score is described as a guide and never a prediction, and any number learned from history says how many emails it rests on. To add a check, add one `add(...)` line in `scoreSubject` and a test in `test/coach.test.mjs`.

## QR codes and signup sources
- **`public/qr.js`** draws standard QR codes (byte mode, versions 1 to 10, four error-correction levels, up to 213 characters at level M; longer text throws a clear error). It is a plain ES module with no page access, so the form editor imports it in the browser and `test/qr.test.mjs` imports it in Node. There is no scanner on the build machine, so the tests prove a code is valid in three ways: the standard's published constants and worked error-correction example, the mathematical check that every error-correction block is a valid code word, and a small **independent QR reader** in the test that must recover the original text at every level, mask and size. **Scan a printed code with a phone before a big print run.**
- **Source tags.** A form link may end in `?src=<place>` (`?utm_source=` also works). `GET /f/<form>` counts the visit per place (`form_source_views`) and writes a hidden `src` field into the form, so the tag travels with the POST (hosted page, the embed script's iframe, or a plain HTML form). A new contact stores it in `contacts.origin`; an existing contact is never relabelled. The tag goes through `cleanSource` (lowercase, `a-z 0-9 . _ -`, 40 characters), because anyone can type anything into a URL. `formOut().by_source` combines visits and signups per place; visits without a tag are the total minus the tagged ones. Previews (`?preview=1`) are never counted.

## Surveys
A survey is a **first question** that can be answered with one click from an email, plus any number of **follow-up questions** (`lib/surveys.js`, pages in `lib/surveypage.js`, screen `public/surveys.js`).
- **Kinds:** `csat` (1 to 5), `nps` (0 to 10), `choice` (pick one) and `form` (no first question, only a list of questions). Follow-up types: rating 1-5, rating 0-10, pick one, pick several, yes/no, short text, long text; each can be required.
- **Storage:** `surveys`, `survey_questions` (the follow-ups), `survey_responses` (one per person per survey; the first question's answer is also kept in `score`/`choice` because segments, automations, NPS and CSAT are built on it) and `survey_answers` (one row per follow-up answer).
- **In an email:** `{{survey_12}}` is expanded by `buildEmail` into that reader's own answer buttons (`/s/<their email token>/<survey>/<answer>`), or one "Take the survey" button for a form. The buttons use the survey's colour, else the client's brand colour.
- **Public pages:** `handleSurvey` in `server.js` routes; `lib/surveypage.js` draws. The same renderer draws the live preview in the editor (`POST /api/surveys/preview`, which saves nothing), so the preview is exactly what people get. Pages wear the client's brand kit (logo or name, colour) unless the survey sets its own colour, background, lettering and button wording. **Colours are validated as `#rrggbb` and never pasted raw**, so a hand-made colour cannot inject anything.
- **Rules to keep:**
  1. Opening an answer link records nothing. It shows the choice and a "Send my answer" button; only the POST records, because mail scanners follow every link.
  2. A survey that is not open produces no buttons, and an email containing one cannot be sent (checked in `POST /api/campaigns/:id/send`). Survey links are excluded from click tracking and UTM tags.
  3. One response per known person; answering again replaces it. The shared link (`anon`) is anonymous and rate limited per IP.
  4. Required answers and option ranges are checked on the server (`validateSubmission`), never trusted from the page. A page that fails validation shows what the person typed again.
  5. A question that has answers cannot change type or its number of options; removing a question removes its answers. Deleting a survey deletes its answers.
- **Using the answers:** segments (`survey_answered`, `survey_min`, `survey_max`, ...) and an automation start (`survey_answered`, optional score range) read the first question. Results are maths over stored answers (`summarise`, `summariseQuestion`, both pure and tested), can be filtered by days and by group (promoters, detractors, satisfied...) and exported as a CSV with one column per question. No score is shown when there are no answers.

## The activity log
`lib/activity.js` keeps `ACTIONS`, one table that says which requests are worth recording and in what words ("Deleted a list"). `server.js` calls it in **one place**, right after a handler succeeds, so a refused or failed request is never recorded as done. It stores who (Google email, or Admin / Operator for a shared password), the client, the action and a short detail (the name of the thing, read *before* the action because a deleted thing is gone afterwards). **It never stores bodies, contact details, message text or passwords.** Sign-ins, failed sign-ins, security changes, backups and the automatic pauses are recorded too. Entries live in the main database (so they are in backups), are kept about 13 months, and are admin-only (`/api/activity`, CSV export). **To log a new kind of action, add one line to `ACTIONS`.**

## The automatic pause
There are two guards, both using the limits in Deliverability → Automatic safety stop:
1. **Per campaign** (`guardCampaigns` in `lib/worker.js`): pauses one sending campaign whose own bounce or complaint rate is too high.
2. **Per client** (`lib/clientguard.js`): looks at everything the client sent in the last 7 days, campaigns and automations together, and when the rate is too high it stops **all** sending for that client. Emails stay queued. The worker checks it *before* it sends anything, so a client already over the limit never sends one extra email. It shows as a red alert on every page, emails the owner, is written to the activity log, and **only the admin can resume** (`POST /api/sending/resume`). After a resume only newer emails are counted, so the same old numbers cannot pause it again straight away.

## Secrets
Sending-account passwords, API tokens, webhook secrets and the Google client secret are encrypted at rest (`lib/secrets.js`). The key is `MAILPILOT_SECRET_KEY`, or a file next to the data that is **not** included in backups. Never log a secret and never return one from an API (accounts return a mask).

## Rules that must never break
1. Unsubscribe always works, on every email, and a suppressed address is never mailed again.
2. Every send goes through the worker and `lib/mail.js`; do not send mail from a route handler. A client paused by the guard sends nothing until the admin resumes it.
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
