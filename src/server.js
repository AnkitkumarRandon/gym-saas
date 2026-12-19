'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

try { process.loadEnvFile(); } catch { /* no .env file: use the real environment */ }

const { openDb } = require('./db');
const { createApp } = require('./app');
const { createWhatsApp } = require('./whatsapp');
const { startReminderScheduler } = require('./reminders');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(dataDir, { recursive: true });

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET is not set: using a random one, so everyone is logged out when the server restarts.');
}

const db = openDb(path.join(dataDir, 'gym.db'));
const wa = createWhatsApp(process.env);
const app = createApp({
  db,
  wa,
  dataDir,
  sessionSecret,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
app.listen(port, host, () => {
  console.log(`GymDesk running on http://${host}:${port} (WhatsApp: ${wa.live ? 'live' : 'test mode'})`);
});

if (process.env.REMINDERS !== 'off') {
  startReminderScheduler(db, wa, { hour: Number(process.env.REMINDER_HOUR_IST || 9) });
}
