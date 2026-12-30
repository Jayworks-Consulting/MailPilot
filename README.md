# MailPilot: open-source email marketing you run yourself

Campaigns, automations, signup forms, surveys, SMS/WhatsApp and an inbox in one app, on your own computer or server. No per-contact fees, and your lists stay with you.

- **Email:** block builder, HTML or plain text, A/B tests, conditional content, scheduling, client approval, extra From addresses and custom headers.
- **Audience:** lists, tags, segments, import with a dry run, list insights, preference centre, consent records.
- **Delivery:** you send through your own SMTP or provider account. Domain checks, link testing, per-provider results, warm-up and automatic safety stops.
- **For agencies:** a separate database per client, limited operator access, branded pages and client reports.
- **Connects:** REST API, webhooks, Zapier, and an MCP server for AI assistants.
- **Languages:** public pages in nine languages (Hausa, Yoruba and Igbo are drafts).

**Where it stops:** MailPilot does not deliver mail itself, so inbox placement depends on your sending service and domain setup. It runs as one server process with SQLite; see [How big can a list be?](#how-big-can-a-list-be).

## Screenshots

*Made-up data from the built-in practice client.*

![Home](docs/screenshots/home.png)

![Writing a campaign](docs/screenshots/editor.png)

![Contacts](docs/screenshots/contacts.png)

## How big can a list be?

Tested with 100,000 contacts on a laptop (Intel i5-1135G7, Node 24), sending to the built-in Test outbox:

| What | Time |
|---|---|
| Contacts page, search, reports | under 1.5 seconds |
| Import 100,000 rows | 30 to 60 seconds |
| Queue a campaign to everyone | about 15 seconds |
| Sending, with the account set to 3,000 a minute | about 3,000 a minute |

Large imports and campaign starts run in small batches, so tracking and unsubscribe links are still answered meanwhile (within about a second). If a very large import is interrupted, run it again: rows already saved are updated, not duplicated. Real sending is also limited by your provider. Larger lists have not been tested. Try your own size with `node scripts/loadtest.mjs 200000`.

## Quick start

You need [Node.js](https://nodejs.org) 22.13 or newer.

```
git clone https://github.com/Jayworks-Consulting/MailPilot.git
cd MailPilot
npm ci --omit=dev
node server.js
```

Then open http://localhost:3417. To practise without sending anything, add a **Test mode (sandbox)** account, or make a **Practice client** on the Clients page.

**On a server:** [HOSTING.md](HOSTING.md) covers Render, Fly.io and any VPS with Docker (for Docker on your own server, follow the step-by-step [SERVER-GUIDE.md](SERVER-GUIDE.md)). **For a colleague:** [COLLEAGUE-SETUP.md](COLLEAGUE-SETUP.md).

## Need it installed for you?

Installation, hosting setup, domain authentication (SPF, DKIM, DMARC), moving your contacts over and training are available as a paid service from **Jayworks Consulting**: email [jayworksconsulting@gmail.com](mailto:jayworksconsulting@gmail.com). Do not send passwords or contact lists by email.

## Acknowledgements

Some of the writing checks and ready-made sequences draw on the guidance in [marketingskills](https://github.com/coreyhaines31/marketingskills) by Corey Haines (MIT licence).

## Licence

Copyright © 2026 Jayworks Consulting.

MailPilot is free software under the **GNU Affero General Public License v3.0** (see [LICENSE](LICENSE)). You may use, change and share it. If you change it and let other people use it over a network, you must offer them your changed source code; set `MAILPILOT_SOURCE_URL` so the "Source code" link points to it. It comes with no warranty. You are responsible for emailing only people who agreed to hear from you.

See [CONTRIBUTING.md](CONTRIBUTING.md) to help, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Terms used in MailPilot

MailPilot uses the same words as other email marketing and automation tools:

| Term | Meaning here |
| --- | --- |
| **Contacts / subscribers** | The people you email. A contact is *subscribed*, *unsubscribed*, *bounced* or has *marked an email as spam* (spam complaint). |
| **Lists, tags, segments** | Lists are groups you email together; tags are labels; segments are contacts matching rules (for example "opened none of the last 3 campaigns"). |
| **Campaign** | One email sent (or scheduled) to a list or segment. **Recipients** are the contacts it goes to. |
| **Automation** | Emails sent automatically from a **trigger** (joins a list, clicks a link, a date), with **wait** steps and **if/else** conditions. |
| **Signup forms** | Forms that add **subscribers** to a list, with optional double opt-in. |
| **Survey** | One question sent by email and answered with one click: **CSAT** (satisfaction, 1 to 5) or **NPS** (would you recommend us, 0 to 10). Shows the score, comments and who answered what. |
| **Merge tags** | `{{first_name}}`-style fields that personalize each email. |
| **Subject line, preview text (preheader)** | What shows in the inbox before the email is opened. |
| **A/B test** | Two subject lines or versions sent to a small group; the winner goes to the rest. |
| **Send time optimization** | Each contact gets the email at the hour they usually open. |
| **Open rate, click rate (CTR), bounce rate, unsubscribe rate, spam complaint rate** | The standard campaign metrics. |
| **Resend to non-openers** | A new draft for contacts who did not open (or click) a sent campaign. |
| **Suppression list** | Addresses that are never emailed again (unsubscribes, bounces, spam complaints, invalid). |
| **Sunset policy** | Skipping contacts who never open or click, to protect your sender reputation. |
| **Spam score** | A pre-send check of how likely the email is to be filtered. |
| **Sending account, SMTP / API** | The service that actually delivers the email. **Test mode (sandbox)** sends nothing and saves to the Test outbox. |
| **Deliverability** | Whether email reaches the inbox: authentication (SPF, DKIM, DMARC), blocklists, bounce and complaint rates. |

## Start it
Run `npm ci --omit=dev` once, then double-click **start.bat** (Windows), **start.command** (Mac), or run `node server.js`. Then use MailPilot at http://localhost:3417 (start.bat and start.command open it for you). Needs Node.js 22.13+.

To give MailPilot its own app icon and window, open it in Chrome or Edge and choose **Install MailPilot** (in Edge: **… → Apps → Install this site as an app**). On a phone, once it is online, use **Add to Home Screen**.

## First 5 minutes
1. **Settings → Add account.** Pick Gmail/Outlook/etc. (use an *app password*) or **Test mode (sandbox)** to practise — nothing is really sent; see results under **Inbox → Test Outbox**.
2. **Contacts → Import.** Paste emails or a CSV (`email, first_name, last_name, company…`). Extra columns become `{{company}}`-style merge fields.
3. **Campaigns → New.** Write in **HTML** or **Plain text**; the preview updates as you type (desktop / phone / plain-text version, preview as any contact).
4. Send a test, then send now or schedule.

**Guided tour:** the first time you open MailPilot, an animated walkthrough points out each part of the screen (a spotlight, a moving cursor and short tips). Replay it any time with **▶ Take the tour** in the left menu, use ← → to move, or press Esc to close it.

## Finding your way around
- **Home** tells you what needs doing: sign-in problems, clients who replied, campaigns waiting for approval or ready to send, what is scheduled, plus a short setup checklist for the current client.
- **Ctrl+K** (or `/`, or the Search button) opens quick search: jump to any page, campaign, contact or client, or start an action.
- The menu is grouped (Work, Audience, Clients, Tools). **Settings** is split into tabs; a red dot shows when a sending account cannot sign in.
- Campaigns **save themselves** a couple of seconds after you stop typing, and when you leave the page. The status shows under the title.
- **Esc** closes any window. The **Theme** button switches between automatic, light and dark.

## Clients

**Clients** is a dashboard for everyone you work for.

- **At a glance:** totals across all clients (contacts, emails sent in 30 days, average open rate, sends planned this week), a **Needs you today** list (a sending account that cannot sign in, client replies to review, paused campaigns, a high bounce rate or spam complaints, each with a button that takes you to the fix), and a list of everything **going out in the next 7 days**.
- **Each client card** shows a health label (Healthy, Needs attention, Getting started, Quiet), contacts, sent, opened and clicked for the last 30 days, last and next send, and how far along their setup is. Search, filter, sort and switch between cards and a table. Pin favourites to the top (they also come first in the switcher, which gets a search box when you have many clients).
- **Client profile** (click a card): results and a 30-day chart, a **Get ready checklist** (brand, sending account, contacts, signup form, first campaign, reports) with a button for each step, recent campaigns, sending accounts, and details you keep for yourself (main contact, email, website, industry, private notes) that save as you type.
- **New client:** add the contact and website, and optionally **reuse another client's templates**. Contacts, sending accounts and passwords are never copied.
- **Archive** stops a client's sending and hides it; restore it any time. An archived client can be **deleted for good** after typing its name to confirm. The first client cannot be deleted.

## Working for several clients

If you run email marketing for more than one company, give each one their own **client** (use the switcher at the top of the left menu, or **Clients** in the menu). Every client has completely separate contacts, sending accounts, campaigns, forms, templates, suppression list and reports, kept in its own database file, so nothing can ever mix. The client's name and colour show at the top of every screen so you always know who you are working for. A person who unsubscribes from one client stays subscribed to the others.

- Sending, scheduling and automations run for **all** active clients at the same time.
- A wrong-password problem on any client's account shows a red **!** on the switcher.
- **Archive** a client to stop its sending and hide it (nothing is deleted); restore it any time.
- Each client has its own folder inside `data/workspaces/`; your original data is the first client (it starts as "My first client", or "Main workspace" on older installs: rename it to the real client under Clients, ⋯, Rename).
- Sign-in settings (admin password, Google sign-in) and the public web address are shared across all clients.

## Analytics

**Analytics** (in the menu under Work) is where you find out what is working. It answers four questions: how did it do, how does that compare with before, what should I change, and when should I send.
- **Choose what to look at:** any period (7 days to 12 months, this or last month, or your own dates), all email or only campaigns or only automations, or one single campaign or automation. Tick **Compare with the period before** to see every number move up or down (red or green, whichever is good or bad for that number).
- **Eight headline numbers**, each with a small trend line: emails sent, delivered, opened, clicked, clicked after opening, unsubscribed, bounced, spam complaints. Click one to put it on the chart.
- **What stands out:** plain-language findings written from your own results, such as your best and weakest campaign, whether opens and clicks are rising or falling, whether subject lines with a question, a name or an emoji do better for you, whether shorter ones win, your best time to send, and warnings about bounces, complaints and unsubscribes.
- **Over time:** an interactive chart (hover for the numbers) by hour, day or week, with the previous period as a dashed line.
- **Campaigns compared:** every campaign side by side with open, click, click-after-open, unsubscribe and bounce rates. Click a heading to sort, search by name or subject, click a row to open the campaign. Bars turn green when a campaign beats your own average.
- **When people read:** a weekday-by-hour map of opens or clicks in your local time, with your three best slots.
- **Phones, computers and mail programs:** collected from the day you install this version. Apple Mail's automatic opens are flagged, so you know opens can be overstated and clicks are the surer sign.
- **Most clicked links, readers by email provider** (gmail.com, yahoo.com…), **your audience** (how many subscribers are active, warm, cooling or cold, and how many joined and left), **delivery health** (bounces, complaints and unsubscribes against safe limits, and the reasons emails did not arrive), and **automations**.
- **Export** the campaigns, the day-by-day numbers, top links or providers as spreadsheets, or **Print** the page to save it as a PDF. **📄 Client report** takes you to the shareable report for your client.
- **Where in the world:** the countries and cities your readers open and click from, with a share for each. This needs a free location database, see **Locations** below.
- How it is counted: an email counts once as opened or clicked however many times it is opened, and rates use emails delivered in the period, so they never pass 100%.

## Locations (countries and cities)

MailPilot can show which countries and cities your readers open from.
- **Turn it on:** Settings → Data & privacy → **Locations** → **Download city database** (about 125 MB) or **country-only** (about 8 MB, a good choice on a small server). It is a free file from [DB-IP](https://db-ip.com) (CC BY 4.0) that is saved in your data folder and read from there. Nothing is sent to any service, and the file stays on your own computer or server. Press **Update** now and then (it is refreshed monthly). Prefer MaxMind GeoLite2? Put its `.mmdb` file on the server and set `MAILPILOT_GEO_DB` to its path.
- **What is kept:** only an approximate place (country, region, city) next to each open or click, and the contact's latest place. **The reader's IP address is never saved.** Switch **Record where readers are** off at any time. In some countries a place counts as personal data, so mention it in your privacy policy.
- **Where you see it:** Analytics → **Where in the world** (countries and cities for opens and clicks); the **Contacts** page shows 📍 under each person and has a **country filter**; the contact's window shows where they last opened an email; and the contact export has country, region and city columns.
- **What cannot be placed:** Gmail, Yahoo and Apple Mail's privacy feature open emails through their own servers, so those readers show as "not placed" (Analytics says how many). A place is approximate: usually the town, sometimes only the region.
- Opens recorded before you installed the database have no place, and places are recorded from then on.

## Home

**Home** starts your day: what needs you, how things are going, and what to do next, for the client you are working in.

- **Needs your attention:** one list across the whole product: a sending account that cannot sign in, paused campaigns, client approvals and change requests, sends going out today, serious deliverability problems, unread inbox messages, and other clients that need you (with a button that takes you straight to the fix). Hide any item until tomorrow with the ✕.
- **Key numbers** for the last 7, 30 or 90 days with change since the period before and tiny charts: subscribers (and how many are new or left), emails sent, open rate, click rate, bounces. Click one to go to its detail.
- **Activity chart** of sent and opened per day, plus what is **sending now** (with progress), what is **coming up** in the next 7 days, and **recently sent** with results.
- **Start something:** eight shortcuts (campaign, template, one email, import, signup form, automation, inbox, reports).
- **Set-up checklist** with a progress ring (name, account, contacts, brand, email-setup check, first campaign; then optional form, welcome automation, report sharing) that tells you the next step.
- **At a glance:** deliverability score, signups this week, automations running, unread mail. **Suggestion of the day** (bounce rate, best day and hour to send, a welcome automation, a signup form, or a template). **Your clients** (agencies) with who needs attention.
- **Customise:** switch any section off on this device.

## Sending through Brevo, and the unsubscribe link

**Brevo** (formerly Sendinblue) is a sending option next to SendGrid, Mailgun, Amazon SES and ZeptoMail. In **Settings → Sending → Add account** choose **Brevo**, paste a v3 API key (Brevo → your name → SMTP & API → API Keys), verify your sender or domain in Brevo, and press Test. The free plan allows 300 emails a day, and the account starts with that limit. If you use Brevo's "Authorized IPs", allow this computer's address. For bounces and spam complaints, add the webhook address shown in **Settings → Sending → Bounce & complaint webhooks** under Brevo → Transactional → Settings → Webhooks (tick Hard bounce, Blocked, Invalid email, Spam, Unsubscribed).

**Email header & footer** (Settings → General): one panel for everything at the top and bottom of your emails, with a live preview.

**Footer colour and spacing.** The footer has a **Background colour** option just like the header (works for the built footer, your own HTML and a picture). Its lines (message, links, unsubscribe, address, legal) are separate blocks with even spacing and a comfortable line height.

**Copy to the client (Bcc).** Settings → Sending → *Copy to the client (Bcc)*: add up to 5 addresses and every email sent for this client (or just the first 1/3/5/10 of each campaign) also goes to them as a hidden copy. Campaigns and automations can be switched separately. A refused Bcc address never marks the contact as bounced: the email is resent without the copy and the card shows a warning.

**Pictures that really show.** On the Review step of a campaign, **🖼 Check my pictures** (it also runs by itself) tests every picture: pasted-in pictures, share links (Google Drive, Dropbox), files on your own computer, dead or blocked links, pictures that are not pictures, WebP/SVG formats, plain http, and a public web address that only works on your computer. **Fix automatically** copies the pictures onto your server so they load the same everywhere and adds alt text, border and max-width. Some mail apps hide pictures until the reader taps "show images"; no sender can change that, so no tool can promise 100%.

- **Header:** your logo (from your brand, or an address you give), your business name when there is no logo, a tagline, alignment, colours and a line underneath. It goes at the very top of HTML emails.
- **Footer details:** a message, links to your website, Facebook, Instagram, X, LinkedIn, YouTube, TikTok and WhatsApp, a legal line (company name, registration number) and links to your privacy policy and terms. Plain-text emails get these lines too.
- **Three ways to build the header and the footer:** *simple* (the logo, text and links above), *your own HTML* (paste a snippet; scripts are removed, and merge tags such as `{{first_name|friend}}` work), or *upload a picture* (a PNG, JPG, GIF or WebP banner with a description, an optional link and the width you want). MailPilot tells you whether the picture is a good size: about **1200 × 250 px** for a header or **1200 × 300 px** for a footer (it shows at 600 px wide, so it stays sharp on phones), under about 200 KB. Too small, too tall or too heavy and it says so. Pictures are kept on your server, and the address in each email is built from your public web address when it is sent. If your own footer HTML includes `{{unsubscribe_url}}`, no second unsubscribe line is added; if it does not, the usual unsubscribe lines go underneath.
- **Unsubscribe link and address:** always included in marketing emails, because the law requires them. You choose the wording, size, colour and alignment.
- **Switches:** header and footer details can each be on or off **for all emails** here, and **again for each campaign** in the “Header & footer” bar above the email while you write it. A campaign you do not touch follows the default. One-to-one emails from the inbox never get a header or footer.

**Unsubscribe link and footer** (Settings → General): every marketing email gets an unsubscribe link at the bottom unless it already contains one. You choose the line above it, the wording of the link, alignment, size and colour, and whether your business address shows. A live preview shows the result. To put the link somewhere else, use the tag `{{unsubscribe_url}}` in a button or link (the builder has a ready-made Footer block, and the HTML editor has a footer snippet). MailPilot also sends the one-click unsubscribe signal with every campaign email, which is what makes Gmail and Yahoo show their own Unsubscribe button beside the sender name; this works through every provider, Brevo included.

## Settings

**Settings** is one place for everything, in seven groups on the left, with a **search box** that looks through every setting (try *password*, *backup*, *address* or *webhook*).

- **General:** your business name and address (in every email footer) and public web address; **Notifications** (where alerts go, and which ones: a sending account cannot sign in, a client answers an approval, a campaign pauses itself, a campaign finishes, plus a *Send a test alert* button); **Appearance** (theme, and compact spacing to fit more on screen).
- **Sending:** your sending accounts (with sign-in problems flagged), **Campaign defaults** (the account, open and click tracking, link tags for your website analytics and where replies go, which every new campaign starts with) and the bounce-report webhooks for SendGrid, Mailgun, ZeptoMail and Amazon SES.
- **Security & access:** admin password and Google sign-in.
- **Integrations:** API keys and webhooks to connect other tools.
- **Data & privacy:** what is and is not stored, location lookups.
- **Hosting & backup:** going online, backups and restore, running in the background.
- **Help & about:** keyboard shortcuts, the product tour, and diagnostics you can copy when asking for help (no passwords or contact details in them).

## Deliverability

**Deliverability** gives you one health score (0 to 100) and a short list of what to fix first, then the tools to fix each thing, in tabs.

- **Overview:** the score and four parts: *email setup* (SPF, DKIM, DMARC), *sending reputation* (bounces, spam complaints, unsubscribes over 30 days), *list quality* and *sending set-up* (a connected account, working sign-in, your business address in the footer, a public web address, no blocklist hits, warm-up, an alert email). Below it, a prioritised **Fix these first** list, each with the reason and a button that takes you to the fix.
- **Email setup:** every domain you send from, checked for SPF, DKIM, DMARC and mail servers, with the exact record to add and a Copy button. Results are remembered and feed the score.
- **Reputation:** the last 8 weeks of bounces, spam complaints and unsubscribes as small charts with the safe limit marked, and a week-by-week table.
- **List health:** verify contacts (finds typos, fake domains, throwaway and role addresses) and stop emailing the invalid ones; see how many people were emailed several times and never opened or clicked, download them, or tag them “unengaged” for a win-back campaign.
- **Sending:** daily limits, today's usage, and one-click warm-up per account; scan your inbox for bounce and complaint reports.
- **Content check:** see the spam-risk score and fixes for a draft campaign or text you paste, and check the links in it against blocklists.
- **Blocklists** and the **suppression list** are here too.
- **Safety settings (per client):** choose the bounce and spam-complaint levels at which a campaign **pauses itself** (or turn that off), and optionally have campaigns **skip people who never engage** (no opens or clicks in 90, 180 or 365 days after several sends). Skipped people stay on your list.

## Reports

**Reports** shows one client's results for any period (7, 30 or 90 days, this or last month, this or last quarter, this year so far, any of the last 12 months, or custom dates), with a comparison to the previous period that you can switch off. Click a column in the campaigns table to sort it.

- **Customise (side panel, with a live preview):**
  - *Look:* report title, accent colour, your agency name and logo, footer text.
  - *Sections:* switch each part on or off (summary note, key numbers, highlights, suggested next steps, chart, campaigns, automated emails, links, list health, when people read), or start from a preset (full, executive summary, campaign focus, audience focus).
  - *Goals:* set targets for open rate, click rate, unsubscribes and bounces. The report shows whether each was met.
  - *Note:* a few words to the client at the top.
  - *Options:* compare by default, whether the client can choose the period on their link, and which period their link starts on.
- **Suggested next steps:** plain-language advice based on the numbers (for example, clean the list when bounces are high, or schedule the next send for the day and hour when most opens happen).
- **Share:** a private report link the client can open without a password (totals only, never contact email addresses; MailPilot must be reachable online). It can expire (7, 30, 90 days or a year) and shows how many times it was opened and when; the client portal; or an automatic weekly or monthly email of the report.
- **Download:** print or save as PDF, campaigns as CSV, or the key numbers as CSV.
- **All clients:** one page with every active client side by side for the same period: totals, each client's open, click, unsubscribe and bounce rates with change since the previous period, list growth, and whether they hit their goals. Click a client to open their report. Download it as CSV.

## Client approval

For client work, open a campaign's last step (**Review & send**) and press **Send for approval**. MailPilot makes a private link; send it to your client (copy it, or use **Email it**). They see the exact email on a computer or phone preview, who it goes to (a count, never email addresses), and when, then press **Approve** or **Request changes** with a comment.

- **Nothing sends until it is approved.** The Send button stays locked, and a scheduled campaign that is not approved goes back to a draft instead of sending.
- **Editing cancels the approval.** If you change the subject, body, audience or sender after they approve, it needs approving again. Put the change back and the approval returns.
- **Changes requested?** Their comment shows on the campaign. Edit it, press **Send for approval again**, and they use the same link (a history of rounds is kept).
- **You are told:** a 💬 appears in the client switcher and on the campaign list, and (if you turned on notifications under **Settings → General → Notifications**) you get an email.
- **Approved by phone or email instead?** Press **Mark as approved (outside MailPilot)** to record it.
- Make a **New link** or **Stop requiring approval** at any time. For clients to open the link, MailPilot must be reachable online (set your public web address in Settings).

## Going online (hosting)

To let clients open report and approval links at any time, and to send scheduled emails while your computer is off, run MailPilot on an always-on server. **Read `HOSTING.md`** for step-by-step setup on Render, Fly.io, or a temporary free tunnel. Ready-made files are included: `Dockerfile`, `render.yaml`, `fly.toml`.

**Which clients an operator can open:** in Settings → Security & access, under *Operators*, tick the clients each operator may work on (the shared password, each Google email, or a whole `@domain`). They see only those: not in the client list, reports or calendar, and anything else is refused. An operator with no clients is not allowed; choose *All clients* for full access.

**More guides:** `COLLEAGUE-SETUP.md` (installing it for a colleague on Windows, Mac or online, the limited *operator* access, and the practice client), `ARCHITECTURE.md` (how it works, for a developer joining the project), and `HOSTING.md` (putting it online).

- **Settings → Go online (hosting)** shows a checklist (public address, admin protection, backups) and can **test which email ports your server allows**. Most hosts block normal email ports, so send through SendGrid, Mailgun or Amazon SES when hosted (ZeptoMail works too, for automatic transactional emails).
- **Backups and moving hosts:** a copy of every client's data is saved daily (last 7 kept), you can **download everything as one file**, and you can **restore** a backup on any MailPilot server (safety copy first, nothing changes if the file is not valid). That is how you **switch hosts at any time**: download, set up the new host, restore, point your domain at it. Use **your own domain** from the start so links in emails you already sent keep working after a move. Keep backups private: they contain your sending-account passwords.
- Settings for the server: `MAILPILOT_ADMIN_PASSWORD` (your sign-in), `MAILPILOT_DATA` (data folder, must be a persistent disk), `HOST=0.0.0.0` and `PORT`. The public web address is picked up automatically on Render and Fly.io (or set `MAILPILOT_PUBLIC_URL`). Health check: `/healthz`.
- Run **one** copy only.

## Automations

**The visual flow builder.** Open an automation and you see it drawn as a flow, from the start down to the finish.
- **Start from a ready-made one:** Welcome series, Nurture new leads, Follow up on interest (different emails for people who clicked and people who did not), Win back quiet subscribers, Look after new customers, Birthday wish, Thank people who click, or a blank flow. Replace the [bracketed notes] with your own words; nothing sends while one is left in.
- **Add steps** by pressing **＋** between any two boxes, by clicking a step in the bar at the top, or by dragging it into place. Steps: send an email, wait, **if / else**, change tags, change lists, stop.
- **If / else splits the flow in two**: *Yes* on the left, *No* on the right, each with its own steps, and both sides meet again underneath. Branches can hold more branches. Leave a side empty if nothing should happen there.
- **Move things by dragging the ⠿ grip** (into another branch too), duplicate with ⧉, delete with 🗑. Click any box to change it in the panel on the right: wait times with quick picks, the email's subject, “Write the email” (any format), **Send me a test**, tags, lists and the question to ask.
- **Live numbers on each box** while it runs: how many emails went out, how many opened and clicked, and how many people are waiting at that step.
- **It tells you what is missing** (no subject, nothing written, an unfinished question, no sending account, steps after a Stop) and will not switch on until it is fixed. **▶ Walk through** shows what one person would receive and when, including both branches.
- **Everything saves itself.** The switch at the top turns the automation on or off. If people are part-way through when you change it, they stay on the step they were on.
- Automations made earlier open as a flow too. The few with jumps a flow cannot show open in the classic list editor.

**How it works.** Each automation has three parts:

1. **Starts when…** (as many as you like): someone joins a list, gets a tag, clicks a link (any link, or one containing a word like "pricing"), opens a campaign email, or a date on their profile arrives (a birthday or renewal date, on the day or some days before or after; use `YYYY-MM-DD` or `DD/MM/YYYY`).
2. **What happens next**, a flow of steps: send an email, wait, **if/else** (opened or clicked the previous email, has a tag, is on a list, a profile detail equals…, opened any email in the last N days), add or remove tags, add or remove from a list, or stop. An if/else can carry on, stop, or jump to a later step. Put a **wait** before an if/else so people have time to open or click.
3. **Stops early when…** (optional): they get a tag, join a list, or click a link in the automation. People who unsubscribe always stop.

Tip: "Also add people who already match" starts the automation for existing contacts. Birthdays use "go through again every year" automatically.

## Contacts

The Contacts page has your **lists, segments and tags on the left** and the people on the right.
- **Lists:** click one to see who is in it. Double-click its name (or press F2, or use the **⋯** menu) to **rename** it. The menu also **merges** it into another list (forms, automations and campaigns follow), **exports** it, or **deletes** it. Deleting a list never deletes the people. List names must be unique.
- **Selecting people:** tick some, or tick the top box and choose **Select all N that match** to act on everyone in the search or list, across every page. Then add them to a list (or a brand-new one, or *move* them), add or remove a tag, unsubscribe or resubscribe, or delete.
- **Finding people:** search, filter by status, sort (newest, oldest, email, name, most engaged) and choose 25, 50 or 100 per page.

Click any contact to see their **profile**: engagement score, a timeline of every email received, opened and clicked, the automations they are in, their lists, custom details, and private **notes**. The **score** (0 to 40) is opens plus three times clicks over the last 90 days; sort by "most engaged", and use it in segments. Filter by **tag** with the tag chips, add or remove a tag for many people at once, and rename or delete tags in bulk. For privacy requests: **Their data** downloads everything held about a person, and **Erase** removes them and all their history (their address stays on the do-not-email list unless you choose otherwise).

## Managing campaigns
- **Campaigns page:** filter by Drafts, Scheduled, Sending, Paused, Sent or Archived, search by name or subject, and sort (newest, name, recently sent, best open rate). Each row shows what it needs: **Continue** a draft, **Resume** a paused one, **Watch** a live one, or see **Results**.
- **Rename any campaign** (even a sent one): double-click its name, or open the **⋯** menu. Inside the editor the name is the big title at the top: just click it and type.
- **⋯ menu:** rename, duplicate, edit, analysis, pause, **archive** (hides it but keeps the results) or delete. A campaign that is sending can't be deleted until you pause it.
- **Several at once:** tick campaigns to archive, restore or delete them together.
- Everything you type in the editor saves itself.

**The drag-and-drop builder:**
- **Three panels:** blocks and layouts on the left, your email in the middle (it looks exactly like what people will get), settings for whatever you click on the right.
- **Add things** by dragging them onto the email (a blue line shows where they will land) or just clicking them. Blocks: heading, text, image, button, divider, space, social links, video, menu, custom HTML and footer.
- **Rows and columns:** drag in a layout (1, 2, 3 or 4 columns, or 30/70 and 70/30), then drop blocks into any column. Columns stack on phones by themselves; check it with the **Phone** button.
- **Type right on the email.** Click any text to edit it. Select words to make them bold, italic, underlined, coloured, a list or a link, or to insert the person's name.
- **Pictures:** upload from your computer (PNG, JPG, GIF or WebP, up to 5 MB), reuse them from **My pictures**, or paste an address. Uploaded pictures are hosted by MailPilot, so your readers need MailPilot to be online at a public address (Settings).
- **Ready-made sections** (header, headline with button, features, call-to-action, testimonial, footer), and **💾 save any row** as your own section.
- **Undo and redo**, move up/down, duplicate and delete on every block and row. Delete removes the selected block.
- **Email design:** click an empty spot to set colours, width, font and sizes for the whole email.
- The email is written as email-safe HTML (tables and inline styles, with Outlook support), and designs from the older, simpler builder still open.

**The plain-text writer** (choose **Plain text** when you start a new email):
- **A calm page to write on.** No toolbars, no template, no logo. **⛶ Focus mode** hides everything except the subject and the page (Esc to leave). It shows a word count and reading time.
- **Write in Markdown style:** `**bold**`, `_italic_`, `# heading`, `- list`, `1. numbered list`, `> quote`, `[words](https://…)` for links, `---` for a line. Ctrl+B, Ctrl+I and Ctrl+K do bold, italic and link. Lists continue when you press Enter (press Enter on an empty item to end the list).
- **Type @ to personalise.** A small menu offers first name, last name, full name, email, the unsubscribe link, and any extra details you imported (company, city…). Pick one and it is inserted as a tag such as `{{first_name|there}}`, with the fallback word (“there”) selected so you can change it. The **＠ Personalise** button does the same.
- **Two ways to send it:** **Plain text only** (true plain text: bold and links turn into plain words, `[our site](https://x.com)` becomes `our site (https://x.com)`) or **With light formatting** (a simple note-style email where bold, links and lists work, still with no template). Both are made from the same words, and you can switch at any time.
- **＋ Signature:** save your sign-off once, then add it to any email with one click (Shift-click to change it).
- Switching to **HTML code** or the **Builder** keeps your light-formatting version as ordinary HTML. Switching from HTML to plain text keeps the plain-text words and replaces the design.

**The HTML email editor** (choose **HTML code**, or **Upload HTML** when you start a new email):
- A real code editor: colours, line numbers, auto-closing tags, tag and attribute suggestions (type `<` or press Ctrl+Space), matching-tag highlight, folding, find and replace (Ctrl+F), comment toggle (Ctrl+/), and unlimited undo.
- **Upload HTML:** open an `.html` file from your computer, or drop one onto the editor. You can also paste a whole page or any piece of HTML. New emails start from a clean, responsive template instead of an empty box.
- **✨ Format** tidies the indentation. **🧷 Inline CSS** moves `<style>` rules into each tag, because many email programs ignore `<style>` (phone-layout and hover rules stay where they must). **📐 Email template** wraps loose HTML in a full responsive page. **⬇ Download** saves your HTML as a file.
- **＋ Snippet** inserts tested pieces: bulletproof button, picture, two columns that stack on phones, divider, space, hidden preview text, social links, footer with unsubscribe, and the first-name greeting.
- **A checker** tells you what email programs break on, with the line number: scripts, forms, iframes and video, flexbox and grid, positioned elements, background pictures (Outlook), pictures without alt text or width, http:// pictures, empty links, unclosed tags, a missing doctype or viewport tag, and emails over 102 KB (Gmail cuts those off).
- The live preview (desktop and phone) updates as you type. Personalisation like `{{first_name|there}}` works everywhere.

**Writing and sending an email (three steps, with a ✓ when each is done):**
1. **Who & from:** pick the sending account and the lists.
2. **Write & preview:** a new email first asks how you want to write it: **Design it** (drag-and-drop builder), **Write HTML**, or **Plain text**. Only the tools for that format are shown: the builder has just the builder, HTML has the code box and block buttons, and plain text is a single box with no design or preview-text options. You can switch format any time, start from a template (filter by HTML, plain text or yours), and see a live preview on desktop and phone. The subject line counts characters and can include the person's name.
3. **Review & send:** a summary of who it goes to, from where, with what subject, then a checklist, a test email to yourself, and **when** (now, or schedule with quick picks like Tomorrow 9:00). Extras (smart sending, tracking, attachments, replies and client approval) are under **More options**. You confirm once before anything is sent.

## Templates

**Turn a campaign into a template.** In Campaigns, open a row's **⋯** menu (or the campaign page's **More actions**, or the **Save as template** button while editing) and choose **Save as template**. It keeps the subject, preview text and the whole email, and files it under Templates › My templates in the category "My campaigns". Works for drafts and for campaigns already sent; the campaign itself is not changed.

**62 ready-made emails** for the things businesses write most, each one a click away from a campaign. Open **Templates**, search or filter (B2B or B2C, designed or plain text, 12 groups), preview on desktop and phone, and choose **Use in a new campaign** or **Save to my templates**.

- **What is in it:** welcome and onboarding (SaaS welcome, trial started, day-2 tips, meet your account manager); newsletters (monthly, industry digest, product roundup, founder letter); promotions (flash sale, seasonal sale, new arrivals, back in stock, abandoned cart, VIP early access, free shipping, B2B offer); sales outreach (cold intro, value-first intro, meeting request, demo invitation, referral ask, partnership); follow-ups (bump, third touch, breakup, proposal, thanks after a meeting); events and webinars; orders and bookings (confirmation, shipped, appointment and reminders); feedback (review request, NPS survey, case study, testimonial ask); win-back and retention (we miss you, trial ending, trial ended, inactive account, cancellation, rewards); billing (invoice, overdue reminder, renewal, receipt, card expiring); announcements (launch, changelog, policy, maintenance, pricing change); seasonal (holiday, new year, birthday, thank you). Outreach and follow-up templates are plain text, written like a person.
- **Your brand:** click the brand button to set your business name, colour, logo address, website and sender name. Every template is rebuilt with them, so what you preview already looks like yours. Each client has its own brand.
- **Fill in the brackets:** words like `[Product name]` or `[date]` are for you to replace; `{{first_name|there}}` fills in each person's name when you send.
- **My templates:** favourite, group, rename, duplicate, search, sort by newest, name or most used, and see how often each one was used. Edit them in the same editor as campaigns. The "Start from a template" button inside campaigns and automations opens the same gallery.

## Attachments, link tags, templates

- **Attachments:** in a campaign's last step, an automation email, or the compose window (10 MB per file, 20 MB per email; programs like .exe are refused). Files are stored inside the client's database, so they travel with backups. Emails with attachments are filtered more often, so for big lists link to the file instead.
- **UTM tags:** tick "Add UTM tags to every link" so the client's Google Analytics shows visits from the email. Existing tags and the unsubscribe link are never touched.
- **Templates:** 17 ready-made starters (newsletter, welcome series, event invitation, webinar reminder, product launch, review request, birthday, "we miss you", booking confirmation and more).

## Calendar

See what is going out and when, as a **Month**, **Week** or **List** view (the gear sets which one opens first).

- **Drag to reschedule:** drag a scheduled campaign to another day (or hour, in Week view) and confirm the time. Drag a draft from the tray under the calendar to schedule it. Phones and tablets use the Reschedule button in the details window instead.
- **Click anything** for a details window: status, when it goes out, who will receive it, how many opened it, then open, reschedule, send back to draft, or duplicate.
- **Click a day** to add a note (a reminder, a deadline, "Black Friday starts"), schedule a draft there, or start a new campaign. Notes can be coloured and dragged to another day. They belong to the client you are working in.
- **Filters and summary:** switch Sent, Scheduled, Sending and Notes on or off; a line shows how many are scheduled or sent and the average open rate for what you are looking at. "All clients" shows every client together.
- **Settings (the gear):** first view, week start (Mon/Sun/Sat), weekends on or off, 12 or 24-hour clock, colour by client or by status, row height, the hours Week view shows, the time suggested for new schedules, show or hide the drafts tray and notes.
- **Use it in another calendar:** download an .ics file (a snapshot of the next 90 days and your notes) and import it into Google, Apple or Outlook Calendar.
- **Keyboard:** `t` today, arrow keys previous/next, `m` `w` `l` for the views, `n` new note.

## Email coach
Guidance for the person writing and sending. It uses rules and your own history; nothing is sent to any outside service, and it never blocks you.
- **Subject coach** (on the *Write* step, under the subject box): a score from 0 to 100 as a guide, the specific things to fix and why, and how the subject and preview text look on a phone. It catches things that are easy to miss: a name tag with no fallback (`{{first_name}}` shows blank for people with no name; use `{{first_name|there}}`), a number in the subject that the email never mentions, urgency with no real date, ALL CAPS, spam-filter words, leftover `[brackets]`, missing or repeated preview text, and subjects that are too long for a phone.
- **Ideas to start from:** six subject lines for the kind of email you are writing (a sale, newsletter, event, welcome, win-back, feedback request, or news), guessed from your words and changeable. They carry the client's brand name. Press *Use*, or *Use as B* to test one against your own subject.
- **What your own emails show:** from the client's sent emails, which wording went with higher or lower open rates (a question mark, a number, an emoji, the reader's name, short or long). A finding is shown only when there are at least 3 emails on each side and the gap is at least 3 points, and it always says how many emails it rests on. Open rates are approximate, so treat these as things to try, not rules.
- **Before you send** (on the *Review and send* step): notices when many of the people got an email in the last two days, when much of the audience has not been emailed for 90 days (cold lists bounce more), when people have ignored five or more emails, and when a big audience has no A/B subject test.

## Surveys
**Surveys** (menu, under Audience) asks customers one question, or several, and shows the answers.
- **Ready-made:** *Customer satisfaction (CSAT)*, *Net Promoter Score (NPS)*, *Customer feedback form* and *Event feedback*. You can also write a pick-one question, or start a blank feedback form.
- **Questions:** the first question can be answered with one click from the email. Add any number of follow-up questions: rating 1 to 5, rating 0 to 10, pick one, pick several, yes or no, short answer, long answer. Mark each as required or optional, and move them up or down. A *feedback form* has no one-click question: the email shows a "Take the survey" button.
- **Looks like the client:** the page and the email buttons use the client's brand colour and logo (set under Templates, Brand). Each survey can have its own colour, background, lettering and button wording, with a live preview of the page and of the email as you type.
- **Sending:** paste the tag `{{survey_N}}` into any campaign or automation email, or press *Start a campaign with this survey*. A survey must be **Open** before an email that contains it can be sent. A shared link is also available for websites and social posts.
- **Answers are confirmed:** opening a button shows the choice and a *Send my answer* button. Nothing is recorded until it is pressed, so email security scanners cannot create false answers. Someone who answers again replaces their earlier answers.
- **Results:** score (NPS or CSAT), then a chart or list for every question, with filters for the last 7, 30 or 90 days and for groups such as promoters or detractors. Download everything as a CSV, with one column per question.
- **Using the answers:** save a segment such as *Promoters*, use the survey rules in the segment builder, or start an automation when someone answers (optionally only for a score range).
- **Honest numbers:** a score is shown only when there are answers, and the response rate appears only once the survey has been emailed.
- **Not included:** questions that appear only after a certain answer (branching), several pages, and matrix or ranking questions.

## View in browser and the public archive
- **View in browser:** put `{{view_url}}` in an email (for example in a link at the top) and it opens that person's own copy as a web page, with their name filled in. Or switch on **Settings → Sending → Web version and public archive → add a “view in browser” line** and MailPilot adds a small line to the top of every campaign (an email that already has its own link is left alone). The page runs no scripts and is not counted as an open; the web address of the app must be reachable by your readers (**Public web address of this app**).
- **Public archive:** on **Campaigns**, open a sent campaign's **⋯** menu and choose **Publish on the public archive** (the link is copied). Published campaigns are listed on a page anyone can open (`/archive/w1x`, where `1` is the client's number) with an **RSS feed** (`/feed.xml`). Archived pages are shown to an anonymous reader: names and other personal tags are left empty, the unsubscribe link goes nowhere and nothing is tracked. Nothing is published unless you choose it; taking it off, or archiving the campaign, removes it at once. Give the page a title in the same Settings card.

## Signup forms
**Share links and QR codes:** open a form, then the **Share and QR** tab. Pick where you will share it (Instagram, WhatsApp, a flyer, an event, or your own name for the place) and MailPilot makes a link ending in `?src=instagram` and a matching **QR code** you can download (PNG, or SVG for print) or print on a ready-made sign. The same form can have a different link and QR code for every place. When someone signs up through it, MailPilot remembers the place, and the same tab shows, for each place, how many people opened the form, how many signed up and the share who did. You can also find people by place (segment rule *Signed up through…*), see it on their profile, and it is a column in the contacts download. A form pasted on a website can carry a tag too: add `data-source="partner-site"` to the pasted script. Tags are tidied to short lowercase labels; a person already on your list keeps their original place; opening a link from the editor is not counted as a visit.


A pop-up form can show after a wait, part-way down the page, when the visitor is about to leave, or from a button.

Let people subscribe from your website. Open **Forms**, pick a ready-made start (newsletter, newsletter with a name, free download, event, waiting list), and the editor opens with a **live preview** beside it. Changes save by themselves.

- **33 ready-made forms:** choose **New form**, search or filter by B2B and B2C, preview each one, and start from it. Newsletters (simple, with a name, industry, lifestyle, free guide or download); leads and sales (request a demo, contact sales, request a quote, free audit, free trial, partner application, feedback, beta access); events (webinar, conference, RSVP, class booking); offers and loyalty (10% off, birthday club, rewards club, giveaway, restock alerts, VIP list, local specials, property alerts); launches and waiting lists; preferences, community and job alerts. Each one sets the questions, wording, tags, colours and thank-you message, and you can change all of it.
- **More kinds of question:** short answer, long answer, dropdown, pick several, date, tick box, phone. A birthday saved this way works with the birthday automation.
- **Email me:** turn on **Alerts → Email me** and every real entry (not bots, not refused ones) is emailed to your alert address, which is ideal for demo, quote and contact forms. Set that address in Settings.
- **Fields:** a title, a short description and a button label; first name and any questions you like (last name, phone, company, short answer, dropdown, tick box, required or not, up to 8). Answers are saved on the contact, so you can use them in emails and segments (for example `{{company}}`). Optionally add an agreement tick box (the wording and date are stored on the contact) and tags for everyone who signs up (tags can start an automation, such as a welcome series).
- **Design:** five ready-made looks, your own colours, rounded corners, width, font, left or centred text, "email and button on one row", or no box at all so it blends into your page.
- **After signup:** a thank-you message or a page to send them to. With confirmation emails on (double opt-in), you also choose what the confirmed page says or where it goes, and you can change the confirmation email's wording, button text and sender. Tags are added once they confirm.
- **Add to website:** copy a one-line script that shows the form on a page (it resizes itself and shows the thank-you message without reloading), or a **pop-up** that appears after a few seconds and is not shown again for two weeks after it is closed. You can also share a plain link, or paste basic HTML and design it yourself.
- **Results:** each form shows views, signups, the conversion rate, how many are waiting to confirm, and the latest signups. Turn a form **off** and visitors see "Signups are closed".
- **Signup protection** (Settings → Data & privacy → *Signup protection and privacy*): refuse throw-away addresses (Mailinator and the like), never accept chosen email domains, or accept **only** chosen domains (sub-domains count). The rules apply to forms, imports and the API; an import says how many rows it skipped. Optionally add an **"I am not a robot" check** (Cloudflare Turnstile or hCaptcha, using your own free keys; if the provider cannot be reached, nobody gets through). Each signup keeps **proof of consent**: when, through which form and, only if you switch it on, the network address; a confirmed signup also keeps when it was confirmed. It shows on the person's profile and in the contacts download (`agreed_at`, `agreed_from_address`).
- **Preference centre:** on a list, press **🔔 Preference centre** to show it on the page the unsubscribe link opens (with its own name and one-line description). People can keep or leave each list without leaving everything; someone who leaves a list stays in your contacts but is not emailed through it. Leaving every list they are on is a full unsubscribe, and the one-click unsubscribe button in mail apps always leaves completely. The same page lets people **download a copy of their data** or **delete it** (two steps; their address is then blocked so it is not added again), and you can switch either off. Put `{{preferences_url}}` in an email to link straight to it.
- **Safe by default:** a hidden trap and a timer catch bots; there is a limit on signups per network; signing up with someone else's address never overwrites what you already know about them; people who bounced or complained are never added back.

## Client reports by email, calendar, client portal

- **Email this report automatically** (Reports page): every month (or week) your client gets a short summary by email with a button to the full report. Each recipient gets their own copy. Switching it on does not send for a period that already ended; use "Send me a test" to see it first. Needs a real sending account.
- **Calendar:** what was sent, what is scheduled, and which drafts are waiting, with approval status. Tick **All clients** to see everyone at once; click an item to open it (it switches client for you).
- **Client portal:** one private page per client showing what is **waiting for their approval**, what is coming up, what was sent recently and the headline results. Reports page, "Client portal". No password; totals only, never contact details.

## Transactional email (one email to one person, from your own software)
`POST /api/v1/send` sends a single email, for receipts, password resets and booking confirmations. Make the email on the **Templates** page with tags like `{{order_number}}`, then call it with the person's address and your values:

```
curl -X POST https://your-mailpilot/api/v1/send -H "Authorization: Bearer YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"to":"ada@example.com","template":"Order receipt","data":{"order_number":"1042","total":"£59.00"}}'
```
Instead of `template` (name or number) you can send `subject` with `html` or `text`. Optional: `account` (sending account name or number; the first working one is used otherwise), `from` (one of that account’s From addresses), `headers` (an object such as `{"X-Order": "1042"}`), `reply_to`, and `idempotency_key` so a retry within 24 hours never sends twice. Differences from campaigns, on purpose: **no unsubscribe footer, no header or footer frame and no tracking**; people who unsubscribed from your newsletters still get it, but addresses that **bounced, complained or were erased** do not (the call answers 409); nobody is added to your contacts. Values you send are made safe for HTML, and names ending in `_url` must be full `http(s)` addresses. A failed send answers 502 with the reason; a permanently refused address is added to the do-not-email list. The same 120-requests-a-minute limit applies. The last sends are listed in Settings → Connect other tools.

## Connecting other tools (API and webhooks)

In **Settings → Connect other tools**, each client can have **API keys** (a website form, Zapier or Make can then add contacts, add or remove tags, unsubscribe, and read lists) and **webhooks** (MailPilot calls your URL when someone subscribes or unsubscribes (imported contacts count as joining a list, not as subscribing), a tag is added, an email bounces, a client approves, a campaign finishes, and more; opens and clicks are available too). A key only ever sees its own client. Webhooks are signed (HMAC-SHA256), retried if your tool is down, and cannot be pointed at private networks. The API is rate-limited to 120 requests a minute per key, and people who unsubscribed can never be added back through it.

## Encrypted passwords
Sending-account passwords, webhook secrets and the Google sign-in secret are stored **encrypted** (AES-256). The key is not inside the databases or backups, so a copied database or a downloaded backup does not reveal them. It lives in `secret.key` in the data folder, or comes from the `MAILPILOT_SECRET_KEY` setting if you set one (use that on hosting platforms). Passwords saved by older versions are encrypted automatically the next time MailPilot starts, including older backup copies.
- **Keep the key safe.** If you lose it, nothing is broken, but each account shows “type the password again”.
- **Moving to another server:** download the key in Settings → Hosting & backup and set it on the new server as `MAILPILOT_SECRET_KEY`, then restore the backup. Or skip the key and just type the passwords again.
- This protects stored copies. Anyone who can use your admin screens or read the whole data folder (database and key together) is not stopped by it.

## Replies: reply-able or no-reply

Every email (a campaign, an automation email, or a one-off email) has a **Replies** setting:

- **Replies come to me** (default): the sending account's address (or its saved Reply-To).
- **Replies go to another address**: for example the client's support inbox.
- **No-reply**: "Reply" goes to a no-reply address (`noreply@` your sending domain, or one you choose), the email is marked as automated so out-of-office replies stay away, and the footer says replies are not monitored.

Tip: inbox providers favour emails people can answer, so for marketing emails "Replies come to me" usually delivers better. Use no-reply for notices and receipts. Changing this after a client approved a campaign asks for approval again.

## Inbox

A three-pane mailbox: **folders** (with unread counts) on the left, the **message list** in the middle, the **reading pane** on the right (or below, or list-only, your choice).

- **List:** avatars, first words of each message, day headings, stars, tick boxes for **bulk actions** (archive, delete, spam, read/unread, star, move). Replies to the same subject are **grouped into one conversation**, including what you sent.
- **Search words:** `from:anna  to:me@x.com  subject:invoice  is:unread  is:starred  has:attachment  after:2026-10-01  before:2026-11-01`, plus the quick buttons All / Unread / Starred / Files.
- **Reading:** reply, reply all, forward, archive, delete, spam, move to a folder, **snooze** (it disappears and comes back as unread), unsubscribe button for mailing lists, show original, print, download attachments. Pictures from the internet stay hidden until you allow them (once, or always for that sender).
- **Writing:** Reply and Write open a plain, distraction-free writer with To / Cc / Bcc, your **signature**, an auto-saved draft, **Undo send** (5 seconds by default) and a copy kept in your Sent folder (Gmail/Outlook and similar already do that themselves).
- **Keyboard:** `j`/`k` move, `Enter` open, `e` archive, `#` delete, `!` spam, `s` star, `r`/`a`/`f` reply/reply all/forward, `c` write, `/` search, `g` then `i`/`t`/`d`/`a` to jump to folders, `?` for the full list.
- **New mail:** the Inbox menu item and the browser tab show the unread number, checked every few minutes (you choose), with optional desktop notifications.
- **Inbox settings (the gear):** layout, row height, previews, grouping, when a message counts as read, picture policy and trusted senders, what Reply means, undo-send delay, refresh time, notifications, shortcuts, and per mailbox: signature and whether to keep a copy of sent mail.
- The **Test outbox** (practice mail from a test-mode account) is still in the mailbox picker.

(Tested against a test IMAP server; try it with your own mailbox before relying on it.)

## What's inside
- HTML and plain-text emails, **drag & drop visual builder** (heading, text, image, button, 2 columns, divider, space) or raw HTML code, live preview, spam/quality checklist, 17 starting layouts, 62 ready-made emails, saved templates
- Personalisation: `{{first_name|there}}`, `{{last_name}}`, `{{email}}`, custom fields
- Lists, tags, CSV import/export, dedupe + validation, automatic unsubscribe handling
- Campaigns: scheduling, pause/resume, A/B subject test, pacing + daily limits, retry on temporary errors, bounce marking
- Tracking: opens, link clicks, unsubscribes, per-link and per-recipient report
- Automations: welcome and drip series started by joining a list, a tag, a signup, a date, a click and more
- Inbox (IMAP) with reply, quick one-off emails, Test Outbox

## More delivery tooling
**Deliverability** has three new areas, next to the checks it already had:
- **Test every link** (Content check): opens each link in an email, follows redirects, and reports broken pages, slow sites, shortened links, plain `http://`, bare IP addresses, addresses that only work on your own computer, and links whose visible words name a different website than where they go (a phishing signal). Personalised links such as the unsubscribe link are recognised and skipped.
- **Inbox providers**: bounces, opens, clicks, spam reports and unsubscribes per provider (Gmail, Yahoo and AOL, Outlook and Hotmail, Apple, Proton, everything else), with a plain-words hint when one provider stands out. A problem at only one provider is invisible in the overall numbers.
- **Gmail and Yahoo rules**: the seven rules these providers apply to bulk senders (SPF, DKIM, a DMARC policy, one-click unsubscribe, spam complaints under 0.3%, a postal address, sending from your own domain), checked against your setup. It also holds the **daily watch**: every day each sending domain is checked again, and you are emailed if something got worse (a record disappeared, a policy weakened). Switch it off or run it now from the same tab.

## Zapier, Make and n8n
`integrations/zapier` is a ready-made Zapier app (nine instant triggers, seven actions, a contact search) for your own Zapier account: see its README for the five-minute setup. The API grew to support it and works the same for Make and n8n: `GET /api/v1/contacts` (newest people), `GET /api/v1/contacts/find?email=` (an empty list when nobody matches), `POST /api/v1/contacts/lists` (add and remove), and subscriptions for "tell me when…": `POST /api/v1/hooks` (url, event), `GET /api/v1/hooks`, `DELETE /api/v1/hooks/ID`, plus `GET /api/v1/samples/EVENT` for example payloads. Subscriptions made through the API are named "API: …" in your webhook list, are limited to 200, and cannot remove the webhooks you made by hand.

## Import modes and the import report
**Contacts → Import** asks what the import should do: *add and update* (the default), *add new people only* (existing people untouched), *add and replace existing details* (the file becomes the truth for name, details and tags), *unsubscribe these people* (from one list, or from everything), *block these people* (even strangers, so they can never be emailed or added again) and *remove these people from a list*. **Check first** runs the whole import and undoes it, so you see how many would be added, updated, skipped or rejected before anything changes. After an import you can download a CSV of every row that needed a look (row number, email, what happened). People who unsubscribed or bounced are never re-added by any import.

## List insights
In **Contacts**, the ⋯ menu of a list has **📊 List insights**: how many people can be emailed, joined versus left per day (30 to 365 days), how engaged they are (active this month, last 3 months, gone quiet, not emailed yet), where they signed up, the biggest email providers, and how recent campaigns to this list performed. Join dates are recorded from now on; for people who were already on a list, the day they were created is used.

## Branded public pages
Settings → General → **Look of public pages**: the unsubscribe, preference, delete-my-data, thank-you and "not found" pages, and the public archive, wear the client's brand (logo or name, and colour, from the Templates → Brand page) on a soft tinted background. You can turn the brand off, hide the logo, pick a font (modern, classic, friendly, typewriter), set the background colour and the corner roundness, add a small line at the bottom (an address or a thank-you), and add your own CSS (for example `.mp-card { border: 2px solid #111 }`; the page is a `.mp-card` with `.mp-btn` buttons). A live preview updates as you change things. Your CSS cannot load other files or close the style block.

## Conditional content in emails
Show a block only to the people it is for, in the subject, the email body (HTML or text) and text messages:

```
{{#if tag = vip}} Thanks for being a VIP. {{#elseif plan = pro}} Ready for the next step? {{#else}} Join us. {{/if}}
```
A condition is one or more tests joined by `and` / `or` (`and` binds tighter; no brackets). A test is a field on its own (is it filled in?), or a field and a comparison: `=`, `is`, `is not`, `!=`, `contains`, `not contains`, `starts with`, `ends with`, `>`, `>=`, `<`, `<=`, `is empty`, `is set`. `tag` means "has this tag" and `list` means "is on a list with this name". Capitals do not matter and numbers compare as numbers. Blocks can sit inside each other up to 5 deep. In the editor, **＋ Insert personalisation…** has two ready-made examples. An email whose conditions cannot be read (for example a missing `{{/if}}`) is flagged in the editor's checks, cannot be sent, and the message says what is wrong. This is a fixed set of comparisons, not a scripting language.

## More bounce sources
**Settings → Sending → Bounce & complaint webhooks** lists an address for each provider that can report bounces, complaints and unsubscribes: SendGrid, Mailgun, Brevo, ZeptoMail, Amazon SES and now **Postmark, Resend, Mailjet and MailerSend**. For anything else there is a **generic address** (`{"event":"hard_bounce","email":"person@example.com"}`; events `hard_bounce`, `soft_bounce`, `complaint`, `unsubscribe`; a list works too) and the API call `POST /api/v1/bounces` with the same body, so your own system can report what happened to an address. Hard bounces and complaints stop the address; soft bounces are counted (see Soft bounces).

## Languages for public pages
Settings → General → **Language of public pages** sets the language of everything your subscribers see that you did not write yourself: the unsubscribe, preference, download-my-data and delete-my-data pages, signup forms (field names, button and small print), the public archive and its RSS feed, "not found" pages, and the standard words in an email footer and in the "view in browser" line. Choose **English, Français, Español, Português, Deutsch, العربية** (right to left), **Hausa, Yorùbá** or **Igbo**, or **match each visitor's browser**, which falls back to English. Email footers cannot know a reader's browser, so with "match each visitor" they stay in English. Anything you wrote (subjects, email bodies, form titles, a footer wording you changed, a button label you chose) is never translated. MailPilot's own screens stay in English. Hausa, Yorùbá and Igbo were written without a native reviewer and are marked **draft**: please have a speaker read them before relying on them. To add a language, add a block to `lib/i18n.js`; a test checks that every language has every word.

## Text messages (SMS and WhatsApp)
The **Texts** page sends SMS and WhatsApp campaigns next to your email. It is built around consent, because texts are far more intrusive than email and the rules are stricter:
- **A separate yes.** Agreeing to emails is not agreeing to texts. A contact is texted only if they have a phone number **and** are marked as having agreed to that channel (the two tick boxes in their profile, or `sms_consent` / `whatsapp_consent` in the API). The date and where it came from are kept as proof and appear in their data export.
- **STOP works.** Every marketing text gets "Reply STOP to opt out" added if you did not write it. A reply of STOP switches that channel off for that number, and only the person can switch it back on by replying START. The team cannot override a STOP. A number the provider reports as invalid is not tried again.
- **Calm hours.** Marketing texts go out only between the hours you set (default 8:00 to 21:00, in the server's time) and at the speed you set; the rest wait. A single text you send yourself (a code or a reminder) is not held.
- **See the cost first.** The editor shows how many messages each person's text is billed as (160 plain characters, 70 with an emoji) and exactly who is left out and why (no number, never agreed, replied STOP).
- **Providers.** Setup supports **Twilio** (SMS and WhatsApp), **Termii** (SMS) and **Kudi SMS** (SMS; needs an approved promotional sender ID, does not reach Do-Not-Disturb numbers, and for delivery reports press *Turn on delivery reports* in Setup once MailPilot is online; Kudi SMS keeps one report address per account), and a **test mode** that only records what would be sent. Keys are stored sealed and are never shown again; operators can send texts but cannot see or change the keys. WhatsApp campaigns use a template you approved in Twilio (paste its Content SID); plain text works only inside the 24-hour window after the person wrote to you.
- **Replies and delivery reports.** In Twilio, point both "when a message comes in" and "status callback" at the address shown in Setup. That is how STOP and "delivered" reach MailPilot.
- **Phone numbers** can be imported (a `phone`, `mobile` or `whatsapp` column) but an import never marks anyone as agreed. People who are unsubscribed from email, or on the do-not-email list, are not texted.
- **From other tools:** `POST /api/v1/texts` with `{to, body, channel}` sends one text; `POST /api/v1/contacts` accepts `phone`, `sms_consent`, `whatsapp_consent` and `consent_source`.
Make sure you have permission to text your audience and follow the rules where they live (for example the TCPA in the US, NDPR in Nigeria, and registered sender IDs where a country requires one).

## Richer segments
In the segment editor (Contacts → Segments) every rule has a **NOT** box that turns it upside down, and **＋ Add group** makes a group with its own ALL / ANY, so you can say *in Nigeria AND (opened in the last 30 days OR has the tag vip)*. Groups nest up to 4 levels, 60 rules in all. Extra rules: **email domain** (and its sub-domains), **country** and **city** of the last open, **sent at least / at most N emails**, **added before / on or after a date**, **signed up through a form**, and **had a soft bounce in the last N days**. **Field** rules now offer: equals, does not equal, contains, does not contain, starts with, ends with, is one of (a, b, c), is empty, is filled in, is more than / at least / less than / at most (numbers), and is a date before / on or after (YYYY-MM-DD). The count and a few example addresses update as you type. Segments saved before this keep working unchanged.

## Using MailPilot from Claude and other AI assistants (MCP)
The folder `mcp/` holds a small **MCP server** (`mailpilot-mcp.mjs`, nothing to install) that lets an assistant such as Claude Desktop work with one client. Settings → Connect other tools → **Use with Claude and other AI assistants** shows the exact text to paste into the assistant's MCP settings; replace `YOUR_KEY` with an API key from the same page. The assistant can look up a contact, add or tag one, unsubscribe one, list recent campaigns and their results, list saved segments, **count how many people a set of rules reaches** (including groups and NOT), and send **one** transactional email. It uses the same API key as any other tool, so it sees only that client, cannot read passwords or settings, and has **no tool that sends a campaign to a list**: that stays a decision a person makes in MailPilot. Your assistant normally asks you to approve each action. The same read-only data is available to any tool through `GET /api/v1/campaigns`, `GET /api/v1/segments` and `POST /api/v1/segments/count`.

## AI writing help (optional)

In **Settings → Integrations → AI writing help** choose Claude, DeepSeek, OpenAI, Google Gemini, OpenRouter, Groq, Mistral, xAI, Together or your own https service, paste your API key and pick a model (**List models** shows what your key can use). In the email editor, **✨ Write with AI** then suggests subject lines, drafts an email or tidies yours.

- Only the words you are writing and your instructions are sent. Contacts and results never are.
- Nothing changes in your email until you choose to use a suggestion. Check the facts: AI can be wrong.
- The provider bills your account. The key is stored encrypted, is shared by all clients and only the admin can change it.

## Soft bounces
A **soft bounce** is a temporary refusal: a full inbox, a busy server, greylisting. MailPilot now counts them instead of ignoring them. One means nothing and the person stays subscribed; **three soft bounces within 30 days, with no open or click in between**, are treated as a bounce: the address is marked bounced, put on the do-not-email list (reason *soft bounce*) and its automations stop. Change the number (or choose *never stop, only count*) and the period under **Deliverability → Safety settings → Soft bounces**, where you also see who is having trouble and how many more it takes. Soft bounces come from the receiving server's "try again later" answers when sending, from bounce messages in your inbox, and from provider reports (Brevo `soft_bounce`, Amazon SES transient bounces, SendGrid `blocked`). The same email reported twice counts once.

## Deliverability tools (Deliverability page)
1. **Domain check** — looks up SPF, DKIM, DMARC and MX for your sending domain and tells you exactly what to fix.
2. **Verify contacts** — flags typos (gmial.com), throwaway addresses, shared inboxes (info@) and domains that can't receive mail; one click suppresses them.
3. **Warm-up mode** (per account, in Settings) — starts at ~20 emails/day and grows ~35% daily; campaigns continue automatically across days.
4. **Auto-pause** — a campaign pauses itself if >2% bounce (after 50 emails) or spam complaints exceed 0.1%.
5. **Bounce & complaint reader** — scans your inbox (IMAP) every 10 minutes for bounce/complaint reports and suppresses those contacts.
6. **Suppression list** — a suppression list for each client (unsubscribes, bounces, complaints, invalid). Imports and sends always honour it.

## Power features
- **Send through Amazon SES, SendGrid or Mailgun** (Settings → Add account). Best for big lists: faster, and the provider manages IP reputation. Bounces/complaints flow back via the webhook URLs shown in Settings (needs a public web address).
- **Spam risk score** in the editor and review step (rule-based estimate, ~25 checks: caps, spam phrases, link shorteners, mismatched links, image-only emails, missing address, free-mail sender…).
- **Blocklist checks** for your domains, mail servers and every link in a campaign (Spamhaus, SpamCop, SURBL, URIBL, PSBL, UCEPROTECT, DroneBL).
- **Segments** (Contacts page): rules like “opened none of my last 3 campaigns”, “clicked a link containing /pricing”, “field plan = pro”, “added in last 30 days”. Use them (or exclude them) when choosing a campaign audience.

## Smart sending, forms and background mode
- **Auto A/B winner:** add a Subject B, then in *Review & send* tick “Auto-pick the winning subject”. A small test group gets A and B; after the wait you chose, the better opener goes to everyone else (needs reachable open tracking, otherwise A wins).
- **Send at each person's best time:** each email goes out at the hour that person usually opens (within 24h). People without history are sent immediately, or at your list's busiest hour once there is enough data.
- **Signup forms (Forms page):** hosted form page, iframe and plain-HTML embeds, honeypot + rate limiting, optional **double opt-in** confirmation email. Unsubscribed people can only return through double opt-in; bounced/complaint addresses never can.
- **Background mode (Windows):** `install-background.bat` runs MailPilot hidden at every sign-in; `stop-mailpilot.bat` stops it; `remove-background.bat` removes the auto-start. Logs go to `data\server.log`. A second copy refuses to start, so nothing is ever sent twice.

## Security and hosting
- **Two-step sign-in:** Settings → Security & access → **Two-step sign-in**. Scan the picture with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password), type the 6-digit code, and save the **8 recovery codes** shown once. After that the admin password also needs a code from the app; a code works once, and five wrong tries end that sign-in. Turning it off, or making new recovery codes, asks for a current code. Google sign-in is not affected (Google has its own check) and the shared operator password stays password-only, so give it only to people you trust with limited access. **Lost your phone and the recovery codes?** Stop MailPilot, start it once with the setting `MAILPILOT_DISABLE_2FA=1`, sign in with the password, turn two-step off in Settings, then remove that setting.
- **Admin lock:** with no password set, the admin screens open **only on the computer running MailPilot** (`http://localhost:3417`). Any other address (a Cloudflare tunnel, a server, your network) gets a "locked" page. Tracking links, unsubscribe pages, signup forms and provider webhooks always stay public.
- **Password login:** set one in **Settings → Security** (10+ characters), or on a server set the `MAILPILOT_ADMIN_PASSWORD` environment variable. Once set, every address needs to sign in. Sessions last 30 days; repeated wrong passwords are blocked for 15 minutes.
- **Hosting it (Render, Railway, Fly.io, a VPS…):** GitHub only stores the code, the host runs it.
  1. Set `HOST=0.0.0.0` (the host usually provides `PORT`) and `MAILPILOT_ADMIN_PASSWORD=<long password>`.
  2. Give it a **persistent disk** and point `MAILPILOT_DATA` at it (this holds all contacts, campaigns and settings).
  3. Keep it always-on (free tiers that sleep will miss scheduled sends and tracking hits).
  4. Put the site's https address in **Settings → Public web address**.
  5. Run `npm install` as the build step and `node server.js` as the start command. Back up the data folder regularly.

- **Auto-detect server settings:** in *Settings → Add account*, type your email address and press **Find** (or just tab out of the From email box). MailPilot checks its known-provider list, the Mozilla Thunderbird settings database, your domain's own autoconfig, your MX/SRV records, and finally probes common server names — then fills in SMTP plus IMAP **or POP3** (you can swap between them). POP3 accounts can read the Inbox; catching bounces automatically needs IMAP.

- **Per-campaign tools:** on each campaign's page (and most of them from the **⋯** menu on the Campaigns list) you can **Analyze** (open/click rates, funnel, opens over time, best hour, results by email provider, top links, most engaged people, delivery problems, plain-language insights), **Edit** (drafts and scheduled; sent campaigns can be renamed or copied), **Duplicate**, **Save as template**, **Export recipients (CSV)**, **Delete**, and create a **Follow-up** draft for people who didn't open, didn't click, or opened but didn't click.

- **Wrong login alerts:** saving an account immediately tests the username/password and tells you plainly if it is wrong. If a login breaks later (changed password, revoked app password), MailPilot stops sending from that account, keeps the emails queued, pauses affected campaigns, shows a red banner on every page with a **Fix now** button, can pop up a desktop notification, and (if you turned on notifications under **Settings → General → Notifications**) emails you from one of your other working accounts. Campaigns resume by themselves once the login is fixed. Accounts are re-checked every 30 minutes.

- **Sign in with Google:** *Settings → Security → Sign in with Google* (free; needs a Google Cloud OAuth Client ID + secret, steps are shown in the app). Only Google accounts or domains you list can get in; the first sign-in by a listed person creates their access (sign-up). Works alongside the password. Uses OpenID Connect with PKCE, verifies Google's signed token (signature, audience, expiry, nonce, verified email), and you can remove a person's access any time. Server settings can also be given as env vars: `MAILPILOT_GOOGLE_CLIENT_ID`, `MAILPILOT_GOOGLE_CLIENT_SECRET`, `MAILPILOT_GOOGLE_ALLOWED`.

## Things to know
- **Keep MailPilot running** while a campaign sends or something is scheduled.
- **Tracking/unsubscribe links** use *Settings → public web address*. `localhost` only works on your own machine; to make them work for recipients, expose the app with a free tunnel (Cloudflare Tunnel, ngrok) and paste that https address.
- **Deliverability:** free Gmail/Outlook accounts have daily caps (~300–500). For large lists use an SMTP service (Brevo, Amazon SES, Mailgun…) with your own domain's SPF/DKIM/DMARC set up.
- **Compliance:** only email people who opted in. Add your postal address in Settings; every email gets an unsubscribe link and List-Unsubscribe header automatically.
- Provider webhooks are protected by a secret in the URL (SNS message signatures are not verified) — keep those URLs private.
- Data lives in `data/` (SQLite). Sending-account passwords and keys are stored encrypted, but the key is in the same folder, so protect it (see the security section above).
