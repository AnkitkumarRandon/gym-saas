'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const M = require('../src/members');
const { runReminders } = require('../src/reminders');
const { createWhatsApp } = require('../src/whatsapp');

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash) VALUES ('Iron Den', 'Ravi', '919999999999', 'a@b.in', 'x')").run();
  return db;
}
const quiet = { log() {}, error() {} };

test('pause then resume adds the paused days to the end date', () => {
  const db = setup();
  const id = M.createMember(db, 1, { name: 'Asha', phone: '919876543210', join_date: '2026-12-01', plan_months: 1, fee: 800 });
  let m = M.getMember(db, 1, id);
  assert.equal(m.end_date, '2026-12-31');
  assert.equal(M.pauseMember(db, m, '2026-12-10'), true);
  m = M.getMember(db, 1, id);
  assert.equal(M.memberState(m, '2026-12-20'), 'paused');
  assert.equal(M.resumeMember(db, m, '2026-12-20'), 10);
  m = M.getMember(db, 1, id);
  assert.equal(m.end_date, '2027-01-10');
  assert.equal(m.status, 'active');
});

test('renew continues from the end date, or from today once expired', () => {
  const db = setup();
  const id = M.createMember(db, 1, { name: 'Bala', phone: '919876543211', join_date: '2026-11-01', plan_months: 1, fee: 800 });
  let m = M.getMember(db, 1, id); // ends 2026-11-30
  assert.equal(M.renewMember(db, m, '2026-11-28'), '2026-12-31');
  m = M.getMember(db, 1, id);
  assert.equal(M.renewMember(db, m, '2027-02-10', { months: 3, amount: 2200 }), '2027-05-09');
  const paid = db.prepare('SELECT SUM(amount) s, COUNT(*) c FROM payments WHERE member_id = ?').get(id);
  assert.deepEqual([paid.s, paid.c], [3800, 3]);
});

test('check-in is once a day and blocked when expired', () => {
  const db = setup();
  const id = M.createMember(db, 1, { name: 'Chetan', phone: '919876543212', join_date: '2026-12-01', plan_months: 1 });
  const m = M.getMember(db, 1, id);
  assert.equal(M.checkIn(db, m, '2026-12-19'), 'ok');
  assert.equal(M.checkIn(db, m, '2026-12-19'), 'already');
  assert.equal(M.checkIn(db, m, '2027-01-05'), 'expired');
});

test('reminders go to member and owner 3 days before, once, and skip paused members', async () => {
  const db = setup();
  const due = M.createMember(db, 1, { name: 'Deepa', phone: '919876543213', join_date: '2026-11-22', plan_months: 1 }); // ends 12-21
  M.createMember(db, 1, { name: 'Esha', phone: '919876543214', join_date: '2026-12-15', plan_months: 1 }); // ends 01-14
  const pausedId = M.createMember(db, 1, { name: 'Farhan', phone: '919876543215', join_date: '2026-11-21', plan_months: 1 });
  M.pauseMember(db, M.getMember(db, 1, pausedId), '2026-12-01');

  const wa = createWhatsApp({ WHATSAPP_PROVIDER: 'dryrun' }, { logger: quiet });
  let s = await runReminders(db, wa, '2026-12-17'); // 4 days before: nothing
  assert.deepEqual(s, { members: 0, owners: 0 });
  s = await runReminders(db, wa, '2026-12-18'); // 3 days before
  assert.deepEqual(s, { members: 1, owners: 1 });
  s = await runReminders(db, wa, '2026-12-19'); // already reminded
  assert.deepEqual(s, { members: 0, owners: 0 });

  const msgs = db.prepare('SELECT * FROM messages ORDER BY id').all();
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].member_id, due);
  assert.match(msgs[0].body, /Deepa, your Iron Den membership ends in 3 days \(21 Dec 2026\)/);
  assert.equal(msgs[1].to_phone, '919999999999');
  assert.match(msgs[1].body, /Deepa \(21 Dec 2026, 3 days\)/);
  assert.ok(msgs.every((x) => x.status === 'dry_run'));

  // After renewing, the new end date gets its own reminder later.
  M.renewMember(db, M.getMember(db, 1, due), '2026-12-20');
  s = await runReminders(db, wa, '2027-01-18');
  assert.equal(s.members, 1); // Deepa's renewed plan ends 21 Jan; Esha's ended 14 Jan, so she is outside the window
});

test('cloud adapter sends a template when one is configured', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) }; };
  const wa = createWhatsApp({
    WHATSAPP_PROVIDER: 'cloud', WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_NUMBER_ID: '123', WHATSAPP_TEMPLATE_BROADCAST: 'gym_broadcast',
  }, { fetchImpl });
  const r = await wa.send({ to: '919876543210', kind: 'broadcast', text: 'x', params: ['Iron Den', 'Closed\nSunday'] });
  assert.deepEqual(r, { status: 'sent', id: 'wamid.1' });
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/123/messages');
  assert.equal(calls[0].body.template.name, 'gym_broadcast');
  assert.equal(calls[0].body.template.components[0].parameters[1].text, 'Closed | Sunday');
  const r2 = await wa.send({ to: '919876543210', kind: 'test', text: 'hello' });
  assert.equal(calls[1].body.type, 'text');
  assert.equal(r2.status, 'sent');
});
