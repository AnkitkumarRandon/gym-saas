'use strict';
// Launch hardening: password reset, sessions, rate limits, CSV, language, admin, migrations, backups.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { backupDb } = require('../src/backups');
const M = require('../src/members');
const { adminSetupToken } = require('../src/admins');

const quiet = { log() {}, error() {} };

function start(t, extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-'));
  const db = openDb(':memory:');
  const mails = [];
  const mailer = { live: false, send: async (m) => { mails.push(m); return { status: 'dry_run' }; } };
  const app = createApp({
    db, wa: createWhatsApp({}, { logger: quiet }), mailer, dataDir, sessionSecret: 's'.repeat(40),
    today: () => '2026-12-20', logger: quiet, appUrl: 'https://gym.example', ...extra,
  });
  const server = app.listen(0);
  t.after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    const go = async (url, opts = {}) => {
      const res = await fetch(base + url, { redirect: 'manual', ...opts, headers: { cookie, ...(opts.headers || {}) } });
      const set = res.headers.getSetCookie();
      if (set.length) {
        const jar = Object.fromEntries(cookie.split('; ').filter(Boolean).map((c) => c.split('=')));
        set.forEach((c) => { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); });
        cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      }
      return res;
    };
    const csrf = async (url) => (await (await go(url)).text()).match(/name="_csrf" value="([a-f0-9]+)"/)[1];
    const post = async (url, fields) => go(url, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(),
    });
    return { go, csrf, post };
  }
  async function signup(c, email = 'owner@example.com') {
    const token = await c.csrf('/signup');
    return c.post('/signup', {
      _csrf: token, gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email, password: 'secret123',
    });
  }
  return { db, mails, client, signup };
}

test('password reset by email link, once, and it logs out other devices', async (t) => {
  const { db, mails, client, signup } = start(t);
  const a = client();
  await signup(a);
  assert.equal((await a.go('/dashboard')).status, 200);

  const b = client();
  let token = await b.csrf('/forgot');
  let res = await b.post('/forgot', { _csrf: token, email: 'nobody@example.com' });
  assert.match(await res.text(), /reset link is on its way/);
  assert.equal(mails.length, 0, 'no email for unknown accounts, same page shown');
  res = await b.post('/forgot', { _csrf: token, email: 'Owner@Example.com' });
  assert.equal(mails.length, 1);
  const link = mails[0].text.match(/https:\/\/gym\.example\/reset\/([a-f0-9]{64})/);
  assert.ok(link, 'email holds the reset link');
  assert.equal(db.prepare('SELECT token_hash FROM password_resets').get().token_hash.length, 64, 'only a hash is stored');

  res = await b.post(`/reset/${link[1]}`, { _csrf: token, password: 'short' });
  assert.equal(res.status, 400);
  res = await b.post(`/reset/${link[1]}`, { _csrf: token, password: 'brandnew123' });
  assert.equal(res.headers.get('location'), '/login');
  assert.equal((await b.go(`/reset/${link[1]}`)).status, 400, 'link works once');

  assert.equal((await a.go('/dashboard')).headers.get('location'), '/login', 'old session logged out');
  token = await b.csrf('/login');
  res = await b.post('/login', { _csrf: token, email: 'owner@example.com', password: 'brandnew123' });
  assert.equal(res.headers.get('location'), '/dashboard');
});

test('login is rate limited and wrong passwords are refused', async (t) => {
  const { client, signup } = start(t);
  await signup(client());
  const c = client();
  const token = await c.csrf('/login');
  let res;
  for (let i = 0; i < 10; i += 1) res = await c.post('/login', { _csrf: token, email: 'owner@example.com', password: 'wrong-pass' });
  assert.equal(res.status, 401);
  res = await c.post('/login', { _csrf: token, email: 'owner@example.com', password: 'secret123' });
  assert.equal(res.status, 429);
});

