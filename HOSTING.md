# Putting MailPilot online (and moving it later)

Running MailPilot on your own computer is fine for writing emails. But **clients can only open their report and approval links, and scheduled emails only go out, while your computer is on and connected.** Putting MailPilot on an always-on server fixes that.

**Plan: start on Render, and keep the freedom to switch to Fly.io or any other host at any time.** Three habits make switching painless:

1. **Use your own domain** (e.g. `mail.yourdomain.com`), not the host's address.
2. **Send email through a web-based email service** (SendGrid, Mailgun or Amazon SES), not Gmail/Outlook over SMTP.
3. **Download a backup now and then.** A backup is all you need to move.

---

## 1. Use your own domain (do this first)

When MailPilot sends an email, the open-tracking picture, the unsubscribe link, and any report or approval link you give a client all contain **MailPilot's web address**. If that address is `something.onrender.com` and you later move host, **every link in every email you already sent would stop working** (unsubscribe links are a legal requirement).

If the address is **your own domain**, you move by pointing the domain at the new host. Nothing breaks.

- Pick a sub-address of a domain you own, such as `mail.yourdomain.com` or `app.yourdomain.com`.
- You add it at the host (Render: your service → **Settings → Custom Domains**) and create the DNS record the host tells you (usually a `CNAME`) at your domain registrar. The host sets up the secure (https) certificate automatically.
- Then enter it in MailPilot: **Settings → Public web address**.
- **Settings → Go online (hosting)** shows ✅ "Using your own domain" when this is right.

*Note:* one MailPilot has one public address, so all your clients' links use it.

## 2. How to send email from a server

Most cloud hosts **block the normal email ports** (25, 465, 587) to stop spam, so connecting Gmail or Outlook the usual way can silently fail once MailPilot is online.

**The fix:** use **SendGrid, Mailgun or Amazon SES** (Settings → Add account → choose the service). They work over the web, are not blocked, and deliver better. Each has a free or low-cost starting tier. You must "authenticate" your sending domain with them (add the DNS records they give you); MailPilot's **Deliverability** page checks this.

After you are online, open **Settings → Go online (hosting) → Test email ports from this server**. It tells you in plain words what your host allows.

---

## 3. Option A: Render (your starting point)

Everything you need to do yourself (accounts, card, passwords) is marked ✋.

1. ✋ **Get your own copy on GitHub.** Create a free account at github.com and press **Fork** on the MailPilot repository. **Never upload your data folder or any file containing passwords** (the included `.gitignore` keeps the `data` folder out).
2. ✋ Create an account at **render.com** and connect your GitHub.
3. Click **New → Blueprint** and pick your MailPilot repository. Render reads `render.yaml` and creates the service plus a **1 GB disk** for your clients' data.
4. ✋ When asked for **MAILPILOT_ADMIN_PASSWORD**, type a long password (10+ characters). This is how you sign in online.
5. Click **Apply**. After a few minutes you get an address like `https://mailpilot-xxxx.onrender.com`. Open it and sign in.
6. Add your own domain (section 1).
7. Do the 10-minute check at the bottom of this page.

To update MailPilot later: change the code, publish in GitHub Desktop, and Render redeploys it.

---

## 4. Switching to another host at any time

You can move whenever you like (cheaper, closer to your clients, a different country, a problem with the host...). **Your clients, contacts, campaigns, reports, approval history, forms and settings all move with a backup.**

1. **On the old host:** Settings → Go online → **Download a backup of all clients**. Keep the file (it contains your sending-account passwords, so keep it private).
2. **Set up MailPilot on the new host** (Option B or C below). Give it the **same domain name later**, or start with its temporary address for testing. Sign in.
3. **On the new host:** Settings → Go online → **Restore from this backup…** and choose the file. MailPilot checks it first, saves a safety copy of whatever is on the new server, then restores. If anything looks wrong, nothing is changed.
4. **Point your domain at the new host** (change the DNS `CNAME` at your registrar and add the domain at the new host). From that moment all old links work again, on the new host.
5. **Check:** open a client's report link and the Reports page; send yourself a test email; check opens and unsubscribe.
6. **Only then** switch the old host off. (If you did not use your own domain, **keep the old host running** or old links will break. This is why section 1 matters.)

**Encrypted passwords and moving:** sending-account passwords are encrypted, and the key is not in the backup. To keep them when you move, download the key (Settings → Hosting & backup → *Download the encryption key*) and set it on the new server as `MAILPILOT_SECRET_KEY` *before* you restore the backup. If you don't, the accounts simply ask you to type each password again. On a host with a persistent disk the key file is kept with your data automatically.

What stays the same on the **new** server, and is *not* copied over from the backup: the admin password (`MAILPILOT_ADMIN_PASSWORD`), Google sign-in settings and the list of people who signed in, and the public web address. Things that depend on the address and need updating if it changed:
- **Google sign-in:** add the new `https://…/auth/google/callback` in Google Cloud.
- **Bounce/complaint webhooks** (SendGrid, Mailgun, Amazon SES): paste the new webhook address from Settings → Bounce & complaint webhooks.

