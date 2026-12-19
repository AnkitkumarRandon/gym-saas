'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const multer = require('multer');
const bcrypt = require('bcryptjs');

const { DEFAULT_PLANS, tx } = require('./db');
const {
  todayIST, normalizePhone, isDate, planEnd, html, fmtDate,
} = require('./util');
const {
  memberState, createMember, getMember, pauseMember, resumeMember, renewMember, checkIn,
} = require('./members');
const { savePhoto, photoPath, deletePhoto } = require('./photos');
const { sendAndLog } = require('./whatsapp');
const V = require('./views');

/**
 * @param {object} deps
 * @param {import('node:sqlite').DatabaseSync} deps.db
 * @param {object} deps.wa        WhatsApp adapter from createWhatsApp()
 * @param {string} deps.dataDir   where photos are stored
 * @param {string} deps.sessionSecret
 * @param {boolean} [deps.cookieSecure]
 * @param {() => string} [deps.today]  injectable clock for tests
 */
function createApp({
  db, wa, dataDir, sessionSecret, cookieSecure = false, trustProxy = false, today = todayIST,
}) {
  const app = express();
  if (trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'same-origin');
    next();
  });
  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieSession({
    name: 'gymdesk', keys: [sessionSecret], httpOnly: true, sameSite: 'lax', secure: cookieSecure,
    maxAge: 30 * 24 * 3600 * 1000,
  }));

  // CSRF: a random token per session, required on every POST (form field, or ?_csrf= for photo uploads).
  app.use((req, res, next) => {
    if (!req.session.csrf) req.session.csrf = crypto.randomBytes(18).toString('hex');
    if (req.method === 'POST') {
      const sent = (req.body && req.body._csrf) || req.query._csrf;
      if (!sent || sent !== req.session.csrf) return res.status(403).send('This form expired. Go back, reload the page and try again.');
    }
    return next();
  });

  // Load the logged-in gym.
  app.use((req, res, next) => {
    req.gym = req.session.gymId ? db.prepare('SELECT * FROM gyms WHERE id = ?').get(req.session.gymId) : null;
    if (req.session.gymId && !req.gym) req.session.gymId = null;
    next();
  });

  function render(req, res, title, body, status = 200) {
    const flash = req.session.flash;
    req.session.flash = null;
    res.status(status).type('html').send(String(V.layout({
      title, gym: req.gym, csrf: req.session.csrf, flash, body, waLive: wa.live,
    })));
  }
  function flash(req, text, type = 'ok') { req.session.flash = { text, type }; }
  function auth(req, res, next) {
    if (!req.gym) return res.redirect('/login');
    return next();
  }
  const plansOf = (gymId) => db.prepare('SELECT * FROM plans WHERE gym_id = ? AND active = 1 ORDER BY months, price').all(gymId);
  const memberOr404 = (req, res) => {
    const m = getMember(db, req.gym.id, req.params.id);
    if (!m) render(req, res, 'Not found', V.notFound(), 404);
    return m;
  };

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
  }).single('photo');
  const withUpload = (req, res, next) => upload(req, res, (err) => {
    if (err) {
      flash(req, err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too big (12 MB max).' : 'The photo could not be uploaded.', 'error');
      return res.redirect(req.get('Referer') || '/members');
    }
    return next();
  });

  // ---------- public ----------
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/', (req, res) => (req.gym ? res.redirect('/dashboard') : render(req, res, '', V.landing())));

  app.get('/signup', (req, res) => render(req, res, 'Create your gym', V.signupPage({ csrf: req.session.csrf })));

  app.post('/signup', async (req, res) => {
    const b = req.body;
    const values = {
      gym_name: (b.gym_name || '').trim(), city: (b.city || '').trim(), owner_name: (b.owner_name || '').trim(),
      owner_phone: b.owner_phone || '', email: (b.email || '').trim().toLowerCase(),
    };
    const phone = normalizePhone(values.owner_phone);
    let error = null;
    if (!values.gym_name || !values.owner_name) error = 'Please fill in the gym name and your name.';
    else if (!phone) error = 'Please enter a valid 10-digit Indian mobile number.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) error = 'Please enter a valid email.';
    else if ((b.password || '').length < 8) error = 'The password needs at least 8 characters.';
    else if (db.prepare('SELECT 1 FROM gyms WHERE email = ?').get(values.email)) error = 'An account with this email already exists. Try logging in.';
    if (error) return render(req, res, 'Create your gym', V.signupPage({ csrf: req.session.csrf, values, error }), 400);

    const hash = await bcrypt.hash(b.password, 10);
    const gymId = tx(db, () => {
      const r = db.prepare('INSERT INTO gyms (name, city, owner_name, owner_phone, email, password_hash) VALUES (?, ?, ?, ?, ?, ?)')
        .run(values.gym_name, values.city, values.owner_name, phone, values.email, hash);
      const id = Number(r.lastInsertRowid);
      const ins = db.prepare('INSERT INTO plans (gym_id, name, months, price) VALUES (?, ?, ?, ?)');
      DEFAULT_PLANS.forEach((p) => ins.run(id, p.name, p.months, p.price));
      return id;
    });
    req.session.gymId = gymId;
    flash(req, 'Your gym is ready. Check the plan prices in Settings, then add your first member.');
    return res.redirect('/dashboard');
  });

  const loginTries = new Map();
  app.get('/login', (req, res) => render(req, res, 'Log in', V.loginPage({ csrf: req.session.csrf })));
  app.post('/login', async (req, res) => {
    const key = req.ip;
    const now = Date.now();
    const t = (loginTries.get(key) || []).filter((x) => now - x < 15 * 60 * 1000);
    if (t.length >= 10) {
      return render(req, res, 'Log in', V.loginPage({ csrf: req.session.csrf, error: 'Too many tries. Please wait 15 minutes.' }), 429);
    }
    const email = (req.body.email || '').trim().toLowerCase();
    const gym = db.prepare('SELECT * FROM gyms WHERE email = ?').get(email);
    const ok = gym && await bcrypt.compare(req.body.password || '', gym.password_hash);
    if (!ok) {
      t.push(now);
      loginTries.set(key, t);
      return render(req, res, 'Log in', V.loginPage({ csrf: req.session.csrf, email, error: 'Wrong email or password.' }), 401);
    }
    loginTries.delete(key);
    req.session.gymId = gym.id;
    return res.redirect('/dashboard');
  });

  app.post('/logout', (req, res) => {
    req.session = null;
    res.redirect('/');
  });

  // ---------- owner area ----------
  app.get('/dashboard', auth, (req, res) => {
    const gym = req.gym;
    const t = today();
    const all = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY end_date').all(gym.id);
    const stats = { active: 0, ending: 0, expired: 0, paused: 0 };
    const ending = [];
    const expired = [];
    for (const m of all) {
      const st = memberState(m, t, gym.reminder_days);
      stats[st] += 1;
      if (st === 'ending') ending.push(m);
      if (st === 'expired') expired.push(m);
    }
    stats.active += stats.ending; // "Active" counts everyone whose plan is running
    stats.collected = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE gym_id = ? AND substr(paid_on, 1, 7) = ?')
      .get(gym.id, t.slice(0, 7)).s;
    const checkedIn = db.prepare('SELECT COUNT(*) AS c FROM checkins WHERE gym_id = ? AND day = ?').get(gym.id, t).c;
    render(req, res, 'Home', V.dashboard({
      gym, today: t, stats, ending, expired: expired.reverse().slice(0, 20), checkedIn, csrf: req.session.csrf,
    }));
  });

  app.get('/members', auth, (req, res) => {
    const gym = req.gym;
    const t = today();
    const state = ['all', 'active', 'ending', 'expired', 'paused'].includes(req.query.state) ? req.query.state : 'all';
    const q = String(req.query.q || '').trim().slice(0, 60);
    let all = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(gym.id);
    if (q) {
      const digits = q.replace(/\D/g, '');
      all = all.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()) || (digits.length >= 3 && m.phone.includes(digits)));
    }
    const counts = {
      all: all.length, active: 0, ending: 0, expired: 0, paused: 0,
    };
    const withState = all.map((m) => {
      const st = memberState(m, t, gym.reminder_days);
      counts[st] += 1;
      return [m, st];
    });
    counts.active += counts.ending;
    const members = withState.filter(([, st]) => state === 'all' || st === state || (state === 'active' && st === 'ending')).map(([m]) => m);
    render(req, res, 'Members', V.membersPage({
      gym, members, today: t, state, q, counts, csrf: req.session.csrf,
    }));
  });

  app.get('/members/new', auth, (req, res) => {
    render(req, res, 'Add member', V.memberForm({ csrf: req.session.csrf, plans: plansOf(req.gym.id), today: today() }));
  });

  app.post('/members', auth, withUpload, async (req, res) => {
    const gym = req.gym;
    const b = req.body;
    const plans = plansOf(gym.id);
    const plan = plans.find((p) => String(p.id) === String(b.plan_id));
    const phone = normalizePhone(b.phone);
    const name = (b.name || '').trim();
    const values = {
      name, phone_raw: b.phone, join_date: b.join_date, plan_id: b.plan_id, fee_raw: b.fee, notes: b.notes,
    };
    let error = null;
    if (!name) error = 'Please enter the member\'s name.';
    else if (!phone) error = 'Please enter a valid 10-digit Indian mobile number.';
    else if (!isDate(b.join_date)) error = 'Please pick the joining date.';
    else if (!plan) error = 'Please pick a plan.';
    else if (db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ?').get(gym.id, phone)) error = 'A member with this number already exists.';
    if (error) {
      return render(req, res, 'Add member', V.memberForm({
        csrf: req.session.csrf, plans, values, error, today: today(),
      }), 400);
    }

    let photo = null;
    if (req.file) {
      try {
        photo = await savePhoto(dataDir, gym.id, req.file.buffer);
      } catch {
        return render(req, res, 'Add member', V.memberForm({
          csrf: req.session.csrf, plans, values, error: 'That file is not a photo we can read. Try another one.', today: today(),
        }), 400);
      }
    }
    const fee = b.fee === '' || b.fee === undefined ? plan.price : Math.max(0, Math.round(Number(b.fee) || 0));
    const id = createMember(db, gym.id, {
      name, phone, photo, join_date: b.join_date, plan_id: plan.id, plan_months: plan.months, fee,
      end_date: planEnd(b.join_date, plan.months), notes: (b.notes || '').trim().slice(0, 500),
    });
    flash(req, `${name} added.`);
    return res.redirect(`/members/${id}`);
  });

  app.get('/members/:id', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const payments = db.prepare('SELECT * FROM payments WHERE member_id = ? ORDER BY paid_on DESC, id DESC').all(m.id);
    const checkins = db.prepare('SELECT day FROM checkins WHERE member_id = ? ORDER BY day DESC LIMIT 10').all(m.id);
    render(req, res, m.name, V.memberPage({
      gym: req.gym, m, today: today(), csrf: req.session.csrf, payments, plans: plansOf(req.gym.id), checkins,
    }));
  });

  app.get('/members/:id/edit', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    render(req, res, `Edit ${m.name}`, V.memberForm({
      csrf: req.session.csrf, plans: plansOf(req.gym.id), member: m, today: today(),
    }));
  });

  app.post('/members/:id/edit', auth, withUpload, async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const b = req.body;
    const name = (b.name || '').trim();
    const phone = normalizePhone(b.phone);
    let error = null;
    if (!name) error = 'Please enter the member\'s name.';
    else if (!phone) error = 'Please enter a valid 10-digit Indian mobile number.';
    else if (!isDate(b.end_date)) error = 'Please pick the valid-till date.';
    else if (db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ? AND id != ?').get(req.gym.id, phone, m.id)) error = 'Another member already has this number.';
    if (error) {
      return render(req, res, `Edit ${m.name}`, V.memberForm({
        csrf: req.session.csrf, plans: plansOf(req.gym.id), member: m, values: { name, phone_raw: b.phone, notes: b.notes }, error, today: today(),
      }), 400);
    }
    let photo = m.photo;
    if (req.file) {
      try {
        photo = await savePhoto(dataDir, req.gym.id, req.file.buffer);
        if (m.photo) deletePhoto(dataDir, req.gym.id, m.photo);
      } catch {
        flash(req, 'That file is not a photo we can read, so the old photo was kept.', 'error');
      }
    }
    db.prepare('UPDATE members SET name = ?, phone = ?, end_date = ?, notes = ?, photo = ? WHERE id = ?')
      .run(name, phone, b.end_date, (b.notes || '').trim().slice(0, 500), photo, m.id);
    if (!req.session.flash) flash(req, 'Saved.');
    return res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/delete', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    db.prepare('DELETE FROM members WHERE id = ?').run(m.id);
    if (m.photo) deletePhoto(dataDir, req.gym.id, m.photo);
    flash(req, `${m.name} deleted.`);
    res.redirect('/members');
  });

  app.post('/members/:id/pause', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    if (pauseMember(db, m, today())) flash(req, `${m.name}'s membership is paused. Their days are saved until you resume it.`);
    res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/resume', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const days = resumeMember(db, m, today());
    if (days !== null) flash(req, `${m.name}'s membership is running again. ${days} paused day${days === 1 ? ' was' : 's were'} added to the end date.`);
    res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/renew', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    if (m.status === 'paused') {
      flash(req, 'Resume the membership before renewing it.', 'error');
      return res.redirect(`/members/${m.id}`);
    }
    const plan = plansOf(req.gym.id).find((p) => String(p.id) === String(req.body.plan_id));
    const months = plan ? plan.months : m.plan_months;
    const amount = req.body.amount === '' || req.body.amount === undefined
      ? (plan ? plan.price : m.fee) : Math.max(0, Math.round(Number(req.body.amount) || 0));
    const end = renewMember(db, m, today(), { months, amount, planId: plan && plan.id });
    flash(req, `Renewed. Valid till ${fmtDate(end)}.`);
    return res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/checkin', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const r = checkIn(db, m, today());
    const msg = {
      ok: `${m.name} checked in.`, already: `${m.name} already checked in today.`,
      expired: `${m.name}'s membership has expired. Renew it first.`, paused: `${m.name}'s membership is paused.`,
    }[r];
    flash(req, msg, r === 'ok' || r === 'already' ? 'ok' : 'error');
    res.redirect(req.query.back === 'checkin' ? '/checkin' : `/members/${m.id}`);
  });

  app.get('/checkin', auth, (req, res) => {
    const t = today();
    const q = String(req.query.q || '').trim().slice(0, 60);
    let members = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(req.gym.id);
    if (q) {
      const digits = q.replace(/\D/g, '');
      members = members.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()) || (digits.length >= 3 && m.phone.includes(digits)));
    }
    const done = new Set(db.prepare('SELECT member_id FROM checkins WHERE gym_id = ? AND day = ?').all(req.gym.id, t).map((r) => r.member_id));
    render(req, res, 'Check-in', V.checkinPage({
      members: members.slice(0, 100), today: t, csrf: req.session.csrf, q, done,
    }));
  });

  // Photos are only served to the owner of the gym the member belongs to.
  app.get('/photos/:id', auth, (req, res) => {
    const m = getMember(db, req.gym.id, req.params.id);
    const p = m && photoPath(dataDir, req.gym.id, m.photo);
    if (!p || !fs.existsSync(p)) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=604800');
    return res.type('image/webp').sendFile(p);
  });

  // ---------- WhatsApp ----------
  function audience(gymId, kind, t, days) {
    const all = db.prepare('SELECT * FROM members WHERE gym_id = ?').all(gymId);
    if (kind === 'all') return all;
    if (kind === 'expired') return all.filter((m) => memberState(m, t, days) === 'expired');
    return all.filter((m) => ['active', 'ending'].includes(memberState(m, t, days)));
  }

  app.get('/broadcast', auth, (req, res) => {
    const t = today();
    const counts = {
      current: audience(req.gym.id, 'current', t, req.gym.reminder_days).length,
      all: audience(req.gym.id, 'all', t, req.gym.reminder_days).length,
      expired: audience(req.gym.id, 'expired', t, req.gym.reminder_days).length,
    };
    render(req, res, 'Broadcast', V.broadcastPage({
      csrf: req.session.csrf, counts, gym: req.gym, waLive: wa.live,
    }));
  });

  app.post('/broadcast', auth, (req, res) => {
    const gym = req.gym;
    const message = String(req.body.message || '').trim().slice(0, 900);
    if (!message) {
      flash(req, 'Please write a message first.', 'error');
      return res.redirect('/broadcast');
    }
    const kind = ['current', 'all', 'expired'].includes(req.body.audience) ? req.body.audience : 'current';
    const people = audience(gym.id, kind, today(), gym.reminder_days);
    // Send in the background, gently paced, so the page returns at once. Results show on the Messages page.
    (async () => {
      for (const m of people) {
        await sendAndLog(db, wa, {
          gymId: gym.id, memberId: m.id, to: m.phone, kind: 'broadcast',
          text: `${gym.name}: ${message}`, params: [gym.name, message],
        });
        if (wa.live) await new Promise((r) => { setTimeout(r, 250); });
      }
    })().catch((e) => console.error('[broadcast] failed', e));
    flash(req, `Sending to ${people.length} member${people.length === 1 ? '' : 's'}. You can follow it on the Messages page.`);
    return res.redirect('/messages');
  });

  app.get('/messages', auth, (req, res) => {
    const messages = db.prepare('SELECT * FROM messages WHERE gym_id = ? ORDER BY id DESC LIMIT 200').all(req.gym.id);
    render(req, res, 'Messages', V.messagesPage({ messages }));
  });

  // ---------- settings ----------
  app.get('/settings', auth, (req, res) => {
    render(req, res, 'Settings', V.settingsPage({
      gym: req.gym, plans: plansOf(req.gym.id), csrf: req.session.csrf, waLive: wa.live, provider: wa.provider,
    }));
  });

  app.post('/settings', auth, (req, res) => {
    const b = req.body;
    const phone = normalizePhone(b.owner_phone);
    const days = Math.round(Number(b.reminder_days));
    if (!(b.name || '').trim() || !(b.owner_name || '').trim() || !phone || !(days >= 1 && days <= 15)) {
      flash(req, 'Please check the fields: name, a valid mobile number, and reminder days between 1 and 15.', 'error');
      return res.redirect('/settings');
    }
    db.prepare('UPDATE gyms SET name = ?, city = ?, owner_name = ?, owner_phone = ?, reminder_days = ? WHERE id = ?')
      .run(b.name.trim().slice(0, 80), (b.city || '').trim().slice(0, 60), b.owner_name.trim().slice(0, 60), phone, days, req.gym.id);
    flash(req, 'Settings saved.');
    return res.redirect('/settings');
  });

  app.post('/settings/plans', auth, (req, res) => {
    const arr = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
    const ids = arr(req.body.id);
    const names = arr(req.body.pname);
    const months = arr(req.body.months);
    const prices = arr(req.body.price);
    tx(db, () => {
      ids.forEach((id, i) => {
        const name = String(names[i] || '').trim().slice(0, 40);
        const mo = Math.round(Number(months[i]));
        const price = Math.max(0, Math.round(Number(prices[i]) || 0));
        if (id === 'new') {
          if (name && mo >= 1 && mo <= 36) db.prepare('INSERT INTO plans (gym_id, name, months, price) VALUES (?, ?, ?, ?)').run(req.gym.id, name, mo, price);
          return;
        }
        if (!name) {
          db.prepare('UPDATE plans SET active = 0 WHERE id = ? AND gym_id = ?').run(Number(id), req.gym.id);
        } else if (mo >= 1 && mo <= 36) {
          db.prepare('UPDATE plans SET name = ?, months = ?, price = ? WHERE id = ? AND gym_id = ?').run(name, mo, price, Number(id), req.gym.id);
        }
      });
    });
    flash(req, 'Plans saved.');
    res.redirect('/settings');
  });

  app.post('/settings/test-message', auth, async (req, res) => {
    const r = await sendAndLog(db, wa, {
      gymId: req.gym.id, to: req.gym.owner_phone, kind: 'test',
      text: `Test message from ${req.gym.name}. WhatsApp is connected.`, params: [],
    });
    flash(req, r.status === 'failed' ? `The test message failed: ${r.error}` : r.status === 'sent' ? 'Test message sent to your WhatsApp.' : 'Test mode: the message was saved on the Messages page, not sent.', r.status === 'failed' ? 'error' : 'ok');
    res.redirect('/settings');
  });

  app.use((req, res) => render(req, res, 'Not found', V.notFound(), 404));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).type('html').send(String(html`<p>Something went wrong. <a href="/dashboard">Back to home</a></p>`));
  });

  return app;
}

module.exports = { createApp };
