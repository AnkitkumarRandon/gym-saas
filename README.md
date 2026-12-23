# GymDesk: gym management for Indian gyms

A mobile-first web app for gym owners:

- **Sign-up, login, password reset by email**, "log out on all devices", and one account per gym with editable plans.
- **Members** with photo (Take photo with the laptop webcam or phone camera, cropped square, or Upload photo), name, WhatsApp number (+91), joining date, plan and fee. Search, filters, CSV download.
- **Photos stay on your server's disk** (`DATA_DIR/photos/`), resized to 800 px WebP (about 30 to 80 KB). The original is never stored.
- **Pause and resume**: paused days are added back to the end date. **Renew** with one tap; payments are recorded.
- **Check-in** list for the front desk; expired and paused members are blocked.
- **WhatsApp**: broadcast to members, a renewal reminder to the member and owner before a plan ends (3 days by default), and a "Send renewal reminder" button.
- **Home screen**: set-up checklist, active / ending / expired / paused counts, today's check-ins and this month's collections.
- **Landing page, Terms and Privacy pages** (starting text, see below), installable to the phone home screen.
- **Admin panel** (`/admin`, log in at `/admin/login`) for platform admins, who have no gym of their own: every gym with its owner, contact details, address, billing and members, and a form to record a UPI or cash payment. Make or reset an admin on the server with `cd /var/www/gym-saas && npm run admin -- you@example.com` and open the one-time link it prints.
- **Safety**: every gym sees only its own data, CSRF tokens, strict Content-Security-Policy, rate limits on login, sign-up, reset and broadcast, hashed passwords and reset tokens, daily database backups (14 kept), request logs, health check at `/healthz`, database upgrades that run by themselves.

## Screens

Works on phones (4 bottom tabs) and on laptops and desktops (left sidebar). Each screen has one main action: Home shows who needs attention with a Renew button beside each name, a member's page leads with Renew, Check in or Resume, and adding a member is photo, name, WhatsApp number and a tap on the plan. One theme everywhere: deep teal with one amber accent; status colours are teal (active), amber (ending), coral (expired) and slate (paused). All colours are CSS variables in `public/style.css` `:root`.

Screenshots: `docs/screenshots/` (`p-` phone, `d-` laptop at 1366px). Fonts: Mukta and Teko (SIL Open Font License, `public/fonts`).

## Images

The home page and the log in / sign up pages have 5 photo spots. Put your photos in `public/photos/` with these names (`.jpg`, `.jpeg`, `.png` or `.webp`); until a file is there, visitors see drawn artwork in that spot (a phone showing the app, and one picture per feature). Open the home page with `?slots=1` (for example `https://gym.instautopilot.in/?slots=1`) to see a labelled box where each photo goes. Details in `public/photos/README.md`.

| File | Size | Where |
|---|---|---|
| `public/photos/hero.jpg` | 1200 × 800 | Home page, top |
| `public/photos/feature-members.jpg` | 800 × 600 | Home page, first feature |
| `public/photos/feature-reminders.jpg` | 800 × 600 | Home page, second feature |
| `public/photos/feature-desk.jpg` | 800 × 600 | Home page, third feature |
| `public/photos/login.jpg` | 900 × 1200 | Log in and sign up, right side on laptops |

Easiest way: on GitHub open `public/photos`, choose Add file > Upload files, then run the install command on the server.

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

## Before public launch (needs you)

1. **Domain and HTTPS**: point a domain (for example a subdomain of your site) at the VPS, then run on the server `curl -fsSL https://raw.githubusercontent.com/AnkitkumarRandon/gym-saas/main/deploy/domain.sh | bash -s your.domain.in`. It adds one nginx site, gets a Let's Encrypt certificate (it asks you to agree to Let's Encrypt's terms), and switches the app to https. `deploy/nginx-site.conf.example` shows the same setup by hand. Until then the app runs on plain http at the server IP, which is fine for demos but not for real gyms.
2. **Email for password resets**: create a mailbox (for example in Hostinger) and fill the `SMTP_*` lines in `/var/www/gym-saas/.env`. Until then reset links only appear in `pm2 logs gym-saas`.
3. **WhatsApp Business**: a WhatsApp Business Cloud API number, token and approved templates, then `WHATSAPP_PROVIDER=cloud`.
4. **Legal text**: read `/terms` and `/privacy` (in `src/legal.js`), fill `BUSINESS_NAME`, `BUSINESS_ADDRESS`, `CONTACT_EMAIL`, the city and hosting location, ideally with a lawyer's review.
5. **Your admin access**: on the server run `cd /var/www/gym-saas && npm run admin -- you@example.com`, open the link it prints within an hour, set a password, then log in at `/admin/login`.
   If the server's own Node is older than 22.13 (install.sh then uses a private Node), run the scripts with it: `/opt/gym-saas-node/bin/node scripts/admin-link.js you@example.com`.
   To delete every gym and start clean: `npm run wipe-gyms` shows what would go, `npm run wipe-gyms -- --yes` backs up the database to `DATA_DIR/backups` and deletes all gyms (admins are kept).
