# Server guide: install MailPilot and prove it works

Use this for your first trial, then again as the checklist for each paid installation. [HOSTING.md](HOSTING.md) explains the reasons and the other hosting options; this page is only the steps.

## Before you start

- [ ] A domain you control, and access to its DNS settings.
- [ ] A small Linux server: Ubuntu LTS, 1 CPU, 1–2 GB of memory, 25 GB of disk is a sensible start. Note its **IP address**.
- [ ] An account with an email provider (Amazon SES, SendGrid, Mailgun, Brevo or ZeptoMail). Do this first: approval can take a day or more, and a new Amazon SES account can only send to verified addresses until you ask for production access.

For a paid installation, the server, domain and provider account should be in the **customer's** name.

## 1. Point the address at the server

At your domain's DNS, add an **A record**: name `mail` (or what you like), value the server's IP address. Below, this is `mail.yourdomain.com`.

## 2. Prepare the server

Sign in from your computer:

```bash
ssh root@SERVER_IP
```

Install updates and Docker (this is Docker's own install script):

```bash
apt update && apt upgrade -y
```

```bash
curl -fsSL https://get.docker.com | sh
```

Allow only sign-in and web traffic:

```bash
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw enable
```

If your host has its own firewall page, open ports 80 and 443 there too.

## 3. Install MailPilot

```bash
git clone https://github.com/Jayworks-Consulting/MailPilot.git
cd MailPilot
cp .env.example .env
nano .env
```

Fill in the two lines:

- `MAILPILOT_DOMAIN=mail.yourdomain.com` (no `https://`)
- `MAILPILOT_ADMIN_PASSWORD=` a long password that you have not used anywhere else. Avoid `$`, `#`, quotes and spaces, which Docker may read differently.

Keep the file private, then start:

```bash
chmod 600 .env
docker compose up -d --build
```

Check it:

```bash
docker compose ps
```

Both `mailpilot` and `caddy` should be running, and `mailpilot` should show **healthy** after about a minute.

- [ ] `https://mail.yourdomain.com` opens with a padlock and no warning.
- [ ] You can sign in.

No padlock? Run `docker compose logs caddy`. The usual causes are DNS not pointing at the server yet, or port 80 or 443 being closed.

## 4. Set up MailPilot

- [ ] **Settings → Security & access:** turn on two-step sign-in and save the recovery codes.
- [ ] **Settings:** add your business postal address and an alert email.
- [ ] **Settings → Hosting & backup:** the *Go online* checks look right.

## 5. Connect the email provider

- [ ] At the provider, verify your sending domain and add the **SPF, DKIM and DMARC** records it gives you to your DNS.
- [ ] **Settings → Add account:** choose the provider, paste its API key, set the From address, and press **Test**.
- [ ] **Deliverability → Authentication:** the records show as correct.
- [ ] **Settings → Bounce & complaint webhooks:** copy the address for your provider into the provider's webhook settings, so bounces and spam complaints reach MailPilot.

## 6. Prove it works

Make a client, and a list containing only addresses you own, ideally one Gmail and one Outlook.

- [ ] Send a campaign to that list.
- [ ] It arrives in the inbox, not spam, showing the right From name and address.
- [ ] The open and the link click appear in the campaign report.
- [ ] The **Unsubscribe** link opens on your phone over mobile data, and the person then shows as unsubscribed.
- [ ] Send one more from a second From address, if you will use more than one.
- [ ] Send to an address that does not exist at your own domain: it shows as bounced.
- [ ] If you offer texts: send one SMS to your own phone, reply STOP, and check that it is recorded.

## 7. Protect the data

- [ ] **Settings → Hosting & backup → Download a backup of all clients**, and keep it somewhere private, off the server. Repeat regularly.
- [ ] Download the **encryption key** from the same page and keep it apart from the backup.
- [ ] Restart the server (`reboot`), wait two minutes, and check that MailPilot is back with your data.

## Updating later

Download a backup first, then on the server:

```bash
cd MailPilot
git pull
docker compose up -d --build
```

Sign in and check that your clients are there.

**Never run `docker compose down -v`:** the `-v` deletes all the data.

## Handover (paid installations)

- [ ] The customer has the sign-in password, two-step recovery codes, a backup and the encryption key.
- [ ] The customer changes the admin password (edit `.env`, then `docker compose up -d`).
- [ ] Agree in writing who does updates and backups, and whether you keep server access.
- [ ] The licence is AGPL-3.0: if you change the code for a customer, their users must be able to get the changed source. Publish it, and set `MAILPILOT_SOURCE_URL` in `.env` to its address so the in-app *Source code* link points there.
