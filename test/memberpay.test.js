'use strict';
// Member fee autopay through each gym's own Cashfree account.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { createMember } = require('../src/members');
const { runReminders } = require('../src/reminders');
const MP = require('../src/memberpay');

const quiet = { log() {}, error() {} };
const KEY = 'k'.repeat(64);
const mpCfg = MP.memberPayConfig({ MEMBER_PAY_KEY: KEY });
const GYM_SECRET = 'gym-own-secret';

test('feature is off without MEMBER_PAY_KEY; secrets are encrypted and need the right key', () => {
  assert.equal(MP.memberPayConfig({}).enabled, false);
  assert.equal(MP.memberPayConfig({ MEMBER_PAY_KEY: 'short' }).enabled, false);
  const enc = MP.encryptSecret(mpCfg, 'cfsk_ma_test_123');
  assert.ok(!enc.includes('cfsk_ma_test_123'));
  assert.equal(MP.decryptSecret(mpCfg, enc), 'cfsk_ma_test_123');
  assert.equal(MP.decryptSecret(MP.memberPayConfig({ MEMBER_PAY_KEY: 'x'.repeat(64) }), enc), null);
  const gym = { cf_app_id: 'app', cf_secret_enc: enc, cf_env: 'production', member_pay_on: 1 };
  assert.equal(MP.ready(mpCfg, gym), true);
  assert.equal(MP.gymCashfreeCfg(mpCfg, gym).apiBase, 'https://api.cashfree.com/pg');
  assert.equal(MP.gymCashfreeCfg(mpCfg, { ...gym, cf_env: 'sandbox' }).apiBase, 'https://sandbox.cashfree.com/pg');
});

test('subscription request: plan every N months, first charge the day after the plan ends', () => {
  const gym = { id: 3, name: 'Iron Den', email: 'owner@x.in' };
  const m = { id: 9, name: 'Ramesh', phone: '919876543210', end_date: '2027-01-10' };
  const r = MP.subscriptionRequest(gym, m, {
    amount: 2200, months: 3, email: '', appUrl: 'https://gym.example', subscriptionId: 'm9-x', token: 'a'.repeat(32), today: '2026-12-24',
  });
  assert.equal(r.plan_details.plan_amount, 2200);
  assert.equal(r.plan_details.plan_max_amount, 2200);
  assert.equal(r.plan_details.plan_intervals, 3);
  assert.equal(r.plan_details.plan_interval_type, 'MONTH');
  assert.equal(r.customer_details.customer_phone, '9876543210');
  assert.equal(r.customer_details.customer_email, 'owner@x.in', 'gym email when the member has none');
  assert.equal(r.subscription_first_charge_time, '2027-01-11T10:00:00+05:30');
  assert.equal(r.subscription_meta.return_url, `https://gym.example/pay/${'a'.repeat(32)}/return`);
  // Already expired: first charge tomorrow, never in the past.
  assert.equal(MP.firstChargeDate({ end_date: '2026-11-01' }, '2026-12-24'), '2026-12-25');
});

function fakeCashfree() {
  const state = { status: 'INITIALIZED', payments: [], calls: [] };
  const make = (gym) => {
    if (!gym || !gym.cf_app_id) return null;
    return {
      createSubscription: async (body) => { state.calls.push(['create', gym.id, body]); return { subscription_session_id: 'sess_1', subscription_status: 'INITIALIZED' }; },
      getSubscription: async (id) => {
        state.calls.push(['get', gym.id, id]);
        if (gym.cf_app_id === 'bad') { const e = new Error('auth failed'); e.status = 401; throw e; }
        if (id === 'gymdesk-key-check') { const e = new Error('not found'); e.status = 404; throw e; }
        return { subscription_id: id, subscription_status: state.status };
      },
      getPayments: async (id) => { state.calls.push(['payments', gym.id, id]); return state.payments; },
      cancelSubscription: async (id) => { state.calls.push(['cancel', gym.id, id]); return {}; },
    };
  };
  return { state, make };
}

