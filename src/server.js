'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

try { process.loadEnvFile(); } catch { /* no .env file: use the real environment */ }

const { openDb } = require('./db');
const { createApp } = require('./app');
const { createWhatsApp } = require('./whatsapp');
const { createMailer } = require('./mailer');
const { startReminderScheduler } = require('./reminders');
const { backupDb } = require('./backups');
const { billingConfig } = require('./billing');
const { memberPayConfig, syncAll } = require('./memberpay');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(dataDir, { recursive: true });

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32) {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET is missing or short: using a random one, so everyone is logged out when the server restarts.');
}

const db = openDb(path.join(dataDir, 'gym.db'));
const wa = createWhatsApp(process.env);
const mailer = createMailer(process.env);
const app = createApp({
  db,
  wa,
  mailer,
  dataDir,
  sessionSecret,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  appUrl: (process.env.APP_URL || '').replace(/\/$/, ''),
  billingCfg: billingConfig(process.env),
  broadcastMonthly: Math.max(0, Math.round(Number(process.env.BROADCAST_MONTHLY_MESSAGES ?? 300)) || 0),
  memberPayCfg: memberPayConfig(process.env),
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => {
  console.log(`GymDesk running on http://${host}:${port} (WhatsApp: ${wa.live ? 'live' : 'test mode'}, email: ${mailer.live ? 'SMTP' : 'log only'}, payments: ${billingConfig(process.env).enabled ? (billingConfig(process.env).production ? 'Cashfree live' : 'Cashfree sandbox') : 'off'}, member autopay: ${memberPayConfig(process.env).enabled ? 'available' : 'off'})`);
});

let timer = null;
if (process.env.REMINDERS !== 'off') {
  timer = startReminderScheduler(db, wa, {
    hour: Number(process.env.REMINDER_HOUR_IST || 9),
    billingCfg: billingConfig(process.env),
    onDaily: (day) => {
      console.log(`[backup] ${backupDb(db, dataDir, day)}`);
      // Backup for missed Cashfree webhooks: re-read every running member autopay once a day.
      syncAll(db, memberPayConfig(process.env), { today: day })
        .then((r) => console.log(`[member-autopay] ${day}: ${r.checked} checked, ${r.renewed} renewed, ${r.failed} failed`))
        .catch((e) => console.error('[member-autopay] daily check failed', e));
    },
  });
}

function shutdown(signal) {
  console.log(`${signal}: shutting down`);
  if (timer) clearInterval(timer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
