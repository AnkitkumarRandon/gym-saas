'use strict';
// Make a platform admin (or reset an admin's password):  npm run admin -- you@example.com
// Prints a one-time link, valid for 1 hour, where you set the admin password. Run it on the server.

const path = require('node:path');

try { process.loadEnvFile(); } catch { /* no .env */ }

const { openDb } = require('../src/db');
const { adminSetupToken } = require('../src/admins');

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run admin -- you@example.com');
  process.exit(1);
}
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const db = openDb(path.join(dataDir, 'gym.db'));
try {
  const token = adminSetupToken(db, email);
  const base = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
  console.log(`\nAdmin: ${email.trim().toLowerCase()}`);
  console.log(`Open this link within 1 hour to set your admin password:\n\n  ${base}/admin/setup/${token}\n`);
  console.log('Then log in at /admin/login. Run this again any time to reset the password.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  db.close();
}