test('CSV export, English only, security headers, legal and error pages', async (t) => {
  const { db, client, signup } = start(t);
  const c = client();
  await signup(c);
  const gymId = db.prepare('SELECT id FROM gyms').get().id;
  M.createMember(db, gymId, { name: '=HYPERLINK("x")', phone: '919876543210', join_date: '2026-12-01', plan_months: 1, fee: 800 });

  let res = await c.go('/members.csv');
  const csv = await res.text();
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/, 'formula cells are neutralised');

  res = await c.go('/lang/hi', { headers: { referer: 'http://evil.example/x' } });
  assert.equal(res.headers.get('location'), '/', 'old language links go home, never off-site');
  const dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /Hello, Ravi/);
  assert.doesNotMatch(dash, /[\u0900-\u097F]/, 'no Hindi text anywhere');

  res = await c.go('/terms');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await c.go('/privacy')).status, 200);
  assert.equal((await c.go('/refund')).status, 200);
  assert.equal((await c.go('/contact')).status, 200);
  assert.equal((await c.go('/nope')).status, 404);
  assert.equal((await c.go('/admin')).headers.get('location'), '/admin/login', 'gym owners are not admins');
  assert.equal((await c.go('/healthz')).status, 200);
});

test('admin: made on the server, logs in without a gym, and gym owners cannot get in', async (t) => {
  const { db, client, signup } = start(t);
  const owner = client();
  await signup(owner, 'other@example.com');

  const token = adminSetupToken(db, 'Boss@Example.com');
  const boss = client();
  assert.equal((await boss.go('/admin')).headers.get('location'), '/admin/login');
  assert.equal((await boss.go('/admin/setup/bad')).status, 400);
  let res = await boss.post(`/admin/setup/${token}`, { _csrf: await boss.csrf(`/admin/setup/${token}`), password: 'short' });
  assert.equal(res.status, 400);
  res = await boss.post(`/admin/setup/${token}`, { _csrf: await boss.csrf(`/admin/setup/${token}`), password: 'a-long-admin-pass' });
  assert.equal(res.headers.get('location'), '/admin/login');
  assert.equal((await boss.go(`/admin/setup/${token}`)).status, 400, 'the link works once');

  res = await boss.post('/admin/login', { _csrf: await boss.csrf('/admin/login'), email: 'boss@example.com', password: 'wrong-password' });
  assert.equal(res.status, 401);
  res = await boss.post('/admin/login', { _csrf: await boss.csrf('/admin/login'), email: 'boss@example.com', password: 'a-long-admin-pass' });
  assert.equal(res.headers.get('location'), '/admin');
  res = await boss.go('/admin');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /other@example\.com/);
  assert.equal((await boss.go('/dashboard')).headers.get('location'), '/login', 'an admin has no gym');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM gyms').get().c, 1, 'no gym was made for the admin');

  // The admin email can't be used to open a gym, and gym owners get the admin login page.
  res = await signup(client(), 'boss@example.com');
  assert.equal(res.status, 400);
  assert.equal((await owner.go('/admin')).headers.get('location'), '/admin/login');
  const ownerLogin = await owner.post('/admin/login', { _csrf: await owner.csrf('/admin/login'), email: 'other@example.com', password: 'secret123' });
  assert.equal(ownerLogin.status, 401, 'a gym password is not an admin password');

  res = await boss.post('/admin/logout', { _csrf: await boss.csrf('/admin') });
  assert.equal((await boss.go('/admin')).headers.get('location'), '/admin/login');
});

test('changing the password keeps this device and logs out the others', async (t) => {
  const { client, signup } = start(t);
  const a = client();
  await signup(a);
  const b = client();
  let token = await b.csrf('/login');
  await b.post('/login', { _csrf: token, email: 'owner@example.com', password: 'secret123' });
  token = await a.csrf('/settings');
  await a.post('/settings/password', { _csrf: token, current: 'secret123', password: 'another-pass1' });
  assert.equal((await a.go('/dashboard')).status, 200);
  assert.equal((await b.go('/dashboard')).headers.get('location'), '/login');
});

