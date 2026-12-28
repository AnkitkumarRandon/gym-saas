'use strict';
// Member fees by UPI straight to the gym: UPI ID in Settings, pay page + QR, pay link in reminders, Mark paid.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { createMember } = require('../src/members');
const { runReminders } = require('../src/reminders');
const UPI = require('../src/upi');

const quiet = { log() {}, error() {} };

test('UPI IDs, links and the amount due', () => {
  assert.equal(UPI.isUpiId('irondengym@okicici'), true);
  assert.equal(UPI.isUpiId('9876543210@ybl'), true);
  assert.equal(UPI.isUpiId('no-at-sign'), false);
  assert.equal(UPI.isUpiId('a@b'), false);
  assert.equal(UPI.isUpiId('x y@ok icici'), false);
  assert.equal(UPI.cleanUpiId(' IronDen@OKICICI '), 'ironden@okicici');
  const link = UPI.upiLink({ upiId: 'ironden@okicici', payee: 'Iron Den & Co', amount: 800, note: 'Iron Den fee Ramesh' });
  assert.equal(link, 'upi://pay?pa=ironden%40okicici&pn=Iron%20Den%20%26%20Co&am=800.00&cu=INR&tn=Iron%20Den%20fee%20Ramesh');
  assert.doesNotMatch(UPI.upiLink({ upiId: 'a1@ok', payee: 'G', amount: 0, note: 'n' }), /am=/, 'no amount when the fee is 0');
});

test('full flow: save UPI ID, member pay page, reminder link, mark paid', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymupi-'));
  const db = openDb(':memory:');
  const clock = { today: '2026-12-28' };
  const wa = createWhatsApp({}, { logger: quiet });
  const app = createApp({
    db, wa, mailer: { live: false, send: async () => ({}) }, dataDir, sessionSecret: 's'.repeat(40),
    today: () => clock.today, logger: quiet, appUrl: 'https://gym.example',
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
  await post('/signup', { gym_name: 'Iron Den', owner_name: 'Ravi', owner_phone: '9999999999', email: 'ravi@x.in', password: 'secret123' }, '/signup');
  const gym = () => db.prepare('SELECT * FROM gyms').get();
  const monthly = db.prepare('SELECT * FROM plans WHERE gym_id = ? AND months = 1').get(gym().id);
  const id = createMember(db, gym().id, {
    name: 'Ramesh Kumar', phone: '919876500000', join_date: '2026-12-01', plan_id: monthly.id, plan_months: 1, fee: monthly.price,
  });
  const member = () => db.prepare('SELECT * FROM members WHERE id = ?').get(id);

  // No UPI ID yet: no pay box, no pay link.
  assert.doesNotMatch(await (await go(`/members/${id}`)).text(), /Mark paid by UPI/);
  // A wrong UPI ID is refused; a right one is saved (lower case).
  await post('/settings/upi', { upi_id: 'not a upi id' });
  assert.equal(gym().upi_id, null);
  await post('/settings/upi', { upi_id: ' IronDen@OKICICI ' });
  assert.equal(gym().upi_id, 'ironden@okicici');
  assert.match(await (await go('/settings')).text(), /value="ironden@okicici"/);

  // Member page: QR, the gym's UPI ID, a WhatsApp pay link and Mark paid.
  let page = await (await go(`/members/${id}`)).text();
  assert.match(page, /Pay by UPI · ₹800/);
  assert.match(page, /<svg[^>]*>/);
  assert.match(page, /ironden@okicici/);
  const token = member().pay_token;
  assert.match(token, /^[a-f0-9]{24}$/);
  assert.match(page, new RegExp(`wa\\.me/919876500000\\?text=[^"]*${encodeURIComponent(`https://gym.example/pay/${token}`)}`));
  assert.match(page, /Mark paid by UPI/);

  // The member's pay page needs no login and shows the gym's UPI link and QR, without owner menus.
  let res = await fetch(`${base}/pay/${token}`);
  page = await res.text();
  assert.equal(res.status, 200);
  assert.match(page, /Hi Ramesh/);
  assert.match(page, /href="upi:\/\/pay\?pa=ironden%40okicici&amp;pn=Iron%20Den&amp;am=800\.00&amp;cu=INR&amp;tn=Iron%20Den%20fee%20Ramesh%20Kumar"/);
  assert.match(page, /<svg/);
  assert.doesNotMatch(page, /class="tabbar"/);
  assert.doesNotMatch(page, /paid automatically|confirmed automatically/i);
  assert.equal((await fetch(`${base}/pay/${'0'.repeat(24)}`)).status, 404);

  // The renewal reminder (automatic and on Home) carries the pay link.
  await runReminders(db, wa, '2026-12-28', null, { appUrl: 'https://gym.example' });
  const msg = db.prepare("SELECT body FROM messages WHERE kind = 'reminder_member' ORDER BY id DESC").get();
  assert.match(msg.body, new RegExp(`Pay ₹800 by UPI here: https://gym.example/pay/${token}`));
  // The WhatsApp template gets the same pay line as its 5th parameter.
  const { payLine } = require('../src/reminders');
  assert.equal(payLine({ payUrl: 'https://gym.example/pay/x', payAmount: 800 }), 'Pay ₹800 by UPI here: https://gym.example/pay/x');
  assert.equal(payLine({}), 'Please renew at the front desk.');
  assert.match(await (await go('/dashboard')).text(), new RegExp(encodeURIComponent(`https://gym.example/pay/${token}`)));

  // Mark paid by UPI renews the plan and records the payment as UPI.
  await post(`/members/${id}/renew`, { plan_id: String(monthly.id), method: 'upi' }, `/members/${id}`);
  assert.equal(member().end_date, '2027-01-31');
  const pay = db.prepare('SELECT * FROM payments WHERE member_id = ? ORDER BY id DESC').get(id);
  assert.equal(pay.note, 'UPI');
  assert.equal(pay.amount, 800);

  // Removing the UPI ID turns the pay page and links off.
  await post('/settings/upi', { upi_id: '' });
  assert.equal(gym().upi_id, null);
  assert.equal((await fetch(`${base}/pay/${token}`)).status, 404);
});
