# GymDesk: gym management for Indian gyms

A simple, mobile-first web app for gym owners:

- **Owner sign-up and login**, one account per gym, with default plans (Monthly ₹800, Quarterly, Half-yearly, Yearly) you can edit.
- **Members** with photo (taken from the phone camera), name, WhatsApp number (+91), joining date, plan and fee.
- **Photos stay on your server's disk** (`DATA_DIR/photos/`). Each upload is resized to 800 px and saved as WebP (about 30 to 80 KB); the original is never stored.
- **Pause and resume** a membership. The paused days are added back to the end date.
- **Renew** with one tap; payments are recorded and "Collected this month" shows on the home screen.
- **Check-in** list for the front desk; expired and paused members can't check in.
- **WhatsApp broadcast** to current members, everyone, or only expired members.
- **Automatic renewal reminders**: every day at 9 AM India time, members whose plan ends within 3 days (set per gym) get a WhatsApp reminder, and the owner gets one summary. Each member is reminded once per plan period.
- **Messages page** with every WhatsApp message and its status.

Stack: Node.js 22, Express, SQLite (Node's built-in `node:sqlite`, one file), `sharp` for photos. No build step.

## Run it locally

```bash
npm install
cp .env.example .env        # then set SESSION_SECRET
npm start                   # http://127.0.0.1:3000
npm test
```

## WhatsApp

By default `WHATSAPP_PROVIDER=dryrun`: nothing is sent. Messages are printed in the server log and listed on the Messages page as "test mode", so you can demo everything safely.

To send for real you need a **WhatsApp Business Cloud API** number (Meta Business account, a phone number added in WhatsApp Manager, and a permanent access token). Then set:

```
WHATSAPP_PROVIDER=cloud
WHATSAPP_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
```

WhatsApp only delivers free text to people who messaged your number in the last 24 hours. Reminders and broadcasts therefore need **approved message templates**. Create these in WhatsApp Manager (category Utility for reminders) and put their names in `.env`:

| Setting | Template body variables, in order |
| --- | --- |
| `WHATSAPP_TEMPLATE_MEMBER_REMINDER` | {{1}} member name, {{2}} gym name, {{3}} end date, {{4}} days left |
| `WHATSAPP_TEMPLATE_OWNER_REMINDER` | {{1}} owner name, {{2}} how many, {{3}} list of members |
| `WHATSAPP_TEMPLATE_BROADCAST` | {{1}} gym name, {{2}} message |

Example member reminder template: `Hi {{1}}, your {{2}} membership ends on {{3}} ({{4}} days left). Please renew at the front desk to keep training.`

The sending code is one small adapter (`src/whatsapp.js`), so another provider (Interakt, AiSensy, Gupshup, Twilio) can be added there without touching the rest of the app.

## Deploying on a VPS (Ubuntu 24.04)

On the server (Hostinger: VPS > Browser terminal), as root:

```bash
curl -fsSL https://raw.githubusercontent.com/AnkitkumarRandon/gym-saas/main/deploy/install.sh | bash
```

`deploy/install.sh` uses the server's Node if it is 22.13 or newer; otherwise it downloads a private Node 22 (checksum-verified) to `/opt/gym-saas-node` for this app only, so the server's Node and other apps are untouched. It clones the app to `/var/www/gym-saas`, keeps the database and photos in `/var/lib/gym-saas`, creates `.env` once with a random `SESSION_SECRET`, picks a free port from 3100, starts it in pm2 as `gym-saas` (other pm2 apps are left alone), and prints the address. Run it again to update. nginx is not touched.

Auto-deploy: `.github/workflows/deploy.yml` runs the tests and then the same script over SSH on every push to main, once the repository has the secrets `VPS_HOST`, `VPS_SSH_KEY` and `VPS_KNOWN_HOSTS`. Without them the deploy step is skipped.

For a real launch, point a domain at the server, add an nginx site that proxies to the app's port with `client_max_body_size 15m;`, get a Let's Encrypt certificate, and set `COOKIE_SECURE=true` and `TRUST_PROXY=true` in `.env`. Back up `/var/lib/gym-saas` (database and photos) regularly.

## Not built yet

- Online payments / auto-pay (Cashfree) and payment links in the reminder.
- Staff logins, multiple branches, a super-admin panel across gyms.
- Face or fingerprint attendance.

## Credits

Feature ideas (no code copied) came from looking at open-source gym apps: the expiring/expired member lists, morning owner summary and attendance gate that blocks expired members in [spine-fitness-gym-management-system](https://github.com/imlakshay08/spine-fitness-gym-management-system) (MIT), and custom membership packages plus attendance in [laragym](https://github.com/johndavedecano/laragym).
