'use strict';
// Run the renewal reminders once, by hand or from cron:  npm run reminders
// (The server already runs them every day; this is for testing or a cron-only setup with REMINDERS=off.)

const path = require('node:path');

try { process.loadEnvFile(); } catch { /* no .env */ }

const { openDb } = require('../src/db');
const { createWhatsApp } = require('../src/whatsapp');
const { runReminders } = require('../src/reminders');
const { billingConfig } = require('../src/billing');

const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const db = openDb(path.join(dataDir, 'gym.db'));

const cfg = billingConfig(process.env);
runReminders(db, createWhatsApp(process.env), undefined, cfg.enabled ? cfg : null).then((s) => {
  console.log(`Sent ${s.members} member reminders and ${s.owners} owner summaries.`);
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
