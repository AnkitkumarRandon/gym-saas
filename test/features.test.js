'use strict';
// Launch features: member import, money to collect, WhatsApp click-to-chat reminders, admin gym page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { parseImport, parseDate } = require('../src/importer');
const B = require('../src/billing');
const { adminSetupToken } = require('../src/admins');

const quiet = { log() {}, error() {} };

function start(t, extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymx-'));
  const db = openDb(':memory:');
  const app = createApp({
    db, wa: createWhatsApp({}, { logger: quiet }), mailer: { live: false, send: async () => ({}) }, dataDir,
    sessionSecret: 's'.repeat(40), today: () => '2026-12-20', logger: quiet, appUrl: 'https://gym.example', ...extra,
  });
  const server = app.listen(0);
  t.after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    const go = async (url, opts = {}) => {
      const res = await fetch(base + url, { redirect: 'manual', ...opts, headers: { cookie, ...(opts.headers || {}) } });
      const set = res.headers.getSetCookie();
      if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
      return res;
    };
    const csrf = async (url) => (await (await go(url)).text()).match(/name="_csrf" value="([a-f0-9]+)"/)[1];
    const post = (url, fields) => go(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
    const signup = async (email, gymName = 'Iron Den') => post('/signup', {
      _csrf: await csrf('/signup'), gym_name: gymName, owner_name: 'Ravi', owner_phone: '9999999999', email, password: 'secret123',
    });
    return { go, csrf, post, signup };
  }
  return { db, client };
}

test('dates the way Indian sheets write them', () => {
  assert.equal(parseDate('31/01/2027'), '2027-01-31');
  assert.equal(parseDate('5-2-27'), '2027-02-05');
  assert.equal(parseDate('05.02.2027'), '2027-02-05');
  assert.equal(parseDate('5 Feb 2027'), '2027-02-05');
  assert.equal(parseDate('05-Sept-2027'), '2027-09-05');
  assert.equal(parseDate('2027-01-31'), '2027-01-31');
  assert.equal(parseDate('31/02/2027'), null);
  assert.equal(parseDate('soon'), null);
});

test('import parser: plain rows, tabs from Excel, header rows in any order, bad rows reported', () => {
  const r = parseImport('Rahul Sharma, 98765 43210, 31/01/2027, 800\nPriya\t9123456789\t\t\nAman, 12345\nNo date, 9988776655, tomorrow', {
    today: '2026-12-20', months: 1, fee: 700,
  });
  assert.deepEqual(r.rows.map((x) => [x.name, x.phone, x.end_date, x.fee]), [
    ['Rahul Sharma', '919876543210', '2027-01-31', 800],
    ['Priya', '919123456789', '2027-01-19', 700],
  ]);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4]);

  const h = parseImport('Mobile,Member name,Fees,Expiry date\n+91 98765 43210,"Singh, Raj","₹1,200",10/03/2027', { today: '2026-12-20' });
  assert.equal(h.rows.length, 1);
  assert.equal(h.rows[0].name, 'Singh, Raj');
  assert.equal(h.rows[0].end_date, '2027-03-10');
});

test('import adds members once, records no payment, and the dashboard shows money to collect', async (t) => {
  const { db, client } = start(t);
  const c = client();
  await c.signup('r@x.in');
  const rows = 'Rahul, 9876543210, 22/12/2026, 800\nPriya, 9123456789, 10/12/2026, 900\nDup, 98765 43210, 31/01/2027\nBad row';
  let res = await c.post('/members/import', { _csrf: await c.csrf('/members/import'), rows });
  let page = await res.text();
  assert.equal(res.status, 200);
  assert.match(page, /2 members added\. 2 rows skipped\./);
  assert.match(page, /already in your list/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM members').get().c, 2);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM payments').get().c, 0);

  // Rahul ends in 2 days (ending soon), Priya ended 10 days ago: ₹1,700 to collect from 2 members.
  page = await (await c.go('/dashboard')).text();
  assert.match(page, /₹1,700/);
  assert.match(page, /to collect from 2 members/);
  // Test mode (no WhatsApp Business yet): a click-to-chat link with the reminder already written.
  assert.match(page, /https:\/\/wa\.me\/919876543210\?text=Hi%20Rahul%2C%20your%20Iron%20Den%20membership%20ends%20in%202%20days/);
  const id = db.prepare("SELECT id FROM members WHERE name = 'Priya'").get().id;
  page = await (await c.go(`/members/${id}`)).text();
  assert.match(page, /Remind on WhatsApp/);
  assert.match(page, /membership%20ended%20on%2010%20Dec%202026/);

  // Another gym can't see or import into this one.
  const other = client();
  await other.signup('o@x.in', 'Other Gym');
  res = await other.go(`/members/${id}`);
  assert.equal(res.status, 404);
});

