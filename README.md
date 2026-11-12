# MailPilot — free bulk email sender

Campaigns (Mailchimp-style), automations (ActiveCampaign-style) and a mail client/inbox (Thunderbird-style) in one free app that runs on your own computer.

## Start it
Double-click **start.bat** (or run `node server.js`). It opens http://localhost:3417. Needs Node.js 22.13+.

## First 5 minutes
1. **Settings → Add account.** Pick Gmail/Outlook/etc. (use an *app password*) or **Test sink** to practise — nothing is really sent; see results under **Inbox → Test Outbox**.
2. **Contacts → Import.** Paste emails or a CSV (`email, first_name, last_name, company…`). Extra columns become `{{company}}`-style merge fields.
3. **Campaigns → New.** Write in **HTML** or **Plain text**; the preview updates as you type (desktop / phone / plain-text version, preview as any contact).
4. Send a test, then send now or schedule.

**Guided tour:** the first time you open MailPilot, an animated walkthrough points out each part of the screen (a spotlight, a moving cursor and short tips). Replay it any time with **▶ Take the tour** in the left menu, use ← → to move, or press Esc to close it.

## Working for several clients

If you run email marketing for more than one company, give each one their own **client** (use the switcher at the top of the left menu, or **Clients** in the menu). Every client has completely separate contacts, sending accounts, campaigns, forms, templates, suppression list and reports, kept in its own database file, so nothing can ever mix. The client's name and colour show at the top of every screen so you always know who you are working for. A person who unsubscribes from one client stays subscribed to the others.

- Sending, scheduling and automations run for **all** active clients at the same time.
- A wrong-password problem on any client's account shows a red **!** on the switcher.
- **Archive** a client to stop its sending and hide it (nothing is deleted); restore it any time.
- Each client has its own folder inside `data/workspaces/`; your original data is the first client ("Main workspace" - rename it).
- Sign-in settings (admin password, Google sign-in) and the public web address are shared across all clients.

## Client reports

**Reports** (in the left menu) builds a clean summary for the client you are working on: emails sent and delivered, open and click rate, unsubscribes and bounces, each compared with the previous period; plain-English highlights; an activity chart; every campaign's results; most clicked links; list growth; and the best times people read.

- Pick a period (last 7/30/90 days, this or last month, or custom dates).
- **Print / Save as PDF** uses your browser's print dialog; **Campaigns (CSV)** downloads the table.
- **Notes & branding** adds your name/agency and logo ("Prepared by") and a short note to the client at the top of their report.
- **Share with client** makes a private link the client can open without a password. It shows totals only (never contact email addresses), the client can change the period, and you can renew or switch it off any time. For clients to open it, MailPilot must be reachable online (set your public web address in Settings).

## Client approval

For client work, open a campaign's last step (**Review & send**) and press **Send for approval**. MailPilot makes a private link; send it to your client (copy it, or use **Email it**). They see the exact email on a computer or phone preview, who it goes to (a count, never email addresses), and when, then press **Approve** or **Request changes** with a comment.

- **Nothing sends until it is approved.** The Send button stays locked, and a scheduled campaign that is not approved goes back to a draft instead of sending.
- **Editing cancels the approval.** If you change the subject, body, audience or sender after they approve, it needs approving again. Put the change back and the approval returns.
- **Changes requested?** Their comment shows on the campaign. Edit it, press **Send for approval again**, and they use the same link (a history of rounds is kept).
- **You are told:** a 💬 appears in the client switcher and on the campaign list, and (if you set "Email me when something needs attention" in Settings) you get an email.
- **Approved by phone or email instead?** Press **Mark as approved (outside MailPilot)** to record it.
- Make a **New link** or **Stop requiring approval** at any time. For clients to open the link, MailPilot must be reachable online (set your public web address in Settings).

## Going online (hosting)

To let clients open report and approval links at any time, and to send scheduled emails while your computer is off, run MailPilot on an always-on server. **Read `HOSTING.md`** for step-by-step setup on Render, Fly.io, or a temporary free tunnel. Ready-made files are included: `Dockerfile`, `render.yaml`, `fly.toml`.