async function setup(t, { memberPayCfg = mpCfg } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymmp-'));
  const db = openDb(':memory:');
  const clock = { today: '2026-12-24' };
  const cf = fakeCashfree();
  const wa = createWhatsApp({}, { logger: quiet });
  const app = createApp({
    db, wa, mailer: { live: false, send: async () => ({}) }, dataDir, sessionSecret: 's'.repeat(40),
    today: () => clock.today, logger: quiet, appUrl: 'https://gym.example', memberPayCfg, memberCashfree: cf.make,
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
  const post = async (url, fields, from = '/settings') => go(url, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: await csrfOf(from), ...fields }).toString(),
  });
  const hook = (gymId, payload, secret = GYM_SECRET) => {
    const raw = JSON.stringify(payload);
    const ts = String(Date.now());
    return fetch(`${base}/webhooks/cashfree/members/${gymId}`, {
      method: 'POST', body: raw,
      headers: { 'content-type': 'application/json', 'x-webhook-timestamp': ts, 'x-webhook-signature': crypto.createHmac('sha256', secret).update(ts + raw).digest('base64') },
    });
  };
  await post('/signup', { gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email: 'ravi@x.in', password: 'secret123' }, '/signup');
  const gym = () => db.prepare('SELECT * FROM gyms').get();
  return {
    db, base, go, post, hook, gym, cf, clock, wa, csrfOf,
  };
}

