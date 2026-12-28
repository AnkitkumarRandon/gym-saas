'use strict';
// One-time Cashfree payments for gym owners while autopay (Subscriptions) is not approved.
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

const quiet = { log() {}, error() {} };
const cfg = B.billingConfig({ CASHFREE_APP_ID: 'app', CASHFREE_SECRET: 'secret', CASHFREE_ENV: 'sandbox' });

test('autopay is off unless CASHFREE_AUTOPAY=on', () => {
  assert.equal(cfg.autopay, false);
  assert.equal(B.billingConfig({ CASHFREE_AUTOPAY: 'on' }).autopay, true);
});

test('order request: price times months, 10-digit phone, return page with the order id', () => {
  const r = B.orderRequest({ id: 7, name: 'Iron Den', owner_name: 'Ravi', email: 'r@x.in', owner_phone: '919876543210' }, cfg, {
    appUrl: 'https://gym.example', orderId: 'gd7_abc', months: 3,
  });
  assert.equal(r.order_amount, 2097);
  assert.equal(r.order_currency, 'INR');
  assert.equal(r.customer_details.customer_phone, '9876543210');
  assert.equal(r.customer_details.customer_id, 'gym7');
  assert.equal(r.order_meta.return_url, 'https://gym.example/billing/paid?order_id=gd7_abc');
});

test('pay once: checkout, return page checks Cashfree, webhook credits once, locked gyms can still pay', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymo-'));
  const db = openDb(':memory:');
  let today = '2026-12-20';
  const orders = {};
  let made = 0;
  const cashfree = {
    createOrder: async (body) => { made += 1; orders[body.order_id] = { ...body, order_status: 'ACTIVE' }; return { payment_session_id: `sess_${made}`, order_status: 'ACTIVE' }; },
    getOrder: async (id) => orders[id],
    createSubscription: async () => { throw new Error('autopay is off'); },
    getSubscription: async () => ({}),
    cancelSubscription: async () => ({}),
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
  const csrfOf = async (url) => (await (await go(url)).text()).match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  const post = (url, fields) => go(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  const hook = (payload) => {
    const raw = JSON.stringify(payload);
    const ts = String(Date.now());
    return fetch(`${base}/webhooks/cashfree`, {
      method: 'POST', body: raw,
      headers: { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': crypto.createHmac('sha256', 'secret').update(ts + raw).digest('base64') },
    });
  };
  const gym = () => db.prepare('SELECT * FROM gyms').get();

  await post('/signup', { _csrf: await csrfOf('/signup'), gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email: 'ravi@x.in', password: 'secret123' });
  let page = await (await go('/billing')).text();
  assert.match(page, /Pay ₹699 for 1 month/);
  assert.match(page, /Pay ₹2,097 for 3 months/);
  assert.doesNotMatch(page, /Start subscription/, 'no autopay button while autopay is off');
  assert.equal((await post('/billing/start', { _csrf: await csrfOf('/billing') })).headers.get('location'), '/billing');

  // Start a 1-month payment.
  let res = await post('/billing/pay', { _csrf: await csrfOf('/billing'), months: '1' });
  page = await res.text();
  assert.match(page, /data-cf-session="sess_1"/);
  assert.match(page, /data-cf-kind="order"/);
  assert.match(res.headers.get('content-security-policy'), /https:\/\/sdk\.cashfree\.com/);
  const id1 = Object.keys(orders)[0];
  assert.equal(orders[id1].order_amount, 699);

  // Back from Cashfree before it is paid: nothing is credited.
  res = await go(`/billing/paid?order_id=${id1}`);
  assert.equal(res.headers.get('location'), '/billing');
  assert.equal(gym().paid_until, null);
  assert.match(await (await go('/billing')).text(), /has not confirmed this payment yet/);

  // Paid: the month starts after the trial (ends 3 Jan), so paid until 3 Feb. Return page and webhook both arrive; credited once.
  orders[id1].order_status = 'PAID';
  await go(`/billing/paid?order_id=${id1}`);
  assert.equal(gym().paid_until, '2027-02-03');
  assert.match(await (await go('/billing')).text(), /Payment received/);
  await hook({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: id1, order_amount: 699 }, payment: { cf_payment_id: 11, payment_status: 'SUCCESS', payment_amount: 699 } } });
  assert.equal(gym().paid_until, '2027-02-03', 'not credited twice');

  // A 3-month payment confirmed only by the webhook (owner closed the tab) adds 3 more months.
  await post('/billing/pay', { _csrf: await csrfOf('/billing'), months: '3' });
  const id2 = Object.keys(orders)[1];
  assert.equal(orders[id2].order_amount, 2097);
  res = await hook({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: id2, order_amount: 2097 }, payment: { cf_payment_id: 12, payment_status: 'SUCCESS', payment_amount: 2097 } } });
  assert.equal(res.status, 200);
  assert.equal(gym().paid_until, '2027-05-03');

  // Unsigned, underpaid, unknown or failed payments change nothing.
  res = await fetch(`${base}/webhooks/cashfree`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.equal(res.status, 401);
  await post('/billing/pay', { _csrf: await csrfOf('/billing'), months: '1' });
  const id3 = Object.keys(orders)[2];
  await hook({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: id3, order_amount: 699 }, payment: { cf_payment_id: 13, payment_status: 'SUCCESS', payment_amount: 1 } } });
  await hook({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'someone_else', order_amount: 699 }, payment: { cf_payment_id: 14, payment_status: 'SUCCESS', payment_amount: 699 } } });
  await hook({ type: 'PAYMENT_FAILED_WEBHOOK', data: { order: { order_id: id3, order_amount: 699 }, payment: { cf_payment_id: 15, payment_status: 'FAILED', payment_amount: 699 } } });
  assert.equal(gym().paid_until, '2027-05-03');
  assert.equal(db.prepare('SELECT status FROM billing_orders WHERE order_id = ?').get(id3).status, 'FAILED');

  // Locked out after the paid period and grace: only billing is open, and paying from there works.
  today = '2027-05-10';
  assert.equal((await go('/members')).headers.get('location'), '/billing');
  await post('/billing/pay', { _csrf: await csrfOf('/billing'), months: '1' });
  const id4 = Object.keys(orders)[3];
  orders[id4].order_status = 'PAID';
  await go(`/billing/paid?order_id=${id4}`);
  assert.equal(gym().paid_until, '2027-06-09', 'starts today when everything has run out');
  assert.equal((await go('/members')).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM billing_events WHERE type = 'ORDER_PAID'").get().c, 3);
});
