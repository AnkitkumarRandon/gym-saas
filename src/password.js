'use strict';
// Password hashing with Node's built-in scrypt. It runs on libuv's worker threads, so a burst of logins
// doesn't freeze the site for everyone else (bcryptjs works on the main thread: 10 logins at once froze
// every page for about a second in a load test). Old bcrypt hashes still work and are replaced at the next login.

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

function scrypt(password, salt, n = N, r = R, p = P) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEYLEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key)));
  });
}

/** 'scrypt$N$r$p$salt$hash' (salt and hash in base64). */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/**
 * Check a password against a stored hash (scrypt, or bcrypt from before).
 * Returns { ok, rehash }: rehash is true when the hash should be replaced with a new scrypt one.
 */
async function verifyPassword(password, stored) {
  const pw = String(password);
  const s = String(stored || '');
  if (s.startsWith('$2')) {
    const ok = await bcrypt.compare(pw, s);
    return { ok, rehash: ok };
  }
  const parts = s.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return { ok: false, rehash: false };
  const [, n, r, p, saltB64, hashB64] = parts;
  const want = Buffer.from(hashB64, 'base64');
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), Number(n), Number(r), Number(p));
  const ok = want.length === got.length && crypto.timingSafeEqual(want, got);
  return { ok, rehash: ok && (Number(n) !== N || Number(r) !== R || Number(p) !== P) };
}

module.exports = { hashPassword, verifyPassword };
