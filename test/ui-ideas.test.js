'use strict';
// Ideas from other Indian gym apps, built GymDesk's way: renewal windows on Home, the join QR poster,
// members not seen lately, and free days.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const M = require('../src/members');
const { renewalBuckets, defaultBucket, awayMembers } = require('../src/insights');

const quiet = { log() {}, error() {} };
const TODAY = '2026-12-20';

function start(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymui-'));
  const db = openDb(':memory:');
  const app = createApp({
    db, wa: createWhatsApp({}, { logger: quiet }), mailer: { live: false, send: async () => ({}) }, dataDir,
    sessionSecret: 's'.repeat(40), today: () => TODAY, logger: quiet, appUrl: 'https://gym.example',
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

const mem = (id, end, extra = {}) => ({
  id, name: `M${id}`, end_date: end, join_date: '2026-01-01', status: 'active', ...extra,
});

test('renewal windows: ended, today, 1-3, 4-7, 8-15 days; paused left out; opens on the most urgent', () => {
  const b = renewalBuckets([
    mem(1, '2026-12-19'), mem(2, '2026-10-01'), mem(3, TODAY), mem(4, '2026-12-23'), mem(5, '2026-12-21'),
    mem(6, '2026-12-27'), mem(7, '2027-01-04'), mem(8, '2027-01-05'), mem(9, '2026-12-22', { status: 'paused' }),
  ], TODAY);
  assert.deepEqual(b.ended.map((m) => m.id), [1, 2], 'most recently ended first');
  assert.deepEqual(b.today.map((m) => m.id), [3]);
  assert.deepEqual(b.d3.map((m) => m.id), [5, 4], 'soonest first');
  assert.deepEqual(b.d7.map((m) => m.id), [6]);
  assert.deepEqual(b.d15.map((m) => m.id), [7], '16 days out is not shown');
  assert.equal(defaultBucket(b), 'today');
  assert.equal(defaultBucket(renewalBuckets([mem(1, '2026-12-01'), mem(2, '2026-12-30')], TODAY)), 'ended');
  assert.equal(defaultBucket(renewalBuckets([], TODAY)), 'd3');
});

test('not seen: running plans with no check-in for 7+ days, only for gyms that use check-in', () => {
  const members = [mem(1, '2027-02-01'), mem(2, '2027-02-01'), mem(3, '2027-02-01', { join_date: '2026-12-18' }),
    mem(4, '2026-12-01'), mem(5, '2027-02-01', { status: 'paused' }), mem(6, '2027-02-01')];
  const last = new Map([[1, '2026-12-19'], [2, '2026-12-01']]);
  assert.equal(awayMembers(members, last, TODAY, false), null);
  const away = awayMembers(members, last, TODAY, true);
  assert.deepEqual(away.map((a) => [a.m.id, a.since]), [[6, 353], [2, 19]], 'longest away first; new, expired and paused skipped');
});

test('free days push the end date and keep the fee', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  db.prepare("INSERT INTO gyms (name, owner_name, owner_phone, email, password_hash) VALUES ('G', 'O', '919999999999', 'g@x.in', 'x')").run();
  const id = M.createMember(db, 1, {
    name: 'A', phone: '919800000001', join_date: '2026-12-01', plan_months: 1, fee: 800, end_date: '2026-12-31',
  });
  const m = M.getMember(db, 1, id);
  assert.equal(M.extendMember(db, m, 7), '2027-01-07');
  assert.equal(M.extendMember(db, m, 0), null);
  assert.equal(M.extendMember(db, m, 91), null);
  assert.equal(M.getMember(db, 1, id).fee, 800);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM payments WHERE member_id = ?').get(id).c, 1, 'only the joining fee');
});

test('home: renewal chips, member page free days, not-seen tab', async (t) => {
  const { db, client } = start(t);
  const c = client();
  await c.signup('r@x.in');
  const gymId = db.prepare('SELECT id FROM gyms').get().id;
  const plan = db.prepare('SELECT * FROM plans WHERE gym_id = ? AND months = 1').get(gymId);
  const add = (name, phone, end) => M.createMember(db, gymId, {
    name, phone, join_date: '2026-11-01', plan_id: plan.id, plan_months: 1, fee: 800, end_date: end,
  });
  const soon = add('Soon Sam', '919800000001', '2026-12-26');
  const ended = add('Ended Esha', '919800000002', '2026-12-10');
  const regular = add('Regular Raj', '919800000003', '2027-01-30');
  const away = add('Away Amit', '919800000004', '2027-01-30');

  let dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /Renewals/);
  assert.match(dash, /href="\/dashboard\?due=ended#renewals"/);
  assert.match(dash, /class="due-chip due-ended on"/, 'opens on Ended (nothing today or in 3 days)');
  assert.match(dash, /Ended Esha/);
  assert.doesNotMatch(dash, /Soon Sam/);
  dash = await (await c.go('/dashboard?due=d7')).text();
  assert.match(dash, /Soon Sam/);
  assert.match(dash, new RegExp(`action="/members/${soon}/renew"`));
  assert.doesNotMatch(dash, /come in 7\+ days/, 'no check-ins yet, so no not-seen card');
  assert.doesNotMatch(await (await c.go('/members')).text(), /state=away/);

  // The gym starts using check-in: Raj came yesterday, Amit 10 days ago.
  db.prepare('INSERT INTO checkins (gym_id, member_id, day) VALUES (?, ?, ?), (?, ?, ?)').run(gymId, regular, '2026-12-19', gymId, away, '2026-12-10');
  dash = await (await c.go('/dashboard')).text();
  assert.match(dash, /2 members haven.{1,6}t come in 7\+ days/, 'Amit, and Sam who never came');
  const list = await (await c.go('/members?state=away')).text();
  assert.match(list, /Away Amit/);
  assert.match(list, /Last visit 10 days ago/);
  assert.doesNotMatch(list, /Regular Raj/);
  assert.match(list, /https:\/\/wa\.me\/919800000004\?text=Hi%20Away%2C%20we%20haven/);

  const page = await (await c.go(`/members/${ended}`)).text();
  assert.match(page, /Add free days/);
  const token = page.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  assert.equal((await c.post(`/members/${ended}/extend`, { _csrf: token, days: '15' })).status, 302);
  assert.equal(M.getMember(db, gymId, ended).end_date, '2026-12-25');
  await c.post(`/members/${ended}/extend`, { _csrf: token, days: '500' });
  assert.equal(M.getMember(db, gymId, ended).end_date, '2026-12-25', 'out of range is refused');
});

test('join poster: QR link, public form, owner approves or removes, new link stops the old one', async (t) => {
  const { db, client } = start(t);
  const owner = client();
  await owner.signup('r@x.in');
  const gymId = db.prepare('SELECT id FROM gyms').get().id;

  const poster = await (await owner.go('/settings/poster')).text();
  const url = poster.match(/https:\/\/gym\.example\/join\/([A-Za-z0-9]+)/);
  assert.ok(url, 'poster shows the join link');
  assert.match(poster, /<svg[^>]*viewBox/, 'QR code drawn as SVG');
  assert.match(poster, /data-print/);
  const code = url[1];

  // A visitor (not logged in) opens the link.
  const visitor = client();
  let page = await (await visitor.go(`/join/${code}`)).text();
  assert.match(page, /Join Iron Den/);
  assert.doesNotMatch(page, /href="\/signup"/, 'no GymDesk sign-up buttons on a member\'s form');
  assert.equal((await visitor.go('/join/nope')).status, 404);
  const monthly = db.prepare('SELECT id FROM plans WHERE gym_id = ? AND months = 1').get(gymId).id;
  let token = page.match(/name="_csrf" value="([a-f0-9]+)"/)[1];
  let res = await visitor.post(`/join/${code}`, { _csrf: token, name: '', phone: '98' });
  assert.equal(res.status, 400);
  res = await visitor.post(`/join/${code}`, {
    _csrf: token, name: 'Neha Gupta', phone: '98111 22233', plan_id: String(monthly), note: 'Morning batch',
  });
  assert.match(await res.text(), /Thanks, Neha!/);
  // Sending again updates the same request instead of adding a second one.
  await visitor.post(`/join/${code}`, { _csrf: token, name: 'Neha G', phone: '9811122233' });
  // A bot filling the hidden field saves nothing.
  await visitor.post(`/join/${code}`, {
    _csrf: token, name: 'Bot', phone: '9800000099', website: 'spam',
  });
  assert.deepEqual(db.prepare('SELECT name, phone FROM join_requests').all().map((r) => ({ ...r })), [{ name: 'Neha G', phone: '919811122233' }]);

  // A current member's number gets the same thank-you and no request.
  M.createMember(db, gymId, {
    name: 'Old', phone: '919800000005', join_date: '2026-12-01', plan_months: 1, fee: 0, end_date: '2026-12-31',
  });
  res = await visitor.post(`/join/${code}`, { _csrf: token, name: 'Old', phone: '9800000005' });
  assert.match(await res.text(), /Thanks, Old!/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM join_requests').get().c, 1);

  // Owner sees it on Home and approves with a fee.
  assert.match(await (await owner.go('/dashboard')).text(), /1 person wants to join/);
  const reqs = await (await owner.go('/members/requests')).text();
  assert.match(reqs, /Neha G/);
  const rid = db.prepare('SELECT id FROM join_requests').get().id;
  token = reqs.match(/name="_csrf" value="([a-f0-9]+)"/)[1];

  const other = client();
  await other.signup('o@x.in', 'Other Gym');
  const ot = await other.csrf('/settings');
  assert.equal((await other.post(`/members/requests/${rid}/approve`, { _csrf: ot, plan_id: String(monthly) })).status, 404);

  res = await owner.post(`/members/requests/${rid}/approve`, { _csrf: token, plan_id: String(monthly), fee: '700' });
  assert.equal(res.status, 302);
  const m = db.prepare("SELECT * FROM members WHERE phone = '919811122233'").get();
  assert.equal(m.name, 'Neha G');
  assert.equal(m.end_date, '2027-01-19');
  assert.equal(db.prepare('SELECT amount FROM payments WHERE member_id = ?').get(m.id).amount, 700);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM join_requests').get().c, 0);

  // Dismiss.
  page = await (await visitor.go(`/join/${code}`)).text();
  await visitor.post(`/join/${code}`, { _csrf: page.match(/name="_csrf" value="([a-f0-9]+)"/)[1], name: 'Spam Sid', phone: '9800000077' });
  const rid2 = db.prepare('SELECT id FROM join_requests').get().id;
  await owner.post(`/members/requests/${rid2}/dismiss`, { _csrf: token });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM join_requests').get().c, 0);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM members WHERE name = 'Spam Sid'").get().c, 0);

  // New link: the old QR stops working.
  await owner.post('/settings/poster/new', { _csrf: token });
  assert.equal((await visitor.go(`/join/${code}`)).status, 404);
  const fresh = (await (await owner.go('/settings/poster')).text()).match(/https:\/\/gym\.example\/join\/([A-Za-z0-9]+)/)[1];
  assert.notEqual(fresh, code);
  assert.equal((await visitor.go(`/join/${fresh}`)).status, 200);
});
