# EFOOT KING — Social Growth Studio

A responsive storefront for legitimate social media promotion and audience-building requests across TikTok, Instagram and Facebook.

## Features
- Mobile-first storefront and service catalogue.
- Customer campaign request form with server-side validation and rate limiting.
- Private Pochi la Biashara configuration through environment variables.
- Manual M-Pesa payment review (no false automatic payment confirmation).
- Password-protected admin order dashboard.
- PostgreSQL order storage with schema initialization at startup.
- Automatic JavaScript syntax checks before the server starts.

## Run locally
Requires Node.js 22+.

```bash
npm install
cp .env.example .env
npm start
```

Set `DATABASE_URL`, `ADMIN_PASSWORD`, and a long random `ADMIN_SESSION_SECRET` in your environment before starting the app. Set `POCHI_PAYMENT_NUMBER` only in your hosting provider's private environment settings. Never commit real payment details, passwords, database URLs, or API keys.

Open the storefront at `/` and the admin portal at `/admin.html`.

## Render deployment
Deploy this repository using the included Blueprint (`render.yaml`). Add the private `DATABASE_URL`, payment number, and admin password in the Render dashboard when prompted. The app requires a managed PostgreSQL database; the Blueprint deliberately asks for `DATABASE_URL` rather than embedding a secret. The currently connected Render service has a PostgreSQL connection configured.

## Important
New customer preorders currently collect a KSh 50 starter fee; confirm the payment instructions and fee are correct before accepting orders. Services must use legitimate promotion methods and comply with each platform's terms. Do not request customer social-media passwords. Payment codes are submitted by customers and must be manually verified in M-Pesa before an order is marked paid.