- **Settings → Go online (hosting)** shows a checklist (public address, admin protection, backups) and can **test which email ports your server allows**. Most hosts block normal email ports, so send through SendGrid, Mailgun or Amazon SES when hosted.
- **Backups and moving hosts:** a copy of every client's data is saved daily (last 7 kept), you can **download everything as one file**, and you can **restore** a backup on any MailPilot server (safety copy first, nothing changes if the file is not valid). That is how you **switch hosts at any time**: download, set up the new host, restore, point your domain at it. Use **your own domain** from the start so links in emails you already sent keep working after a move. Keep backups private: they contain your sending-account passwords.
- Settings for the server: `MAILPILOT_ADMIN_PASSWORD` (your sign-in), `MAILPILOT_DATA` (data folder, must be a persistent disk), `HOST=0.0.0.0` and `PORT`. The public web address is picked up automatically on Render and Fly.io (or set `MAILPILOT_PUBLIC_URL`). Health check: `/healthz`.
- Run **one** copy only.

## What's inside
- HTML and plain-text emails, **drag & drop visual builder** (heading, text, image, button, 2 columns, divider, space) or raw HTML code, live preview, spam/quality checklist, 5 starter templates, saved templates
- Personalisation: `{{first_name|there}}`, `{{last_name}}`, `{{email}}`, custom fields
- Lists, tags, CSV import/export, dedupe + validation, automatic unsubscribe handling
- Campaigns: scheduling, pause/resume, A/B subject test, pacing + daily limits, retry on temporary errors, bounce marking
- Tracking: opens, link clicks, unsubscribes, per-link and per-recipient report
- Automations: welcome/drip series triggered when a contact joins a list
- Inbox (IMAP) with reply, quick one-off emails, Test Outbox

## Deliverability tools (Deliverability page)
1. **Domain check** — looks up SPF, DKIM, DMARC and MX for your sending domain and tells you exactly what to fix.
2. **Verify contacts** — flags typos (gmial.com), throwaway addresses, shared inboxes (info@) and domains that can't receive mail; one click suppresses them.
3. **Warm-up mode** (per account, in Settings) — starts at ~20 emails/day and grows ~35% daily; campaigns continue automatically across days.
4. **Auto-pause** — a campaign pauses itself if >2% bounce (after 50 emails) or spam complaints exceed 0.1%.
5. **Bounce & complaint reader** — scans your inbox (IMAP) every 10 minutes for bounce/complaint reports and suppresses those contacts.
6. **Suppression list** — global never-email list (unsubscribes, bounces, complaints, invalid). Imports and sends always honour it.

## Power features
- **Send through Amazon SES, SendGrid or Mailgun** (Settings → Add account). Best for big lists: faster, and the provider manages IP reputation. Bounces/complaints flow back via the webhook URLs shown in Settings (needs a public web address).
- **Spam risk score** in the editor and review step (rule-based estimate, ~25 checks: caps, spam phrases, link shorteners, mismatched links, image-only emails, missing address, free-mail sender…).
- **Blocklist checks** for your domains, mail servers and every link in a campaign (Spamhaus, SpamCop, SURBL, URIBL, PSBL, UCEPROTECT, DroneBL).
- **Smart segments** (Contacts page): rules like “opened none of my last 3 campaigns”, “clicked a link containing /pricing”, “field plan = pro”, “added in last 30 days”. Use them (or exclude them) when choosing a campaign audience.

## Smart sending, forms and background mode
- **Auto A/B winner:** add a Subject B, then in *Review & send* tick “Auto-pick the winning subject”. A small test group gets A and B; after the wait you chose, the better opener goes to everyone else (needs reachable open tracking, otherwise A wins).
- **Send at each person's best time:** each email goes out at the hour that person usually opens (within 24h). People without history are sent immediately, or at your list's busiest hour once there is enough data.
- **Signup forms (Forms page):** hosted form page, iframe and plain-HTML embeds, honeypot + rate limiting, optional **double opt-in** confirmation email. Unsubscribed people can only return through double opt-in; bounced/complaint addresses never can.
- **Background mode (Windows):** `install-background.bat` runs MailPilot hidden at every sign-in; `stop-mailpilot.bat` stops it; `remove-background.bat` removes the auto-start. Logs go to `data\server.log`. A second copy refuses to start, so nothing is ever sent twice.