test('full flow: link Cashfree, make a member link, member approves, charges renew once, failures show', async (t) => {
  const {
    db, base, go, post, hook, gym, cf, clock, wa,
  } = await setup(t);
  const g = gym();
  const memberId = createMember(db, g.id, {
    name: 'Ramesh Kumar', phone: '919876500000', join_date: '2026-12-01', plan_months: 1, fee: 800,
  });
  const member = () => db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
  assert.equal(member().end_date, '2026-12-31');

  // Settings: section shows, but nothing on the member page until Cashfree is linked.
  assert.match(await (await go('/settings')).text(), /Member autopay[\s\S]*Not set up/);
  assert.doesNotMatch(await (await go(`/members/${memberId}`)).text(), /Set up autopay/);

  // Keys Cashfree refuses are not saved.
  let res = await post('/settings/autopay', { cf_app_id: 'bad', cf_secret: 'nope', cf_env: 'sandbox', member_pay_on: '1' });
  assert.equal(gym().cf_app_id, null);
  // Good keys: saved encrypted, switched on, webhook address shown.
  res = await post('/settings/autopay', { cf_app_id: 'TEST123', cf_secret: GYM_SECRET, cf_env: 'sandbox', member_pay_on: '1' });
  assert.equal(res.status, 302);
  assert.equal(gym().cf_app_id, 'TEST123');
  assert.equal(gym().member_pay_on, 1);
  assert.ok(!gym().cf_secret_enc.includes(GYM_SECRET));
  assert.equal(MP.decryptSecret(mpCfg, gym().cf_secret_enc), GYM_SECRET);
  const settings = await (await go('/settings')).text();
  assert.match(settings, new RegExp(`https://gym.example/webhooks/cashfree/members/${g.id}`));
  assert.ok(!settings.includes(GYM_SECRET), 'the secret is never shown back');

  // Owner makes the autopay link for the quarterly plan.
  const quarterly = db.prepare("SELECT * FROM plans WHERE gym_id = ? AND months = 3").get(g.id);
  let page = await (await go(`/members/${memberId}`)).text();
  assert.match(page, /Set up autopay/);
  assert.match(page, /First charge on 1 Jan 2027/);
  res = await post(`/members/${memberId}/autopay`, { plan_id: String(quarterly.id), email: '' }, `/members/${memberId}`);
  const create = cf.state.calls.find((c) => c[0] === 'create');
  assert.equal(create[2].plan_details.plan_amount, quarterly.price);
  assert.equal(create[2].plan_details.plan_intervals, 3);
  const sub = () => db.prepare('SELECT * FROM member_subs WHERE member_id = ?').get(memberId);
  assert.equal(sub().status, 'INITIALIZED');
  assert.equal(sub().first_charge, '2027-01-01');
  page = await (await go(`/members/${memberId}`)).text();
  assert.match(page, /Autopay: waiting for Ramesh Kumar/);
  assert.match(page, new RegExp(`wa\\.me/919876500000\\?text=[^"]*${sub().link_token}`));
  // A second link is refused while one is open.
  await post(`/members/${memberId}/autopay`, { plan_id: String(quarterly.id) }, `/members/${memberId}`);
  assert.equal(cf.state.calls.filter((c) => c[0] === 'create').length, 1);
  // Pausing is blocked while autopay runs.
  await post(`/members/${memberId}/pause`, {}, `/members/${memberId}`);
  assert.equal(member().status, 'active');

  // The member opens the link with no login: checkout is allowed on this page only.
  res = await fetch(`${base}/pay/${sub().link_token}`);
  page = await res.text();
  assert.equal(res.status, 200);
  assert.match(page, /Hi Ramesh/);
  assert.match(page, /data-cf-session="sess_1"/);
  assert.match(page, /data-cf-mode="sandbox"/);
  assert.match(res.headers.get('content-security-policy'), /sdk\.cashfree\.com/);
  assert.doesNotMatch(page, /class="tabbar"/, 'no owner menus');
  assert.equal((await fetch(`${base}/pay/${'0'.repeat(32)}`)).status, 404);

  // Cashfree sends the member back; we ask Cashfree (no trust in what is posted).
  cf.state.status = 'ACTIVE';
  res = await fetch(`${base}/pay/${sub().link_token}/return`, { method: 'POST', redirect: 'manual', body: 'x=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.status, 303);
  assert.equal(sub().status, 'ACTIVE');
  assert.match(await (await fetch(`${base}/pay/${sub().link_token}`)).text(), /Autopay is on/);

  // Webhooks: wrong secret refused; ₹1 authorisation ignored; the real charge renews 3 months, once.
  const charge = {
    type: 'SUBSCRIPTION_PAYMENT_SUCCESS',
    data: {
      subscription_id: sub().sub_id, payment_type: 'CHARGE', payment_status: 'SUCCESS', payment_amount: quarterly.price, cf_payment_id: 'pay_1',
    },
  };
  assert.equal((await hook(g.id, charge, 'some-other-secret')).status, 401);
  await hook(g.id, { type: 'SUBSCRIPTION_PAYMENT_SUCCESS', data: { subscription_id: sub().sub_id, payment_type: 'AUTH', payment_amount: 1, cf_payment_id: 'auth_1' } });
  assert.equal(member().end_date, '2026-12-31');
  clock.today = '2027-01-01';
  assert.equal((await hook(g.id, charge)).status, 200);
  await hook(g.id, charge);
  assert.equal(member().end_date, '2027-03-31');
  const pays = db.prepare("SELECT * FROM payments WHERE member_id = ? AND note = 'Autopay'").all(memberId);
  assert.equal(pays.length, 1);
  assert.equal(pays[0].amount, quarterly.price);

  // Members on working autopay get no "please renew" WhatsApp, and aren't money to chase.
  clock.today = '2027-03-29';
  const sentBefore = db.prepare("SELECT COUNT(*) c FROM messages WHERE kind = 'reminder_member'").get().c;
  await runReminders(db, wa, '2027-03-29');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM messages WHERE kind = 'reminder_member'").get().c, sentBefore);
  let home = await (await go('/dashboard')).text();
  assert.doesNotMatch(home, /Autopay failed/);
  assert.match(home, /dues none/);

  // A failed charge shows on Home and on the member page.
  clock.today = '2027-04-01';
  await hook(g.id, {
    type: 'SUBSCRIPTION_PAYMENT_FAILED',
    data: {
      subscription_id: sub().sub_id, payment_type: 'CHARGE', payment_status: 'FAILED', cf_payment_id: 'pay_2', failure_details: { failure_reason: 'Insufficient funds' },
    },
  });
  assert.equal(sub().failed_on, '2027-04-01');
  home = await (await go('/dashboard')).text();
  assert.match(home, /Autopay failed[\s\S]*Ramesh Kumar[\s\S]*Insufficient funds/);
  assert.match(await (await go(`/members/${memberId}`)).text(), /last charge failed/);

  // Daily backup check: a retry that went through (webhook missed) still renews, once.
  clock.today = '2027-04-03';
  cf.state.payments = [
    { payment_type: 'AUTH', payment_status: 'SUCCESS', payment_amount: 1, cf_payment_id: 'auth_1', payment_initiated_date: '2026-12-24T10:00:00+0530' },
    { payment_type: 'CHARGE', payment_status: 'SUCCESS', payment_amount: quarterly.price, cf_payment_id: 'pay_1', payment_initiated_date: '2027-01-01T10:00:00+0530' },
    { payment_type: 'CHARGE', payment_status: 'FAILED', payment_amount: quarterly.price, cf_payment_id: 'pay_2', payment_initiated_date: '2027-04-01T10:00:00+0530' },
    { payment_type: 'CHARGE', payment_status: 'SUCCESS', payment_amount: quarterly.price, cf_payment_id: 'pay_3', payment_initiated_date: '2027-04-02T10:00:00+0530' },
  ];
  let r = await MP.syncAll(db, mpCfg, { today: '2027-04-03', makeClient: cf.make, logger: quiet });
  assert.deepEqual(r, { checked: 1, renewed: 1, failed: 0 });
  assert.equal(member().end_date, '2027-06-30');
  assert.equal(sub().failed_on, null);
  r = await MP.syncAll(db, mpCfg, { today: '2027-04-04', makeClient: cf.make, logger: quiet });
  assert.equal(r.renewed, 0, 'nothing twice');

  // Unlinking is refused while a member's autopay runs; stopping it cancels at Cashfree.
  await post('/settings/autopay/unlink', {});
  assert.equal(gym().cf_app_id, 'TEST123');
  await post(`/members/${memberId}/autopay/cancel`, {}, `/members/${memberId}`);
  assert.deepEqual(cf.state.calls.at(-1), ['cancel', g.id, sub().sub_id]);
  assert.equal(sub().status, 'CANCELLED');
  await post('/settings/autopay/unlink', {});
  assert.equal(gym().cf_app_id, null);
  assert.equal(gym().member_pay_on, 0);
});

test('deleting a member with autopay stops the mandate first', async (t) => {
  const {
    db, post, gym, cf,
  } = await setup(t);
  await post('/settings/autopay', { cf_app_id: 'TEST123', cf_secret: GYM_SECRET, cf_env: 'sandbox', member_pay_on: '1' });
  const id = createMember(db, gym().id, {
    name: 'Sita', phone: '919876511111', join_date: '2026-12-10', plan_months: 1, fee: 800,
  });
  await post(`/members/${id}/autopay`, {}, `/members/${id}`);
  const sid = db.prepare('SELECT sub_id FROM member_subs WHERE member_id = ?').get(id).sub_id;
  await post(`/members/${id}/delete`, {}, `/members/${id}`);
  assert.deepEqual(cf.state.calls.at(-1), ['cancel', gym().id, sid]);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM members').get().c, 0);
  assert.equal(db.prepare('SELECT status FROM member_subs WHERE sub_id = ?').get(sid).status, 'CANCELLED');
});

test('without MEMBER_PAY_KEY nothing about member autopay shows or answers', async (t) => {
  const { go, base, gym } = await setup(t, { memberPayCfg: MP.memberPayConfig({}) });
  assert.doesNotMatch(await (await go('/settings')).text(), /Member autopay/);
  assert.equal((await fetch(`${base}/pay/${'a'.repeat(32)}`)).status, 404);
  assert.equal((await fetch(`${base}/webhooks/cashfree/members/${gym().id}`, { method: 'POST', body: '{}' })).status, 404);
});
