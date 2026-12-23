'use strict';
// Platform admins (you, not gym owners). An admin has no gym: they log in at /admin/login and see /admin only.
// There is no public admin signup. An admin account is made, or its password reset, from the server:
//   npm run admin -- you@example.com
// which prints a one-time link (valid 1 hour) to set the password. Only someone with the server can run it.

const crypto = require('node:crypto');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Create the admin if needed and return a fresh one-time setup token (older ones stop working). */
function adminSetupToken(db, emailIn, now = new Date()) {
  const email = String(emailIn || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error(`Not an email address: ${emailIn}`);
  db.prepare('INSERT INTO admins (email) VALUES (?) ON CONFLICT(email) DO NOTHING').run(email);
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM admin_setup WHERE admin_id = ? OR expires_at < ?').run(admin.id, now.toISOString());
  db.prepare('INSERT INTO admin_setup (admin_id, token_hash, expires_at) VALUES (?, ?, ?)')
    .run(admin.id, sha256(token), new Date(now.getTime() + 3600 * 1000).toISOString());
  return token;
}

/** The admin a setup token belongs to, while it is still valid. */
function findAdminSetup(db, token, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(String(token))) return null;
  return db.prepare(`SELECT a.*, s.id AS setup_id FROM admin_setup s JOIN admins a ON a.id = s.admin_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), now.toISOString()) || null;
}

module.exports = { adminSetupToken, findAdminSetup };