## Security and hosting
- **Admin lock:** with no password set, the admin screens open **only on the computer running MailPilot** (`http://localhost:3417`). Any other address (a Cloudflare tunnel, a server, your network) gets a "locked" page. Tracking links, unsubscribe pages, signup forms and provider webhooks always stay public.
- **Password login:** set one in **Settings → Security** (10+ characters), or on a server set the `MAILPILOT_ADMIN_PASSWORD` environment variable. Once set, every address needs to sign in. Sessions last 30 days; repeated wrong passwords are blocked for 15 minutes.
- **Hosting it (Render, Railway, Fly.io, a VPS…):** GitHub only stores the code, the host runs it.
  1. Set `HOST=0.0.0.0` (the host usually provides `PORT`) and `MAILPILOT_ADMIN_PASSWORD=<long password>`.
  2. Give it a **persistent disk** and point `MAILPILOT_DATA` at it (this holds all contacts, campaigns and settings).
  3. Keep it always-on (free tiers that sleep will miss scheduled sends and tracking hits).
  4. Put the site's https address in **Settings → Public web address**.
  5. Run `npm install` as the build step and `node server.js` as the start command. Back up the data folder regularly.

- **Auto-detect server settings:** in *Settings → Add account*, type your email address and press **Find** (or just tab out of the From email box). MailPilot checks its known-provider list, the Mozilla Thunderbird settings database, your domain's own autoconfig, your MX/SRV records, and finally probes common server names — then fills in SMTP plus IMAP **or POP3** (you can swap between them). POP3 accounts can read the Inbox; catching bounces automatically needs IMAP.

- **Per-campaign tools:** on the Campaigns list and on each campaign's page you can **Analyze** (open/click rates, funnel, opens over time, best hour, results by email provider, top links, most engaged people, delivery problems, plain-language insights), **Edit** (drafts and scheduled; sent campaigns can be renamed or copied), **Duplicate**, **Copy content to a template**, **Export recipients (CSV)**, **Delete**, and create a **Follow-up** draft for people who didn't open, didn't click, or opened but didn't click.

- **Wrong login alerts:** saving an account immediately tests the username/password and tells you plainly if it is wrong. If a login breaks later (changed password, revoked app password), MailPilot stops sending from that account, keeps the emails queued, pauses affected campaigns, shows a red banner on every page with a **Fix now** button, can pop up a desktop notification, and (if you set *Email me when a login breaks* in Settings) emails you from one of your other working accounts. Campaigns resume by themselves once the login is fixed. Accounts are re-checked every 30 minutes.

- **Sign in with Google:** *Settings → Security → Sign in with Google* (free; needs a Google Cloud OAuth Client ID + secret, steps are shown in the app). Only Google accounts or domains you list can get in; the first sign-in by a listed person creates their access (sign-up). Works alongside the password. Uses OpenID Connect with PKCE, verifies Google's signed token (signature, audience, expiry, nonce, verified email), and you can remove a person's access any time. Server settings can also be given as env vars: `MAILPILOT_GOOGLE_CLIENT_ID`, `MAILPILOT_GOOGLE_CLIENT_SECRET`, `MAILPILOT_GOOGLE_ALLOWED`.

## Things to know
- **Keep MailPilot running** while a campaign sends or something is scheduled.
- **Tracking/unsubscribe links** use *Settings → public web address*. `localhost` only works on your own machine; to make them work for recipients, expose the app with a free tunnel (Cloudflare Tunnel, ngrok) and paste that https address.
- **Deliverability:** free Gmail/Outlook accounts have daily caps (~300–500). For large lists use an SMTP service (Brevo, Amazon SES, Mailgun…) with your own domain's SPF/DKIM/DMARC set up.
- **Compliance:** only email people who opted in. Add your postal address in Settings; every email gets an unsubscribe link and List-Unsubscribe header automatically.
- Provider webhooks are protected by a secret in the URL (SNS message signatures are not verified) — keep those URLs private.
- Data lives in `data/` (SQLite). SMTP passwords are stored there unencrypted — protect that folder.
