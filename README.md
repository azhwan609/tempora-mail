# TEMPORA

TEMPORA is a private temporary and reusable email inbox platform. It creates independent mailboxes, stores real inbound messages in PostgreSQL, and streams new messages to the browser.

## Product

- Temporary mailboxes with 10-minute, 1-hour, 24-hour, or 7-day expiry.
- Persistent mailboxes with no automatic expiry.
- Random mailbox addresses on a domain you control.
- Private mailbox access token; only its SHA-256 hash is stored in PostgreSQL.
- Inbox refresh and live Server-Sent Events.
- Automatic cleanup of expired mailboxes.
- Mailgun inbound webhook signature verification, including timestamp freshness checks.
- Minimal, responsive dark glass UI.

## Stack

- React 19 + Vite
- Fastify 5 API
- PostgreSQL
- Mailgun inbound routes
- Server-Sent Events

## Local development

1. Use Node.js 20+ and PostgreSQL.
2. Create a database named `tempora`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL`.
4. Set `MAIL_DOMAIN` to a domain you own and configure Mailgun inbound delivery.
5. Install and start:

```bash
npm install
npm run dev
```

Vite runs on port 5173 and the API runs on port 3001.

## Configure real inbound email

TEMPORA does not fabricate demo messages. Receiving email requires a real domain and inbound email provider:

1. Verify a domain you own in Mailgun.
2. Configure the provider's inbound MX records for that domain.
3. Create a Mailgun route matching recipient addresses at your `MAIL_DOMAIN`.
4. Forward parsed messages to `https://YOUR_PUBLIC_HOST/webhooks/mailgun`.
5. Add the Mailgun webhook signing key as `MAILGUN_SIGNING_KEY`.

Set these server environment variables:

- `DATABASE_URL`
- `MAIL_DOMAIN`
- `MAILGUN_SIGNING_KEY`
- `APP_ORIGIN` (the deployed frontend origin)

Until PostgreSQL, the domain, and the signing key are configured, the health endpoint reports `not_ready` and mailbox creation remains disabled.

## Render deployment

Create a **Web Service** from this repository:

- Runtime: Node
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Add a Render PostgreSQL database and set `DATABASE_URL` to its internal connection string.
- Add the inbound email environment variables after configuring your domain and Mailgun route.

The production server serves the Vite build and the API from the same web service.

## API

- `GET /api/health` — dependency readiness.
- `POST /api/mailboxes` — create a temporary or persistent mailbox.
- `GET /api/mailboxes/:id/messages` — list messages (requires `x-mailbox-token`).
- `GET /events/:id?token=...` — live mailbox events for EventSource clients.
- `DELETE /api/mailboxes/:id` — delete mailbox and messages.
- `POST /webhooks/mailgun` — verified inbound message webhook.

## Security

Mailbox access tokens are returned only once during mailbox creation and stored as SHA-256 hashes. The inbox API requires the token. Mailgun webhook signatures are checked with a constant-time comparison and a 15-minute timestamp window. Message HTML is stored but the UI renders plain text only. Keep the mailbox token private.

Use TEMPORA for legitimate privacy and testing workflows, and respect the account and anti-abuse rules of services where you use an address.
