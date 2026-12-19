'use strict';
// End-to-end: sign up, add a member with a big photo, pause/resume, check in, broadcast.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { createWhatsApp } = require('../src/whatsapp');
const { createMailer } = require('../src/mailer');

test('owner flow works end to end', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-'));
  const db = openDb(':memory:');
  const wa = createWhatsApp({ WHATSAPP_PROVIDER: 'dryrun' }, { logger: { log() {} } });
  let today = '2026-12-19';
  const mailer = createMailer({}, { logger: { log() {}, error() {} } });
  const app = createApp({
    db, wa, mailer, dataDir, sessionSecret: 'test', today: () => today, logger: { log() {}, error() {} },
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
  const post = async (url, fields) => go(url, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(),
  });

  // Sign up
  let csrf = await csrfOf('/signup');
  let res = await post('/signup', {
    _csrf: csrf, gym_name: 'Iron Den', city: 'Raebareli', owner_name: 'Ravi', owner_phone: '99999 99999', email: 'ravi@example.com', password: 'secret123',
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/dashboard');

  // A POST without the CSRF token is refused
  res = await post('/settings', { name: 'x' });
  assert.equal(res.status, 403);

  // Add a member with a large photo from a "phone camera"
  const big = await sharp({ create: { width: 3000, height: 4000, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg({ quality: 95 }).toBuffer();
  csrf = await csrfOf('/members/new');
  const plans = db.prepare('SELECT * FROM plans').all();
  const form = new FormData();
  form.set('name', 'Asha Verma');
  form.set('phone', '98765 43210');
  form.set('join_date', '2026-12-01');
  form.set('plan_id', String(plans.find((p) => p.months === 1).id));
  form.set('fee', '');
  form.set('photo', new Blob([big], { type: 'image/jpeg' }), 'IMG_001.jpg');
  res = await go(`/members?_csrf=${csrf}`, { method: 'POST', body: form });
  assert.equal(res.status, 302, await res.text());
  const m = db.prepare('SELECT * FROM members').get();
  assert.equal(m.phone, '919876543210');
  assert.equal(m.end_date, '2026-12-31');
  assert.equal(m.fee, 800);
  const stored = path.join(dataDir, 'photos', String(m.gym_id), m.photo);
  const meta = await sharp(stored).metadata();
  assert.equal(meta.format, 'webp');
  assert.ok(Math.max(meta.width, meta.height) <= 800);
  assert.ok(fs.statSync(stored).size < big.length / 5, 'photo is compressed');
  assert.deepEqual(fs.readdirSync(path.dirname(stored)), [m.photo], 'only the compressed copy is kept');

  // Photo is served to the owner, as WebP
  res = await go(`/photos/${m.id}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');

  // Pause on the 19th, resume on the 24th: 5 days added
  csrf = await csrfOf(`/members/${m.id}`);
  res = await post(`/members/${m.id}/pause`, { _csrf: csrf });
  assert.equal(db.prepare('SELECT status FROM members').get().status, 'paused');
  today = '2026-12-24';
  res = await post(`/members/${m.id}/resume`, { _csrf: csrf });
  assert.equal(db.prepare('SELECT end_date FROM members').get().end_date, '2027-01-05');

  // Check in
  res = await post(`/members/${m.id}/checkin`, { _csrf: csrf });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM checkins').get().c, 1);

  // Broadcast
  res = await post('/broadcast', { _csrf: csrf, message: 'Closed on Sunday.', audience: 'current' });
  assert.equal(res.headers.get('location'), '/messages');
  await new Promise((r) => { setTimeout(r, 50); });
  const msg = db.prepare("SELECT * FROM messages WHERE kind = 'broadcast'").get();
  assert.equal(msg.body, 'Iron Den: Closed on Sunday.');
  assert.equal(msg.status, 'dry_run');

  // Pages render
  for (const p of ['/dashboard', '/members', '/members?state=paused', `/members/${m.id}`, `/members/${m.id}/edit`, '/checkin', '/broadcast', '/messages', '/settings']) {
    res = await go(p);
    assert.equal(res.status, 200, p);
  }

  // Another gym cannot see this member or photo
  cookie = '';
  csrf = await csrfOf('/signup');
  await post('/signup', {
    _csrf: csrf, gym_name: 'Other', owner_name: 'Sam', owner_phone: '8888888888', email: 'sam@example.com', password: 'secret123',
  });
  assert.equal((await go(`/members/${m.id}`)).status, 404);
  assert.equal((await go(`/photos/${m.id}`)).status, 404);
});
