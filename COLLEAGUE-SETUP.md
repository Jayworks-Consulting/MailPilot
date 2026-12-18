# Setting up MailPilot for a colleague

This guide is for the person who will run MailPilot day to day. You do not need to be technical. Whoever set it up for you (the **admin**) does the first part once; after that you only need the second half.

---

## Part 1: For the admin (once)

Pick **one** of the three ways to run it. Each person or team that runs MailPilot gets **its own copy**, with its own clients, data, sending accounts and sender reputation. Copies never see each other.

### A. On a Windows computer
1. Install **Node.js** (the LTS version) from nodejs.org.
2. Copy the MailPilot folder to the computer (do **not** copy the `data` folder, it holds your own clients).
3. Open the folder in a terminal and run `npm install --omit=dev` once.
4. Double-click **start.bat**. MailPilot opens in the browser at `http://localhost:3417`.

### B. On a Mac
1. Install **Node.js** (the LTS version) from nodejs.org.
2. Copy the MailPilot folder to the Mac (again, without the `data` folder).
3. First time only: open **Terminal**, type `chmod +x ` (with a space after it), drag **start.command** into the window and press Enter.
4. Double-click **start.command**. If macOS says it cannot verify the file, right-click it, choose **Open**, then **Open** again. MailPilot opens in the browser.
5. Leave the window open while you work. Close it, or press Control+C, to stop.

*On a computer, MailPilot only sends scheduled emails while it is running and the computer is awake. For a colleague who is far away, or when clients must open report and approval links at any time, use option C.*

### C. Online (works from anywhere, always on)
Follow **HOSTING.md** (Render is the simplest). In short: put the code in a private GitHub repository, create a Render account, choose **New → Blueprint**, and set `MAILPILOT_ADMIN_PASSWORD` to a long password. Then add your own domain, and send through SendGrid, Mailgun or Amazon SES.

### Then, for all three
1. Open **Settings → Security** and set an **admin password** (online installs get this from `MAILPILOT_ADMIN_PASSWORD`).
2. Give the colleague limited access under **Settings → Operators (limited access)**:
   - **Operator password:** a second password only for them (10+ characters, different from yours). Send it to them privately, not in a group chat.
   - **or Google sign-in:** list their Google email under *Google operators*.
3. Tell them their address (`http://localhost:3417` on their own computer, or your online address) and give them this guide.

**What an operator can and cannot do**

| Can | Cannot |
|---|---|
| Contacts and lists, import and export | See sending-account passwords or add, edit or remove sending accounts |
| Templates and the email builder | Change passwords, Google sign-in or who has access |
| Create, schedule and send campaigns | Download or restore backups, or read the encryption key |
| Reports, the inbox, the deliverability page | Change hosting, API keys, webhooks or location data |
| Pick a sending account for a campaign | Add, rename, archive or delete clients |

By default operators can open every client. To limit them, go to **Settings → Security & access → Operators → Which clients can each operator open?** and tick only the clients they should work on (per Google email, per `@domain`, or for the shared password). They then see only those clients, and anything else is refused. Signup rules, the robot check and the data settings stay with the admin; operators can read them but not change them. In emails you can link to a person's choices page with `{{preferences_url}}`.

---

## Part 2: For the person running MailPilot

### Your first 30 minutes
1. **Sign in** with the password you were given. The first client starts with a placeholder name; open **Clients**, use **⋯ → Rename…** (or the *Client name* box on its profile) and give it the real client's name. Any client can be renamed at any time.
2. Open **Clients** and press **🧪 Practice client** (the admin may need to do this once). It creates a made-up bakery with 12 pretend customers and a draft newsletter. Its only sending account is the **Test outbox**, so **nothing you do there reaches a real person**.
3. Open the practice client's **Campaigns**, open *Practice: weekly newsletter*, change the words, press **Send**. Then open the **Inbox → Test outbox (practice)** to see exactly what would have gone out.
4. Look at the campaign's **Reports** after sending to see how opens and clicks are shown.

### Before your first real campaign
Work through this list for every client. Do not skip the first three, because they decide whether emails reach the inbox.

