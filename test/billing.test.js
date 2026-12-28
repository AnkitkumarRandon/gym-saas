'use strict';
// Cashfree subscription billing: access rules, checkout, webhooks, return page, cancel, admin.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const B = require('../src/billing');
const { adminSetupToken } = require('../src/admins');

const quiet = { log() {}, error() {} };
const cfg = B.billingConfig({
  CASHFREE_APP_ID: 'app', CASHFREE_SECRET: 'secret', CASHFREE_ENV: 'sandbox', BILLING_PRICE: '699', TRIAL_DAYS: '14', GRACE_DAYS: '3', CASHFREE_AUTOPAY: 'on',
});

test('access: trial, paid, grace, locked, and billing off', () => {
  const gym = { created_at: '2026-12-01 10:00:00', trial_ends_at: '2026-12-15', paid_until: null };
  assert.equal(B.accessFor(gym, B.billingConfig({}), '2027-06-01').state, 'off');
  assert.deepEqual(B.accessFor(gym, cfg, '2026-12-10').state, 'trial');
  assert.equal(B.accessFor(gym, cfg, '2026-12-10').daysLeft, 5);
  assert.equal(B.accessFor(gym, cfg, '2026-12-17').state, 'grace');
  assert.equal(B.accessFor(gym, cfg, '2026-12-19').access, false);
  assert.equal(B.accessFor({ ...gym, paid_until: '2027-01-15' }, cfg, '2027-01-10').state, 'active');
});

test('subscription request: ₹699 monthly plan, first charge when the trial ends', () => {
  const r = B.subscriptionRequest({
    id: 7, name: 'Iron Den', owner_name: 'Ravi', email: 'r@x.in', owner_phone: '919876543210', trial_ends_at: '2026-12-30', created_at: '2026-12-16',
  }, cfg, { appUrl: 'https://gym.example', today: '2026-12-20', subscriptionId: 'gym7-abc' });
  assert.equal(r.plan_details.plan_amount, 699);
  assert.equal(r.plan_details.plan_interval_type, 'MONTH');
  assert.equal(r.customer_details.customer_phone, '9876543210');
  assert.equal(r.subscription_first_charge_time, '2026-12-30T10:00:00+05:30');
  assert.equal(r.subscription_meta.return_url, 'https://gym.example/billing/return?sid=gym7-abc');
});

test('webhook signature: valid, tampered and stale', () => {
  const rawBody = '{"type":"X"}';
  const ts = String(Date.now());
  const signature = crypto.createHmac('sha256', 'secret').update(ts + rawBody).digest('base64');
  assert.equal(B.verifyWebhook(cfg, { signature, timestamp: ts, rawBody }), true);
  assert.equal(B.verifyWebhook(cfg, { signature, timestamp: ts, rawBody: rawBody + ' ' }), false);
  assert.equal(B.verifyWebhook(cfg, { signature, timestamp: ts, rawBody }, Date.now() + 3600e3), false);
});