test('an existing first-release database is upgraded in place', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymdb-'));
  const file = path.join(dir, 'gym.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE gyms (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, city TEXT, owner_name TEXT NOT NULL,
    owner_phone TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
    reminder_days INTEGER NOT NULL DEFAULT 3, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash) VALUES ('Old Gym', 'A', '919999999999', 'a@b.in', 'x');`);
  old.close();
  const db = openDb(file);
  const g = db.prepare('SELECT * FROM gyms').get();
  assert.equal(g.session_version, 1);
  assert.equal(g.lang, 'en');
  assert.equal(db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get().value, '6');
  assert.equal(db.prepare('SELECT upi_id FROM gyms').get().upi_id, null);
  openDb(file).close(); // running again changes nothing

  const b1 = backupDb(db, dir, '2026-12-20');
  assert.ok(fs.existsSync(b1));
  const copy = new DatabaseSync(b1);
  assert.equal(copy.prepare('SELECT name FROM gyms').get().name, 'Old Gym');
  copy.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('member form offers Take photo and Upload photo, and the camera is allowed for this site only', async (t) => {
  const { client, signup } = start(t);
  const c = client();
  await signup(c);
  const res = await c.go('/members/new');
  const page = await res.text();
  assert.match(page, /data-camera-open/, 'Take photo button');
  assert.match(page, /Take photo/);
  assert.match(page, /Upload photo/);
  assert.match(page, /<input type="file" name="photo" accept="image\/\*" data-photo-input>/, 'upload opens files, not only the camera');
  assert.match(page, /<dialog class="camera"/);
  assert.match(page, /data-msg-denied="Camera access is blocked/);
  assert.match(res.headers.get('permissions-policy'), /camera=\(self\)/);
  const dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /class="side-brand"/, 'desktop sidebar carries the gym name');
  assert.match(dash, /class="btn side-add"/);
});

test('simple screens: welcome when empty, Renewals with one-tap renew, image spots on the home page', async (t) => {
  const { db, client, signup } = start(t);
  const c = client();
  await signup(c);
  let dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /Welcome, Ravi/, 'first visit shows one clear step');
  assert.match(dash, /Add your first member/);

  const gymId = db.prepare('SELECT id FROM gyms').get().id;
  const monthly = db.prepare('SELECT * FROM plans WHERE gym_id = ? AND months = 1').get(gymId);
  const id = M.createMember(db, gymId, {
    name: 'Late Larry', phone: '919800000001', join_date: '2026-10-01', plan_id: monthly.id, plan_months: 1, fee: monthly.price,
  });
  dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /Renewals/);
  assert.match(dash, new RegExp(`action="/members/${id}/renew"`), 'renew button sits next to the expired member');
  const token = dash.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  const res = await c.post(`/members/${id}/renew`, { _csrf: token, plan_id: String(monthly.id) });
  assert.equal(res.status, 302);
  const m = M.getMember(db, gymId, id);
  assert.equal(m.end_date, '2027-01-19', 'renewed for the same plan from today');
  const paid = db.prepare('SELECT amount FROM payments WHERE member_id = ? ORDER BY id DESC').get(id);
  assert.equal(paid.amount, monthly.price, 'records the plan price');

  const form = await (await c.go('/members/new')).text();
  assert.match(form, /type="radio" name="plan_id"/, 'plans are tap-to-pick');
  assert.match(form, /<details class="more"/, 'extra fields are tucked away');

  const out = client();
  const home = await (await out.go('/')).text();
  assert.match(home, /Start free for 14 days/);
  assert.doesNotMatch(home, /IMAGE: /, 'visitors see designed artwork, not empty photo boxes');
  assert.match(home, /class="phone-art"/);
  // The owner can still see where each photo goes.
  const spots = await (await out.go('/?slots=1')).text();
  assert.match(spots, /IMAGE: Gym owner at the front desk/);
  assert.match(spots, /public\/photos\/hero\.jpg/);
});

test('policy pages: refund and contact exist, and no [blank] shows when details are missing or set', async () => {
  const { biz, terms, privacy, refund, contact } = require('../src/legal');
  const keys = ['BUSINESS_NAME', 'BUSINESS_ADDRESS', 'CONTACT_EMAIL', 'BUSINESS_PHONE', 'BUSINESS_CITY', 'HOSTING_LOCATION'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    keys.forEach((k) => delete process.env[k]);
    for (const page of [terms, privacy, refund, contact]) assert.doesNotMatch(String(page()), /\[[a-z ]+\]/, 'no placeholder text');
    assert.match(String(refund()), /Cancelling/);
    Object.assign(process.env, {
      BUSINESS_NAME: 'ACME SOFT', BUSINESS_ADDRESS: '12 Main Road, Lucknow', CONTACT_EMAIL: 'help@example.com',
      BUSINESS_PHONE: '+91 90000 00000', BUSINESS_CITY: 'Lucknow', HOSTING_LOCATION: 'India',
    });
    assert.equal(biz().name, 'GymDesk, a product of ACME SOFT');
    const c = String(contact());
    assert.match(c, /ACME SOFT/); assert.match(c, /12 Main Road, Lucknow/); assert.match(c, /mailto:help@example.com/); assert.match(c, /tel:\+919000000000/);
    assert.match(String(terms()), /Courts at Lucknow/);
    assert.match(String(privacy()), /servers in India/);
  } finally {
    keys.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])));
  }
});