Tip: the same restore also recovers from a mistake or a lost disk, using your last downloaded backup.

---

## Option B: Fly.io

1. ✋ Create an account at **fly.io** and install the `flyctl` tool (their site shows one line to paste into Windows PowerShell).
2. In PowerShell, go to the MailPilot folder and run these, one at a time:
   ```
   fly auth login
   fly launch --no-deploy --copy-config
   fly volumes create mailpilot_data --size 1
   fly secrets set MAILPILOT_ADMIN_PASSWORD="choose-a-long-password"
   fly deploy
   ```
   (`fly launch` may ask you to confirm the app name; `fly.toml` is already prepared.)
3. Open the address it prints (`https://your-app.fly.dev`) and sign in.
4. **Keep exactly one machine:** `fly scale count 1`.
5. Add your domain: `fly certs add mail.yourdomain.com`, then create the DNS record it shows.

## Option C: any other server (a VPS, Railway, and so on)

MailPilot is packaged as a standard container (`Dockerfile`), so it runs almost anywhere.

- **A VPS** (Hetzner, DigitalOcean, Vultr, etc.) with Docker installed: copy the MailPilot folder to the server, copy `.env.example` to `.env` and fill in your domain and a password, point your domain at the server's IP address, then run `docker compose up -d`. The included `docker-compose.yml` and `Caddyfile` run MailPilot and get a free https certificate automatically (Caddy). *This setup is tested automatically with a `localhost` certificate (`scripts/docker-test.sh`); getting the certificate for your own domain is the part to check on your server.*
- **Railway or similar:** create a service from your GitHub repository (it uses the `Dockerfile`), attach a **volume mounted at `/data`**, and set the variables `MAILPILOT_ADMIN_PASSWORD` and `MAILPILOT_DATA=/data`. Check that plan's rules on email ports (use SendGrid/Mailgun/SES).
- Always: **one copy only**, a **persistent disk at `/data`**, and `MAILPILOT_ADMIN_PASSWORD` set.

## Option D: free tunnel from your PC (temporary)

Good for a quick demo only. Links stop working whenever your computer is off, and the quick version's address changes every time. Install **cloudflared**, start MailPilot, run `cloudflared tunnel --url http://localhost:3417`, put the `https://….trycloudflare.com` address in **Settings → Public web address**, and set an admin password in **Settings → Security**.

---

## After you are online: a 10-minute check

1. Sign in at your address. **Settings → Go online (hosting)** should be all ✅ (the backup shows ✅ a few minutes after the first start).
2. Press **Test email ports from this server** and follow the advice.
3. **Settings → Add account:** add SendGrid, Mailgun or Amazon SES and press **Test**.
4. Create a client, a small list containing **your own** email, and send yourself a campaign.
5. Open it on your phone: do **opens and clicks** show up? Open **Reports → Share ▾ → Private report link** and **Send for approval** links in a private window.

## Keeping your data safe

- **Backups:** MailPilot saves a copy of every client's data daily (the last 7 are kept), and you can download everything as one file. The daily copies sit on the same disk as your data, so **download one regularly and keep it somewhere private**. It contains your sending-account passwords.
- **Passwords inside MailPilot:** sending-account passwords are stored encrypted, but anyone who has both the data and its key can read them. Use **app passwords / API keys**, keep the admin password strong, and never share a backup.
- **One copy only:** never run two copies of MailPilot at once.
- **Client data:** you hold your clients' customer lists. Their consent rules (GDPR/NDPR, CAN-SPAM) apply, so keep a short written agreement with each client.

## Troubleshooting

- **"Admin is locked on this address":** the admin password is not set on the server (Render: Environment tab → `MAILPILOT_ADMIN_PASSWORD`; Fly: `fly secrets set …`), then redeploy.
- **Everything disappeared after a restart:** the disk is not attached. The data folder must be on the persistent disk (`/data`). Restore your last backup.
- **Emails fail with "timed out" or stay queued:** the host blocks the email port. Use SendGrid, Mailgun or Amazon SES.
- **Links in emails go to `localhost`:** set **Settings → Public web address** (it is filled in automatically on Render and Fly).
- **A restore says the file is not valid:** use the `.tar.gz` file from "Download a backup", not a single database file.
- **"Could not find “api.…”" when sending:** the computer or server could not look up the provider's address, so nothing was sent (MailPilot already tried twice). Check the internet connection first; a VPN, firewall or filtered DNS can block it. Open the address named in the message in a browser to see whether this computer can reach it, then send again. If it keeps happening on a server, restart the service so it picks up a fresh network connection, and check that the host allows outgoing web connections.
- **Health check:** `https://your-address/healthz` should show `{"ok":true}`.

## Locations on a server

The optional location database (Settings → Data & privacy → Locations) is saved in the data folder under `geo/`. The city file needs about 125 MB of disk, so on a small plan choose the country-only file (about 8 MB), or make sure the persistent disk has room. It is read from disk a few kilobytes at a time, so it does not use much memory. It is not part of backups (you can download it again in one click), and it is not touched by a restore. To use your own MaxMind GeoLite2 file instead, upload it to the server and set `MAILPILOT_GEO_DB` to its path.