test('full flow: trial gym subscribes, Cashfree confirms, charges extend access, lockout after grace', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymb-'));
  const db = openDb(':memory:');
  let today = '2026-12-20';
  const calls = [];
  const cashfree = {
    createSubscription: async (body) => { calls.push(['create', body]); return { subscription_session_id: 'subs_token_1', subscription_status: 'INITIALIZED' }; },
    getSubscription: async (id) => { calls.push(['get', id]); return { subscription_id: id, subscription_status: 'ACTIVE' }; },
    cancelSubscription: async (id) => { calls.push(['cancel', id]); return {}; },
  };
  const app = createApp({
    db, wa: createWhatsApp({}, { logger: quiet }), mailer: { live: false, send: async () => ({}) }, dataDir, sessionSecret: 's'.repeat(40),
    today: () => today, logger: quiet, appUrl: 'https://gym.example', billingCfg: cfg, cashfree,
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
  const csrfOf = async (url) => (await (await go(url)).text()).match(/_csrf(?:" value="|=)([a-f0-9]+)/)[1];
  const post = (url, fields) => go(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  const hook = (payload) => {
    const raw = JSON.stringify(payload);
    const ts = String(Date.now());
    return fetch(`${base}/webhooks/cashfree`, {
      method: 'POST', body: raw,
      headers: { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': crypto.createHmac('sha256', 'secret').update(ts + raw).digest('base64') },
    });
  };

  let token = await csrfOf('/signup');
  await post('/signup', { _csrf: token, gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email: 'ravi@x.in', password: 'secret123' });
  const gymRow = () => db.prepare('SELECT * FROM gyms').get();
  assert.equal(gymRow().trial_ends_at, '2027-01-03', '14-day trial');
  assert.match(await (await go('/dashboard')).text(), /Free trial: 14 days left/);

  token = await csrfOf('/billing');
  let res = await post('/billing/start', { _csrf: token });
  const page = await res.text();
  assert.match(page, /data-cf-session="subs_token_1"/);
  assert.match(res.headers.get('content-security-policy'), /https:\/\/sdk\.cashfree\.com/);
  const sid = gymRow().sub_id;
  assert.equal(calls[0][1].subscription_id, sid);

  // Unsigned webhooks are refused.
  res = await fetch(`${base}/webhooks/cashfree`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(res.status, 401);

  // Cashfree posts back to the return page (no session cookie, no CSRF token); we re-read the subscription.
  res = await fetch(`${base}/billing/return?sid=${sid}`, { method: 'POST', redirect: 'manual', body: 'cf_status=ACTIVE', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.headers.get('location'), '/billing');
  assert.equal(gymRow().sub_status, 'ACTIVE');
  assert.equal(gymRow().paid_until, '2027-01-03', 'access until the first charge');

  // The ₹1 authorisation does not extend access; the ₹699 charge adds a month, once.
  await hook({ type: 'SUBSCRIPTION_PAYMENT_SUCCESS', data: { subscription_id: sid, payment_status: 'SUCCESS', payment_amount: 1, cf_payment_id: 'p0' } });
  assert.equal(gymRow().paid_until, '2027-01-03');
  today = '2027-01-03';
  const charge = { type: 'SUBSCRIPTION_PAYMENT_SUCCESS', data: { subscription_id: sid, payment_status: 'SUCCESS', payment_amount: 699, cf_payment_id: 'p1' } };
  assert.equal((await hook(charge)).status, 200);
  await hook(charge);
  assert.equal(gymRow().paid_until, '2027-02-03');

  // Admin sees revenue.
  const adminToken = adminSetupToken(db, 'boss@x.in');
  await post(`/admin/setup/${adminToken}`, { _csrf: await csrfOf(`/admin/setup/${adminToken}`), password: 'a-long-admin-pass' });
  await post('/admin/login', { _csrf: await csrfOf('/admin/login'), email: 'boss@x.in', password: 'a-long-admin-pass' });
  assert.match(await (await go('/admin')).text(), /₹699/);

  // A failed payment: access continues through the grace days, then only billing is open.
  await hook({ type: 'SUBSCRIPTION_STATUS_CHANGED', data: { subscription_details: { subscription_id: sid, subscription_status: 'ON_HOLD' } } });
  assert.equal(gymRow().sub_status, 'ON_HOLD');
  today = '2027-02-05';
  assert.equal((await go('/members')).status, 200, 'grace period');
  today = '2027-02-07';
  res = await go('/members');
  assert.equal(res.headers.get('location'), '/billing', 'locked after grace');
  assert.equal((await go('/members.csv')).status, 200, 'data download stays open');
  assert.equal((await go('/billing')).status, 200);

  // Cancel.
  db.prepare("UPDATE gyms SET sub_status = 'ACTIVE', paid_until = '2027-03-01'").run();
  token = await csrfOf('/billing');
  await post('/billing/cancel', { _csrf: token });
  assert.deepEqual(calls.at(-1), ['cancel', sid]);
  assert.equal(gymRow().sub_status, 'CANCELLED');
  assert.match(await (await go('/billing')).text(), /You keep access until 1 Mar 2027/);
});