1. **Sending account.** The admin adds it (SendGrid, Mailgun or Amazon SES online; the client's own mailbox on a computer).
2. **Sending domain is verified.** Open **Deliverability**; it shows if SPF, DKIM and DMARC are set up for the sender address. If not, ask the admin or the client's IT person to add the records it lists.
3. **Permission.** Only email people who agreed to hear from this business. Import only lists the client can show consent for. Never buy lists.
4. **Unsubscribe and address.** Every email must have a working unsubscribe link and the business's real postal address. MailPilot adds the unsubscribe link; check the footer (**Settings → Footer details**).
5. **Start small.** Send a test to yourself and two colleagues, check it on a phone, then send to a small group before the full list. New domains should build up volume over a few weeks (the account's *Warm-up* setting does this).
6. **Watch the numbers.** After each send, check bounces and unsubscribes. A bounce rate above about 2% means the list needs cleaning (**Deliverability → Verify contacts**).

### Everyday rules
- **Write the client's name on everything.** The coloured client name at the top left shows who you are working for. Check it before you press Send.
- **Send a test first**, every time. It costs nothing.
- **Do not reuse one client's list for another.**
- **Small windows and phones:** the menu becomes a **☰ Menu** button at the top left. Press it to see every page (Clients, Contacts, Settings...), press it again to close. The **Working for** box under it is always visible: open it to switch client, or to **✏️ Rename** the client you are working in.
- **Subject coach:** on the *Write* step, open **Tips and ideas** under the subject line. It scores the subject, shows how it looks on a phone, warns about easy mistakes (for example a name that would show blank), and offers ideas for the kind of email you are writing. On the *Review and send* step, **Before you send** tells you when many people were emailed very recently or have been ignoring your emails. It is advice only: you decide.
- **Share links and QR codes:** open a signup form and use the **Share and QR** tab. Make one link and QR code for each place (Instagram, a flyer, an event...) so you can see which place brings the most signups. Print the sign, and scan it with your own phone before you print a lot of copies. The link only works for other people once MailPilot has a real public web address.
- **Surveys:** **Surveys → New survey** gives you a ready-made CSAT ("how satisfied were you?"), NPS ("would you recommend us?"), customer feedback form or event feedback. Check the wording, add or remove questions, and choose the look (it uses the client's brand colour and logo, and the preview shows exactly what people will see). Press **Open survey**, then on the **Send it** tab copy the tag (for example `{{survey_3}}`) into a campaign, or press **Start a campaign with this survey**. Each reader gets one-click answer buttons. Results, comments and a spreadsheet download are on the **Results** tab. Send a survey only to people who agreed to hear from the business, and do not survey the same people too often.
- **Pictures:** use **🖼 Check my pictures** in the editor before sending, so images show for the recipient.
- **If something looks wrong, stop.** Use **Pause sending** on the campaign.
- **If you see a red "Sending is paused" banner,** MailPilot stopped this client's sending on purpose because too many emails bounced or were marked as spam in the last week. Nothing is lost: the emails wait. Do not try to work around it. Tell the admin, clean the list (**Deliverability → Verify contacts**), and the admin presses **Resume sending** once it is safe.

### Getting help
- Plain-language words (open rate, bounce, DKIM and so on) are explained in the **glossary in the README**.
- If you see "This is an admin-only area", that screen is managed by the admin; ask them.
- Problems with login, sending accounts, hosting or backups go to the admin.

---

## Part 3: For the admin, keeping it safe

- **Backups:** MailPilot keeps a daily backup (last 7) on the same disk. **Also download one weekly** from *Settings → Go online (hosting)* and keep it somewhere private. It contains sending-account passwords in encrypted form.
- **Encryption key:** on a computer it lives next to the data; online, set `MAILPILOT_SECRET_KEY` so you can move hosts without retyping passwords.
- **Updates:** back up first, then replace the program files (not the `data` folder) with the new version and restart. Data upgrades itself on start.
- **One copy only:** never run the same data folder in two places at once.
- **Activity log:** **Settings → Activity log** (admin only) shows who sent, deleted, imported or changed what, and when, for every client. It never stores message text or passwords. Download it as a spreadsheet if a client asks "who did this?".
- **Automatic pause:** if a client's bounces or spam complaints go over your limit (**Deliverability → Automatic safety stop**), all sending for that client stops, you are emailed, and only you can resume it. Look at the list and the content first. You can change the limits there.
- **Leaving staff:** remove the operator password or their Google email under *Operators*; they are signed out straight away.
