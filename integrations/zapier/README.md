# MailPilot for Zapier

A ready-made Zapier app for your own MailPilot. It gives you:

**Instant triggers** (MailPilot tells Zapier the moment it happens): New Subscriber, Subscriber Unsubscribed, Tag Added, Subscriber Joined a List, Email Bounced, Spam Complaint, Link Clicked, Email Opened, Campaign Sent.

**Actions:** Add or Update Contact, Add or Remove Tags, Add or Remove from Lists, Unsubscribe Contact, Send a One-off Email, Send a Text Message, Report a Bounce or Complaint.

**Search:** Find Contact (an empty result when nobody matches, so a Zap can branch on it).

## Put it in your Zapier account (about 5 minutes)

You need Node.js and a free Zapier account. Nothing here is published for other people: it is a private app only you can use.

```
cd integrations/zapier
npm install
npx zapier login
npx zapier register "MailPilot"
npx zapier push
```

Then, in Zapier, choose **MailPilot** as an app in a Zap. When it asks you to connect:

1. **MailPilot address**: the public web address of your MailPilot, for example `https://mail.yourcompany.com`. It must be reachable from the internet, because Zapier calls it. An address like `localhost` will not work.
2. **API key**: in MailPilot open Settings, then Connect other tools, and create a key. A key belongs to one client, so make one key per client you want to connect.

To share the app with a teammate, run `npx zapier invite teammate@example.com`.

## How the triggers work

When a Zap turns on, Zapier asks MailPilot (`POST /api/v1/hooks`) to call a Zapier address whenever the event happens. When the Zap turns off, the subscription is removed (`DELETE /api/v1/hooks/ID`). Subscriptions made this way show in MailPilot's webhook list with the name starting "API:", and are never touched by the hooks you made by hand. Deliveries are retried if Zapier is briefly down.

## Make, n8n and anything else

The same API works without this app. In **Make** or **n8n** use an HTTP module with `Authorization: Bearer YOUR_KEY` against `/api/v1/...`, and a custom webhook with `POST /api/v1/hooks` for instant triggers. `GET /api/v1/samples/EVENT` returns an example of what each event looks like, which helps these tools map the fields.

## Check it

`npm test` checks the app's structure without needing a Zapier account.
