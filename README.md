# ROBBY SON — Growth Studio

A responsive storefront for legitimate social media promotion and audience-building requests across TikTok, Instagram and Facebook.

## Features
- Mobile-first storefront and service catalogue.
- Customer campaign request form with server-side validation and rate limiting.
- Private Pochi la Biashara configuration through environment variables.
- Manual M-Pesa payment review (no false automatic payment confirmation).
- Password-protected admin order dashboard.
- SQLite order storage; Render Blueprint mounts a persistent disk at `/var/data`.

## Run locally
Requires Node.js 20+.

```bash
npm install
cp .env.example .env
npm start
```

Set `ADMIN_PASSWORD` and a long random `ADMIN_SESSION_SECRET` in your environment before using the admin portal. Set `POCHI_PAYMENT_NUMBER` only in your hosting provider's private environment settings. Never commit real payment details, passwords, or API keys.

Open the storefront at `/` and the admin portal at `/admin.html`.

## Render deployment
Deploy this repository using the included Blueprint (`render.yaml`). Add private environment values in the Render dashboard. The disk preserves orders across restarts. If the selected Render plan does not support persistent disks, use a disk-capable plan or connect a managed database before accepting real customer orders.

## Important
The displayed estimate is a starter rate of KSh 50 per 100 units and must be reviewed and updated before launch. Services must use legitimate promotion methods and comply with each platform's terms. Do not request customer social-media passwords. Payment codes are submitted by customers and must be manually verified in M-Pesa before an order is marked paid.