6. **Payments**: Cashfree subscriptions are built in (see below) and switch on when the Cashfree keys are in `.env`.

After editing `.env`, run the install command again to restart the app.

## Cashfree subscriptions (gym owners pay you)

Each new gym gets a free trial (`TRIAL_DAYS`, 14 by default). On the **Subscription** page (More > Subscription) the owner taps *Start subscription*, approves UPI Autopay, a card or a bank mandate on Cashfree's page, and is charged `BILLING_PRICE` (₹699) every month from the day the trial ends. Access continues while the trial runs or the gym is paid up, plus `GRACE_DAYS` (3) after a missed payment. After that the owner sees only the Subscription page, though they can still download their member list. Owners can cancel there too. `/admin` shows paying gyms and monthly revenue.

Set up once in the Cashfree dashboard (merchant.cashfree.com):

1. Activate **Subscriptions** (Payment Gateway > Subscriptions) on your account and finish KYC for production.
2. Developers > API Keys: copy the **App ID** and **Secret Key** (test keys for sandbox first). Put them in `/var/www/gym-saas/.env` as `CASHFREE_APP_ID`, `CASHFREE_SECRET`, with `CASHFREE_ENV=sandbox`, then rerun the install command.
3. Developers > Webhooks: add `https://gym.instautopilot.in/webhooks/cashfree` for **Subscription** events (status changed, auth status, payment success, payment failed, payment cancelled), API version **2025-01-01**.
4. Add `gym.instautopilot.in` to your whitelisted domains (Developers > Whitelisting) so checkout can open from it.
5. Test with a sandbox subscription, then switch to production keys and `CASHFREE_ENV=production`.

You don't need to create a plan in the dashboard: the app sends a ₹699 monthly plan with each subscription. If you'd rather manage the plan in Cashfree, create a periodic monthly plan there and put its id in `CASHFREE_PLAN_ID`.

## Member fee autopay (members pay their gym)

Members approve UPI Autopay (or a card / bank e-mandate) once, and their gym fee is taken each time their plan ends.
The membership renews by itself and the payment shows as "Autopay".

**Whose money:** each gym links its **own** Cashfree account, so members' money goes from Cashfree straight to that
gym's bank. GymDesk never receives or holds it. (Collecting it into one GymDesk account and paying gyms out,
for example with Cashfree Easy Split, would make GymDesk hold other people's money, which brings payment-aggregator
rules from RBI. That route is deliberately not used.)

**Server (once):**
1. Add a long random key to `/var/www/gym-saas/.env`: `MEMBER_PAY_KEY=` followed by the output of `openssl rand -hex 32`.
   It encrypts the Cashfree secret each gym saves. Keep it; if it changes, gyms have to paste their secret again.
2. Rerun `deploy/install.sh`. The log line then says `member autopay: available`.
Without `MEMBER_PAY_KEY` nothing about member autopay shows.

**Each gym (in its own Cashfree account):**
1. Sign up at Cashfree Payments and finish KYC (business, PAN, bank account).
2. Ask Cashfree to switch on **Subscriptions / UPI Autopay** for the account (not self-serve; Cashfree approves it).
3. Developers > API Keys: copy the App ID and Secret key (test keys first).
4. Developers > Webhooks: add the address shown in GymDesk Settings > Member autopay
   (`https://<your domain>/webhooks/cashfree/members/<gym id>`) for Subscription events. Without it payments still show up,
   from a daily check with Cashfree.
5. In GymDesk: Settings > Member autopay: paste the keys, pick Test or Live, tick "Let members pay by autopay", Save.
   GymDesk checks the keys with Cashfree before saving.

**Using it:** open a member > Set up autopay > pick the plan > Make autopay link > Send link on WhatsApp.
The member opens the link and approves in their UPI app (₹1 check, refunded). The first charge is the day after their
current plan ends. A failed charge shows on Home under "Autopay failed". Stop autopay on the member's page
(deleting a member stops it too). Pausing is blocked while autopay runs.

## Credits

Feature ideas (no code copied) came from looking at open-source gym apps: the expiring/expired member lists, morning owner summary and attendance gate that blocks expired members in [spine-fitness-gym-management-system](https://github.com/imlakshay08/spine-fitness-gym-management-system) (MIT), and custom membership packages plus attendance in [laragym](https://github.com/johndavedecano/laragym).