test('admin gym page: only for admins, shows the gym and its members, records a UPI payment', async (t) => {
  const cfg = B.billingConfig({ CASHFREE_APP_ID: 'app', CASHFREE_SECRET: 'secret' });
  const { db, client } = start(t, { billingCfg: cfg, cashfree: { createSubscription() {}, getSubscription() {}, cancelSubscription() {} } });
  const owner = client();
  await owner.signup('r@x.in');
  db.prepare("UPDATE gyms SET address = 'Hazratganj, Lucknow'").run();
  await owner.post('/members/import', { _csrf: await owner.csrf('/members/import'), rows: 'Rahul, 9876543210, 22/01/2027' });
  const gymId = db.prepare("SELECT id FROM gyms WHERE email = 'r@x.in'").get().id;

  assert.equal((await owner.go(`/admin/gyms/${gymId}`)).headers.get('location'), '/admin/login', 'not an admin');
  const t0 = await owner.csrf('/settings');
  assert.equal((await owner.post(`/admin/gyms/${gymId}/payment`, { _csrf: t0, months: 12, amount: 0 })).headers.get('location'), '/admin/login');
  assert.equal(db.prepare('SELECT paid_until p FROM gyms WHERE id = ?').get(gymId).p, null);

  const boss = client();
  const token = adminSetupToken(db, 'boss@x.in');
  await boss.post(`/admin/setup/${token}`, { _csrf: await boss.csrf(`/admin/setup/${token}`), password: 'a-long-admin-pass' });
  await boss.post('/admin/login', { _csrf: await boss.csrf('/admin/login'), email: 'boss@x.in', password: 'a-long-admin-pass' });
  let page = await (await boss.go('/admin')).text();
  assert.match(page, /Hazratganj, Lucknow/);
  page = await (await boss.go(`/admin/gyms/${gymId}`)).text();
  assert.match(page, /Rahul/);
  assert.match(page, /\+91 98765 43210/);

  const res = await boss.post(`/admin/gyms/${gymId}/payment`, { _csrf: await boss.csrf(`/admin/gyms/${gymId}`), months: 1, amount: 699, note: 'UPI 1234' });
  assert.equal(res.headers.get('location'), `/admin/gyms/${gymId}`);
  // Paid during the trial (till 3 Jan): the paid month starts after the trial, so no free days are lost.
  assert.equal(db.prepare('SELECT paid_until p FROM gyms WHERE id = ?').get(gymId).p, '2027-02-03');
  await boss.post(`/admin/gyms/${gymId}/payment`, { _csrf: await boss.csrf(`/admin/gyms/${gymId}`), months: 1, amount: 699 });
  assert.equal(db.prepare('SELECT paid_until p FROM gyms WHERE id = ?').get(gymId).p, '2027-03-03', 'second month follows the first');
  assert.match(await (await boss.go(`/admin/gyms/${gymId}`)).text(), /manual payment, ₹699, UPI 1234/);
});

test('broadcasts are capped per gym per month, counting messages still being sent', async (t) => {
  const { db, client } = start(t, { broadcastMonthly: 3 });
  const c = client();
  await c.signup('r@x.in');
  await c.post('/members/import', { _csrf: await c.csrf('/members/import'), rows: 'Rahul, 9876543210, 22/01/2027\nPriya, 9123456789, 25/01/2027' });
  assert.match(await (await c.go('/broadcast')).text(), /3 of 3 broadcast messages left this month/);
  let res = await c.post('/broadcast', { _csrf: await c.csrf('/broadcast'), message: 'Gym closed on Jan 1', audience: 'all' });
  assert.equal(res.headers.get('location'), '/messages');
  // Straight away, before the background send has logged anything, a second broadcast must not fit.
  res = await c.post('/broadcast', { _csrf: await c.csrf('/broadcast'), message: 'New batch at 6 AM', audience: 'all' });
  assert.equal(res.headers.get('location'), '/broadcast');
  const page = await (await c.go('/broadcast')).text();
  assert.match(page, /Not sent: this would send 2 messages, and 1 of your 3 broadcast messages are left this month/);
  assert.match(page, /resets on 1 Jan 2027/);
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(db.prepare("SELECT COUNT(*) c FROM messages WHERE kind = 'broadcast'").get().c, 2);
  assert.match(await (await c.go('/broadcast')).text(), /1 of 3 broadcast messages left/);
});

test('install app: root service worker that caches nothing, manifest scope, hidden install button', async (t) => {
  const { client } = start(t);
  const owner = client();
  const sw = await owner.go('/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.equal(sw.headers.get('cache-control'), 'no-cache');
  const swText = await sw.text();
  assert.match(swText, /req\.mode !== 'navigate' \|\| req\.method !== 'GET'/);
  assert.doesNotMatch(swText, /caches\./);

  const manifest = await (await owner.go('/static/manifest.webmanifest')).json();
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.start_url, '/dashboard');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));

  await owner.signup('install@example.com');
  const home = await (await owner.go('/dashboard')).text();
  assert.match(home, /<div class="install-card card" data-install-card hidden>/);
  assert.match(home, /data-install-ios/);
  const more = await (await owner.go('/settings')).text();
  assert.match(more, /<li data-install-row hidden><button type="button" data-install-btn>/);
  // Public pages don't offer it.
  assert.doesNotMatch(await (await client().go('/')).text(), /data-install-card/);
});
