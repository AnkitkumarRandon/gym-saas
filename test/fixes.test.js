'use strict';
// Bug fixes from the Dec 22 review: passwords, pausing expired plans, double autopay, reminders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { runReminders } = require('../src/reminders');
const { hashPassword, verifyPassword } = require('../src/password');
const B = require('../src/billing');
const M = require('../src/members');

const quiet = { log() {}, error() {} };

function start(t, extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymf-'));
  const db = openDb(':memory:');
  const app = createApp({
    db, wa: createWhatsApp({}, { logger: quiet }), mailer: { live: false, send: async () => ({}) }, dataDir,
    sessionSecret: 's'.repeat(40), today: () => '2026-12-20', logger: quiet, appUrl: 'https://gym.example', ...extra,
  });
  const server = app.listen(0);
  t.after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const go = async (url, opts = {}) => {
    const res = await fetch(base + url, { redirect: 'manual', ...opts, headers: { cookie, ...(opts.headers || {}) } });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return res;
  };
  const csrf = async (url) => (await (await go(url)).text()).match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  const post = (url, fields) => go(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  return { db, go, csrf, post };
}

test('scrypt passwords: right and wrong password, and old bcrypt hashes', async () => {
  const h = await hashPassword('secret123');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.deepEqual(await verifyPassword('secret123', h), { ok: true, rehash: false });
  assert.equal((await verifyPassword('wrong', h)).ok, false);
  const old = bcrypt.hashSync('secret123', 4);
  assert.deepEqual(await verifyPassword('secret123', old), { ok: true, rehash: true });
  assert.equal((await verifyPassword('secret123', 'garbage')).ok, false);
});

test('an owner with an old bcrypt password logs in, and the hash is upgraded', async (t) => {
  const { db, csrf, post } = start(t);
  db.prepare("INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash) VALUES ('Iron Den', 'Ravi', '919999999999', 'r@x.in', ?)")
    .run(bcrypt.hashSync('secret123', 4));
  const bad = await post('/login', { _csrf: await csrf('/login'), email: 'r@x.in', password: 'nope' });
  assert.equal(bad.status, 401);
  const res = await post('/login', { _csrf: await csrf('/login'), email: 'r@x.in', password: 'secret123' });
  assert.equal(res.headers.get('location'), '/dashboard');
  assert.match(db.prepare('SELECT password_hash h FROM gyms').get().h, /^scrypt\$/);
});

test('logins run off the main thread, so pages keep answering', async () => {
  const h = await hashPassword('secret123');
  let maxLag = 0;
  let last = Date.now();
  const iv = setInterval(() => { const n = Date.now(); maxLag = Math.max(maxLag, n - last - 5); last = n; }, 5);
  await Promise.all(Array.from({ length: 8 }, () => verifyPassword('secret123', h)));
  clearInterval(iv);
  assert.ok(maxLag < 200, `event loop blocked for ${maxLag} ms`);
});

test('an expired membership cannot be paused (it would give free days on resume)', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash) VALUES ('G', 'R', '919999999999', 'a@b.in', 'x')").run();
  const id = M.createMember(db, 1, { name: 'Asha', phone: '919876543210', join_date: '2026-11-01', plan_months: 1, fee: 0 });
  assert.equal(M.pauseMember(db, M.getMember(db, 1, id), '2026-12-05'), 'expired');
  assert.equal(M.getMember(db, 1, id).status, 'active');
  assert.equal(M.pauseMember(db, M.getMember(db, 1, id), '2026-11-20'), true);
});

test('autopay cannot be started twice for the same gym', async (t) => {
  const cfg = B.billingConfig({ CASHFREE_APP_ID: 'app', CASHFREE_SECRET: 'secret', CASHFREE_AUTOPAY: 'on' });
  let created = 0;
  const cashfree = {
    createSubscription: async () => { created += 1; return { subscription_session_id: 's1', subscription_status: 'INITIALIZED' }; },
    getSubscription: async () => ({}),
    cancelSubscription: async () => ({}),
  };
  const { db, csrf, post } = start(t, { billingCfg: cfg, cashfree });
  await post('/signup', {
    _csrf: await csrf('/signup'), gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email: 'r@x.in', password: 'secret123',
  });
  await post('/billing/start', { _csrf: await csrf('/billing') });
  assert.equal(created, 1);
  db.prepare("UPDATE gyms SET sub_status = 'ACTIVE'").run();
  const res = await post('/billing/start', { _csrf: await csrf('/billing') });
  assert.equal(res.headers.get('location'), '/billing');
  assert.equal(created, 1, 'no second subscription');
});

test('reminders: locked gyms are skipped, and failed sends are tried again the next day', async () => {
  const db = openDb(':memory:');
  const ins = db.prepare("INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash, trial_ends_at) VALUES (?, 'R', '919999999999', ?, 'x', ?)");
  ins.run('Paying', 'a@b.in', '2027-01-30');
  ins.run('Locked', 'c@d.in', '2026-11-01');
  M.createMember(db, 1, { name: 'Asha', phone: '919876543210', join_date: '2026-11-21', plan_months: 1, fee: 0 }); // ends 20 Dec
  M.createMember(db, 2, { name: 'Bina', phone: '919876543211', join_date: '2026-11-21', plan_months: 1, fee: 0 });
  const cfg = B.billingConfig({ CASHFREE_APP_ID: 'app', CASHFREE_SECRET: 'secret' });
  let fail = true;
  const wa = { live: true, send: async () => (fail ? { status: 'failed', error: 'token expired' } : { status: 'sent', id: 'w1' }) };
  let s = await runReminders(db, wa, '2026-12-18', cfg);
  assert.equal(s.members, 1, 'only the gym with access');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reminders').get().c, 0, 'failed send is not marked as done');
  fail = false;
  s = await runReminders(db, wa, '2026-12-19', cfg);
  assert.equal(s.members, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reminders').get().c, 1);
  s = await runReminders(db, wa, '2026-12-20', cfg);
  assert.equal(s.members, 0, 'sent once');
});
