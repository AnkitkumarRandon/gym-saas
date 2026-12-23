'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const QRCode = require('qrcode');
const cookieSession = require('cookie-session');
const multer = require('multer');

const { DEFAULT_PLANS, tx } = require('./db');
const {
  todayIST, normalizePhone, isDate, planEnd, fmtDate, fmtPhone, html, addDays, addMonths,
} = require('./util');
const {
  memberState, createMember, getMember, pauseMember, resumeMember, renewMember, checkIn, extendMember,
} = require('./members');
const {
  DUE_BUCKETS, renewalBuckets, awayMembers, defaultBucket,
} = require('./insights');
const { savePhoto, photoPath, deletePhoto } = require('./photos');
const { sendAndLog } = require('./whatsapp');
const { remindMember } = require('./reminders');
const { parseImport } = require('./importer');
const { findAdminSetup } = require('./admins');
const {
  createLimiter, limit, requestLogger, securityHeaders,
} = require('./security');
const { t } = require('./i18n');
const legal = require('./legal');
const V = require('./views');
const billing = require('./billing');
const MP = require('./memberpay');
const { hashPassword, verifyPassword } = require('./password');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Compared against when the email is unknown, so login timing doesn't reveal which emails have accounts.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

/**
 * @param {object} deps
 * @param {import('node:sqlite').DatabaseSync} deps.db
 * @param {object} deps.wa       WhatsApp adapter from createWhatsApp()
 * @param {object} deps.mailer   from createMailer()
 * @param {string} deps.dataDir  where photos are stored
 * @param {string} deps.sessionSecret
 * @param {string} [deps.appUrl] public address, used in password-reset emails
 * @param {() => string} [deps.today] injectable clock for tests
 */
function createApp({
  db, wa, mailer, dataDir, sessionSecret, cookieSecure = false, trustProxy = false, today = todayIST,
  appUrl = '', logger = console, billingCfg = billing.billingConfig({}), cashfree = null,
  broadcastMonthly = 300, memberPayCfg = MP.memberPayConfig({}), memberCashfree = null,
}) {
  // Cashfree client for one gym's own account (injectable for tests).
  const gymCf = memberCashfree || ((gym) => MP.clientFor(memberPayCfg, gym));
  const cf = cashfree || (billingCfg.enabled ? billing.createCashfree(billingCfg) : null);
  const app = express();
  if (trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeaders);
  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb', parameterLimit: 300 }));
  app.use(cookieSession({
    name: 'gymdesk', keys: [sessionSecret], httpOnly: true, sameSite: 'lax', secure: cookieSecure,
    maxAge: 30 * 24 * 3600 * 1000,
  }));

  // The app is in English only.
  app.use((req, res, next) => {
    req.L = 'en';
    next();
  });

  // Logged-in gym. Changing the password bumps session_version, which logs out every other device.
  app.use((req, res, next) => {
    req.gym = null;
    if (req.session.gymId) {
      const g = db.prepare('SELECT * FROM gyms WHERE id = ?').get(req.session.gymId);
      if (g && g.session_version === req.session.sv) req.gym = g;
      else req.session.gymId = null;
    }
    // Platform admin (separate login, no gym). Changing the admin password logs out other devices.
    req.admin = null;
    if (req.session.adminId) {
      const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.session.adminId);
      if (a && a.password_hash && a.session_version === req.session.asv) req.admin = a;
      else req.session.adminId = null;
    }
    next();
  });
  app.use(requestLogger({ logger }));

  function render(req, res, title, body, status = 200, headExtra = '') {
    const flash = req.session.flash;
    req.session.flash = null;
    const p = req.path;
    const active = p === '/dashboard' ? 'home'
      : p.startsWith('/members') ? 'members'
        : p.startsWith('/checkin') ? 'checkin'
            : p.startsWith('/billing') ? 'billing'
              : p.startsWith('/settings') || p.startsWith('/broadcast') || p.startsWith('/messages') || p.startsWith('/admin') ? 'more' : '';
    res.status(status).type('html').send(String(V.layout({
      L: req.L, title, gym: req.gym, csrf: req.session.csrf, flash, body, waLive: wa.live, active,
      bill: req.bill, headExtra, admin: p.startsWith('/admin') ? req.admin : null, bare: p.startsWith('/join/'),
    })));
  }
  const flash = (req, text, type = 'ok') => { req.session.flash = { text, type }; };
  const alertBox = (text) => html`<div class="flash error" role="alert">${text}</div><p><a href="/">${t('en', 'back_home')}</a></p>`;
  const tooMany = (req, res) => {
    res.set('Retry-After', '600');
    return render(req, res, '', alertBox(t(req.L, 'err_too_many')), 429);
  };

  // ---------- Cashfree (before CSRF: these requests come from Cashfree, not from our forms) ----------
  app.post('/webhooks/cashfree', express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
    if (!billingCfg.enabled) return res.status(404).end();
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const ok = billing.verifyWebhook(billingCfg, {
      signature: req.get('x-webhook-signature'), timestamp: req.get('x-webhook-timestamp'), rawBody,
    });
    if (!ok) {
      logger.error('[cashfree] webhook signature check failed');
      return res.status(401).end();
    }
    let payload;
    try { payload = JSON.parse(rawBody); } catch { return res.status(400).end(); }
    logger.log(`[cashfree] ${billing.handleWebhook(db, billingCfg, payload, today())}`);
    return res.json({ ok: true });
  });

  // Member fee autopay: Cashfree on the gym's own account calls this. Each gym has its own address and secret.
  app.post('/webhooks/cashfree/members/:gymId', express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
    if (!memberPayCfg.enabled) return res.status(404).end();
    const gym = db.prepare('SELECT * FROM gyms WHERE id = ?').get(Number(req.params.gymId));
    if (!gym || !MP.connected(gym)) return res.status(404).end();
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!MP.verifyGymWebhook(memberPayCfg, gym, {
      signature: req.get('x-webhook-signature'), timestamp: req.get('x-webhook-timestamp'), rawBody,
    })) {
      logger.error(`[member-autopay] webhook signature check failed for gym ${gym.id}`);
      return res.status(401).end();
    }
    let payload;
    try { payload = JSON.parse(rawBody); } catch { return res.status(400).end(); }
    logger.log(`[member-autopay] gym ${gym.id}: ${MP.handleWebhook(db, gym, payload, today())}`);
    return res.json({ ok: true });
  });

  // The page a member opens from WhatsApp to approve autopay. No login: the long random link is the key.
  const subByToken = (token) => (/^[a-f0-9]{32}$/.test(token) ? db.prepare('SELECT * FROM member_subs WHERE link_token = ?').get(token) : null);
  const cashfreeCsp = (res) => res.set('Content-Security-Policy', [
    "default-src 'self'", "img-src 'self' data: https:", "style-src 'self' 'unsafe-inline'",
    "script-src 'self' https://sdk.cashfree.com", "connect-src 'self' https://*.cashfree.com",
    "frame-src https://*.cashfree.com", "form-action 'self' https://*.cashfree.com", "frame-ancestors 'none'", "base-uri 'none'",
  ].join('; '));
  app.get('/pay/:token', (req, res) => {
    const sub = memberPayCfg.enabled && subByToken(req.params.token);
    const gym = sub && db.prepare('SELECT * FROM gyms WHERE id = ?').get(sub.gym_id);
    const member = sub && sub.member_id && db.prepare('SELECT * FROM members WHERE id = ?').get(sub.member_id);
    req.gym = null; // a member's page: no owner menus even if the owner opens it on their own phone
    if (!sub || !gym || !member) return render(req, res, '', V.errorPage(req.L, 404), 404);
    res.set('Cache-Control', 'no-store');
    const canOpen = ['INITIALIZED', 'BANK_APPROVAL_PENDING'].includes(sub.status) && sub.session_id;
    if (canOpen) cashfreeCsp(res);
    return render(req, res, gym.name, V.memberPayPage({
      gym, member, sub, production: gym.cf_env === 'production', canOpen,
    }), 200, canOpen ? html`<script src="https://sdk.cashfree.com/js/v3/cashfree.js" defer></script><script src="/static/checkout.js?v=2" defer></script>` : '');
  });
  // Cashfree sends the member back here. We never trust what it posts: we ask Cashfree directly.
  app.all('/pay/:token/return', async (req, res) => {
    const sub = memberPayCfg.enabled && subByToken(req.params.token);
    if (!sub) return res.redirect(303, '/');
    const gym = db.prepare('SELECT * FROM gyms WHERE id = ?').get(sub.gym_id);
    const client = gym && gymCf(gym);
    if (client) {
      try { await MP.syncSub(db, client, sub, today()); } catch (e) { logger.error('[member-autopay] could not read subscription', e.message); }
    }
    return res.redirect(303, `/pay/${sub.link_token}`);
  });

  // Cashfree sends the owner back here (GET or POST). We never trust what it posts: we ask Cashfree directly.
  app.all('/billing/return', async (req, res) => {
    const sid = String(req.query.sid || '');
    const gym = sid && db.prepare('SELECT * FROM gyms WHERE sub_id = ?').get(sid);
    if (gym && cf) {
      try {
        const sub = await cf.getSubscription(sid);
        billing.applyStatus(db, gym, sub.subscription_status, billingCfg, today());
      } catch (e) {
        logger.error('[cashfree] could not read subscription', e.message);
      }
    }
    res.redirect(303, '/billing');
  });

  // Access: while billing is on, a gym whose trial and paid period have both ended only sees the billing page.
  app.use((req, res, next) => {
    req.bill = req.gym ? billing.accessFor(req.gym, billingCfg, today()) : null;
    if (!req.gym || req.bill.access) return next();
    const open = ['/billing', '/logout', '/members.csv', '/terms', '/privacy', '/healthz', '/photos/', '/admin', '/pay'];
    if (open.some((pfx) => req.path === pfx || req.path.startsWith(`${pfx}/`) || (pfx.endsWith('/') && req.path.startsWith(pfx)))) return next();
    return res.redirect('/billing');
  });

  // CSRF: a random token per session, required on every POST (form field, or ?_csrf= for photo uploads).
  app.use((req, res, next) => {
    if (!req.session.csrf) req.session.csrf = crypto.randomBytes(18).toString('hex');
    if (req.method === 'POST') {
      const sent = String((req.body && req.body._csrf) || req.query._csrf || '');
      const ok = sent.length === req.session.csrf.length
        && crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(req.session.csrf));
      if (!ok) return render(req, res, '', alertBox(t(req.L, 'err_form_expired')), 403);
    }
    return next();
  });

  // Rate limits (per IP, in memory).
  const limits = {
    anyPost: createLimiter({ max: 120, windowMs: 60 * 1000 }),
    login: createLimiter({ max: 10, windowMs: 15 * 60 * 1000 }),
    signup: createLimiter({ max: 5, windowMs: 60 * 60 * 1000 }),
    forgot: createLimiter({ max: 5, windowMs: 60 * 60 * 1000 }),
    broadcast: createLimiter({ max: 10, windowMs: 60 * 60 * 1000 }),
    join: createLimiter({ max: 10, windowMs: 60 * 60 * 1000 }),
  };
  app.use((req, res, next) => (req.method !== 'POST' || limits.anyPost.hit(req.ip) ? next() : tooMany(req, res)));

  const auth = (req, res, next) => (req.gym ? next() : res.redirect('/login'));
  const plansOf = (gymId) => db.prepare('SELECT * FROM plans WHERE gym_id = ? AND active = 1 ORDER BY months, price').all(gymId);
  const memberOr404 = (req, res) => {
    const m = getMember(db, req.gym.id, req.params.id);
    if (!m) render(req, res, '', V.errorPage(req.L, 404), 404);
    return m;
  };
  const hiEn = (req, hi, en) => en; // English only (kept so messages stay in one place)

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 20 },
    fileFilter: (req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
  }).single('photo');
  const withUpload = (req, res, next) => upload(req, res, (e) => {
    if (e) {
      flash(req, e.code === 'LIMIT_FILE_SIZE'
        ? hiEn(req, '', 'That photo is too big (12 MB max).')
        : hiEn(req, '', 'The photo could not be uploaded.'), 'error');
      return res.redirect('/members');
    }
    return next();
  });

  function login(req, gym) {
    req.session.gymId = gym.id;
    req.session.sv = gym.session_version;
    req.session.csrf = crypto.randomBytes(18).toString('hex'); // new token after login
    db.prepare("UPDATE gyms SET last_login_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(gym.id);
  }

  // ---------- public ----------
  app.get('/healthz', (req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({ ok: true, whatsapp: wa.live ? 'live' : 'test', email: mailer.live ? 'live' : 'test' });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.get('/', (req, res) => (req.gym ? res.redirect('/dashboard') : render(req, res, '', V.landing(req.L, { price: billingCfg.price, trialDays: billingCfg.trialDays, showSlots: req.query.slots === '1' }))));

  app.get('/lang/:l', (req, res) => res.redirect('/')); // old language switch links

  app.get('/terms', (req, res) => render(req, res, t(req.L, 'footer_terms'), V.legalPage({ title: 'Terms of Service', body: legal.terms() })));
  app.get('/privacy', (req, res) => render(req, res, t(req.L, 'footer_privacy'), V.legalPage({ title: 'Privacy Policy', body: legal.privacy() })));

  app.get('/signup', (req, res) => (req.gym ? res.redirect('/dashboard')
    : render(req, res, t(req.L, 'signup_title'), V.signupPage({ L: req.L, csrf: req.session.csrf }))));

  app.post('/signup', limit(limits.signup, tooMany), async (req, res) => {
    const { L } = req;
    const b = req.body;
    if (b.website) return res.redirect('/'); // honeypot: bots fill hidden fields
    const values = {
      gym_name: String(b.gym_name || '').trim().slice(0, 80),
      city: String(b.city || '').trim().slice(0, 60),
      owner_name: String(b.owner_name || '').trim().slice(0, 60),
      owner_phone: String(b.owner_phone || ''),
      email: String(b.email || '').trim().toLowerCase().slice(0, 120),
    };
    const phone = normalizePhone(values.owner_phone);
    const pw = String(b.password || '');
    let error = null;
    if (!values.gym_name) error = t(L, 'err_required', { field: t(L, 'gym_name') });
    else if (!values.owner_name) error = t(L, 'err_required', { field: t(L, 'your_name') });
    else if (!phone) error = t(L, 'err_phone');
    else if (!EMAIL_RE.test(values.email)) error = t(L, 'err_email');
    else if (pw.length < 8 || pw.length > 200) error = t(L, 'err_password');
    else if (db.prepare('SELECT 1 FROM gyms WHERE email = ?').get(values.email)) error = t(L, 'err_email_taken');
    else if (db.prepare('SELECT 1 FROM admins WHERE email = ?').get(values.email)) error = t(L, 'err_admin_email');
    if (error) return render(req, res, t(L, 'signup_title'), V.signupPage({ L, csrf: req.session.csrf, values, error }), 400);

    const hash = await hashPassword(pw);
    // Two signups with the same email at the same moment: the second one would hit the UNIQUE rule.
    if (db.prepare('SELECT 1 FROM gyms WHERE email = ?').get(values.email)) {
      return render(req, res, t(L, 'signup_title'), V.signupPage({
        L, csrf: req.session.csrf, values, error: t(L, 'err_email_taken'),
      }), 400);
    }
    const gymId = tx(db, () => {
      const r = db.prepare('INSERT INTO gyms (name, city, owner_name, owner_phone, email, password_hash, lang, trial_ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(values.gym_name, values.city, values.owner_name, phone, values.email, hash, 'en', addDays(today(), billingCfg.trialDays));
      const id = Number(r.lastInsertRowid);
      const ins = db.prepare('INSERT INTO plans (gym_id, name, months, price) VALUES (?, ?, ?, ?)');
      DEFAULT_PLANS.forEach((p) => ins.run(id, p.name, p.months, p.price));
      return id;
    });
    login(req, db.prepare('SELECT * FROM gyms WHERE id = ?').get(gymId));
    logger.log(`[signup] gym ${gymId}`);
    return res.redirect('/dashboard');
  });

  app.get('/login', (req, res) => (req.gym ? res.redirect('/dashboard')
    : render(req, res, t(req.L, 'login_title'), V.loginPage({ L: req.L, csrf: req.session.csrf }))));
  app.post('/login', limit(limits.login, tooMany), async (req, res) => {
    const { L } = req;
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
    const gym = db.prepare('SELECT * FROM gyms WHERE email = ?').get(email);
    const pwIn = String(req.body.password || '').slice(0, 200);
    const { ok, rehash } = await verifyPassword(pwIn, gym ? gym.password_hash : DUMMY_HASH);
    if (!gym || !ok) {
      return render(req, res, t(L, 'login_title'), V.loginPage({
        L, csrf: req.session.csrf, email, error: t(L, 'err_login'),
      }), 401);
    }
    limits.login.reset(req.ip);
    if (rehash) db.prepare('UPDATE gyms SET password_hash = ? WHERE id = ?').run(await hashPassword(pwIn), gym.id);
    login(req, gym);
    return res.redirect('/dashboard');
  });

  app.post('/logout', (req, res) => {
    req.session = null;
    res.redirect('/');
  });

  app.get('/forgot', (req, res) => render(req, res, t(req.L, 'forgot_title'), V.forgotPage({ L: req.L, csrf: req.session.csrf })));
  app.post('/forgot', limit(limits.forgot, tooMany), async (req, res) => {
    const { L } = req;
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
    const gym = EMAIL_RE.test(email) && db.prepare('SELECT * FROM gyms WHERE email = ?').get(email);
    if (gym) {
      const token = crypto.randomBytes(32).toString('hex');
      const now = new Date();
      db.prepare('DELETE FROM password_resets WHERE gym_id = ? OR expires_at < ?').run(gym.id, now.toISOString());
      db.prepare('INSERT INTO password_resets (gym_id, token_hash, expires_at) VALUES (?, ?, ?)')
        .run(gym.id, sha256(token), new Date(now.getTime() + 3600 * 1000).toISOString());
      const base = appUrl || `${req.protocol}://${req.get('host')}`;
      const link = `${base}/reset/${token}`;
      await mailer.send({
        to: gym.email,
        subject: hiEn(req, '', 'Reset your password'),
        text: hiEn(
          req,
          '',
          `Hi ${gym.owner_name},\n\nOpen this link to set a new password (it works for 1 hour):\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
        ),
      });
    }
    // Same answer either way, so the form can't be used to find out which emails have accounts.
    return render(req, res, t(L, 'forgot_title'), V.forgotPage({ L, csrf: req.session.csrf, sent: true }));
  });

  const findReset = (token) => (/^[a-f0-9]{64}$/.test(token)
    ? db.prepare('SELECT * FROM password_resets WHERE token_hash = ? AND expires_at > ?').get(sha256(token), new Date().toISOString())
    : null);

  app.get('/reset/:token', (req, res) => {
    const ok = findReset(req.params.token);
    render(req, res, t(req.L, 'reset_title'), V.resetPage({
      L: req.L, csrf: req.session.csrf, token: req.params.token, bad: !ok,
    }), ok ? 200 : 400);
  });
  app.post('/reset/:token', limit(limits.forgot, tooMany), async (req, res) => {
    const { L } = req;
    const r = findReset(req.params.token);
    if (!r) return render(req, res, t(L, 'reset_title'), V.resetPage({ L, csrf: req.session.csrf, bad: true }), 400);
    const pw = String(req.body.password || '');
    if (pw.length < 8 || pw.length > 200) {
      return render(req, res, t(L, 'reset_title'), V.resetPage({
        L, csrf: req.session.csrf, token: req.params.token, error: t(L, 'err_password'),
      }), 400);
    }
    const hash = await hashPassword(pw);
    tx(db, () => {
      db.prepare('UPDATE gyms SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, r.gym_id);
      db.prepare('DELETE FROM password_resets WHERE gym_id = ?').run(r.gym_id);
    });
    req.session.gymId = null;
    flash(req, t(L, 'reset_done'));
    return res.redirect('/login');
  });

  // ---------- owner area ----------
  app.get('/dashboard', auth, (req, res) => {
    const { gym, L } = req;
    const tday = today();
    const all = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY end_date').all(gym.id);
    const stats = {
      active: 0, ending: 0, expired: 0, paused: 0,
    };
    const ending = [];
    const expired = [];
    // Money to collect: plans ending soon plus plans that ended in the last 30 days (not paused).
    const dues = { amount: 0, count: 0 };
    const since = addDays(tday, -30);
    // Latest autopay per member: members whose autopay is running fine are charged by themselves, so they
    // aren't counted as money to chase; members whose last charge failed are listed on their own.
    const subs = new Map(db.prepare(`SELECT s.* FROM member_subs s WHERE s.gym_id = ?
      AND s.id = (SELECT MAX(id) FROM member_subs x WHERE x.member_id = s.member_id)`).all(gym.id).map((x) => [x.member_id, x]));
    const autopayFailed = [];
    for (const m of all) {
      const st = memberState(m, tday, gym.reminder_days);
      const sub = subs.get(m.id);
      m.autopay = sub && MP.isRunning(sub) ? (MP.failedNow(sub) ? 'failed' : sub.status === 'ACTIVE' ? 'on' : 'pending') : '';
      if (m.autopay === 'failed') autopayFailed.push({ m, sub });
      stats[st] += 1;
      if (st === 'ending') ending.push(m);
      if (st === 'expired') expired.push(m);
      if (m.autopay === 'on') continue;
      if (st === 'ending' || (st === 'expired' && m.end_date >= since)) {
        dues.amount += m.fee || 0;
        dues.count += 1;
      }
    }
    stats.active += stats.ending; // "Active" counts everyone whose plan is running
    stats.collected = db.prepare('SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE gym_id = ? AND substr(paid_on, 1, 7) = ?')
      .get(gym.id, tday.slice(0, 7)).s;
    const checkedIn = db.prepare('SELECT COUNT(*) AS c FROM checkins WHERE gym_id = ? AND day = ?').get(gym.id, tday).c;
    const setup = [
      { key: 'setup1', href: '/settings#plans', done: Boolean(req.session.plansSeen) || all.length > 0 },
      { key: 'setup2', href: '/members/new', done: all.length > 0 },
      { key: 'setup3', href: '/settings#whatsapp', done: Boolean(db.prepare("SELECT 1 FROM messages WHERE gym_id = ? AND kind = 'test'").get(gym.id)) },
    ];
    const buckets = renewalBuckets(all, tday);
    const due = DUE_BUCKETS.some((b) => b.key === req.query.due) ? req.query.due : defaultBucket(buckets);
    const visits = visitInfo(gym.id);
    const away = awayMembers(all, visits.last, tday, visits.uses);
    const requests = db.prepare('SELECT COUNT(*) c FROM join_requests WHERE gym_id = ?').get(gym.id).c;
    render(req, res, t(L, 'nav_home'), V.dashboard({
      L, gym, today: tday, stats, ending, expired: expired.reverse().slice(0, 20), checkedIn, setup, plans: plansOf(gym.id), csrf: req.session.csrf, total: all.length,
      dues, waLive: wa.live, buckets, due, away, requests, autopayFailed,
    }));
  });

  // Last check-in per member, and whether this gym uses check-in at all (any in the last 30 days).
  function visitInfo(gymId) {
    const last = new Map(db.prepare('SELECT member_id, MAX(day) d FROM checkins WHERE gym_id = ? GROUP BY member_id').all(gymId)
      .map((r) => [r.member_id, r.d]));
    const uses = Boolean(db.prepare('SELECT 1 FROM checkins WHERE gym_id = ? AND day >= ? LIMIT 1').get(gymId, addDays(today(), -30)));
    return { last, uses };
  }

  const filterByQuery = (members, q) => {
    if (!q) return members;
    const digits = q.replace(/\D/g, '');
    const lq = q.toLowerCase();
    return members.filter((m) => m.name.toLowerCase().includes(lq) || (digits.length >= 3 && m.phone.includes(digits)));
  };

  app.get('/members', auth, (req, res) => {
    const { gym, L } = req;
    const tday = today();
    const visits = visitInfo(gym.id);
    const states = ['all', 'active', 'ending', 'expired', 'paused', ...(visits.uses ? ['away'] : [])];
    const state = states.includes(req.query.state) ? req.query.state : 'all';
    const q = String(req.query.q || '').trim().slice(0, 60);
    const everyone = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(gym.id);
    const found = filterByQuery(everyone, q);
    const away = awayMembers(found, visits.last, tday, visits.uses);
    if (state === 'away') {
      return render(req, res, t(L, 'members_title'), V.membersPage({
        L, gym, members: [], away, today: tday, state, q, counts: { all: found.length, away: away.length }, total: everyone.length, showAway: true,
      }));
    }
    const counts = {
      all: found.length, active: 0, ending: 0, expired: 0, paused: 0,
    };
    const withState = found.map((m) => {
      const st = memberState(m, tday, gym.reminder_days);
      counts[st] += 1;
      return [m, st];
    });
    counts.active += counts.ending;
    const members = withState
      .filter(([, st]) => state === 'all' || st === state || (state === 'active' && st === 'ending'))
      .map(([m]) => m);
    counts.away = away ? away.length : 0;
    return render(req, res, t(L, 'members_title'), V.membersPage({
      L, gym, members, today: tday, state, q, counts, total: everyone.length, showAway: visits.uses,
    }));
  });

  // CSV export. Cells starting with = + - @ are prefixed so spreadsheet apps don't run them as formulas.
  app.get('/members.csv', auth, (req, res) => {
    const tday = today();
    const cell = (v) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(req.gym.id);
    const lines = [['Name', 'Phone', 'Joined', 'Plan months', 'Fee', 'Valid till', 'Status', 'Notes'].join(',')];
    for (const m of rows) {
      lines.push([m.name, fmtPhone(m.phone), m.join_date, m.plan_months, m.fee, m.end_date,
        memberState(m, tday, req.gym.reminder_days), m.notes].map(cell).join(','));
    }
    res.set('Content-Disposition', `attachment; filename="members-${tday}.csv"`);
    res.type('text/csv; charset=utf-8').send(`\uFEFF${lines.join('\r\n')}\r\n`);
  });

  app.get('/members/new', auth, (req, res) => {
    render(req, res, t(req.L, 'add_title'), V.memberForm({
      L: req.L, csrf: req.session.csrf, plans: plansOf(req.gym.id), today: today(),
    }));
  });

  app.post('/members', auth, withUpload, async (req, res) => {
    const { gym, L } = req;
    const b = req.body || {};
    const plans = plansOf(gym.id);
    const plan = plans.find((p) => String(p.id) === String(b.plan_id));
    const phone = normalizePhone(b.phone);
    const name = String(b.name || '').trim().slice(0, 80);
    const values = {
      name, phone_raw: b.phone, join_date: b.join_date, plan_id: b.plan_id, fee_raw: b.fee, notes: b.notes,
    };
    let error = null;
    if (!name) error = t(L, 'err_required', { field: t(L, 'full_name') });
    else if (!phone) error = t(L, 'err_phone');
    else if (!isDate(b.join_date)) error = t(L, 'err_required', { field: t(L, 'join_date') });
    else if (!plan) error = t(L, 'err_required', { field: t(L, 'plan') });
    else if (db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ?').get(gym.id, phone)) {
      error = hiEn(req, '', 'A member with this number already exists.');
    }
    const fail = (e) => render(req, res, t(L, 'add_title'), V.memberForm({
      L, csrf: req.session.csrf, plans, values, error: e, today: today(),
    }), 400);
    if (error) return fail(error);

    let photo = null;
    if (req.file) {
      try {
        photo = await savePhoto(dataDir, gym.id, req.file.buffer);
      } catch {
        return fail(hiEn(req, '', 'That file is not a photo we can read. Try another one.'));
      }
    }
    const fee = b.fee === '' || b.fee === undefined ? plan.price : Math.min(1000000, Math.max(0, Math.round(Number(b.fee) || 0)));
    const id = createMember(db, gym.id, {
      name, phone, photo, join_date: b.join_date, plan_id: plan.id, plan_months: plan.months, fee,
      end_date: planEnd(b.join_date, plan.months), notes: String(b.notes || '').trim().slice(0, 500),
    });
    flash(req, hiEn(req, '', `${name} added.`));
    return res.redirect(`/members/${id}`);
  });

  // ---------- bulk import (paste from Excel / Google Sheets) ----------
  app.get('/members/import', auth, (req, res) => {
    render(req, res, t(req.L, 'import_title'), V.importPage({ L: req.L, csrf: req.session.csrf, plans: plansOf(req.gym.id) }));
  });

  app.post('/members/import', auth, (req, res) => {
    const { gym, L } = req;
    const plans = plansOf(gym.id);
    const plan = plans.find((p) => String(p.id) === String(req.body.plan_id)) || plans[0];
    const text = String(req.body.rows || '').slice(0, 200000);
    const tday = today();
    const { rows, errors } = parseImport(text, { today: tday, months: plan ? plan.months : 1, fee: plan ? plan.price : 0 });
    const existing = new Set(db.prepare('SELECT phone FROM members WHERE gym_id = ?').all(gym.id).map((r) => r.phone));
    let added = 0;
    tx(db, () => {
      const ins = db.prepare(`INSERT INTO members (gym_id, name, phone, join_date, plan_id, plan_months, fee, end_date, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const r of rows) {
        if (existing.has(r.phone)) {
          errors.push({ line: r.line, text: `${r.name}, ${fmtPhone(r.phone)}`, reason: 'a member with this number is already in your list' });
          continue;
        }
        existing.add(r.phone);
        // Imported members paid before they were added here, so no payment is recorded (it would inflate this month).
        ins.run(gym.id, r.name, r.phone, r.end_date < tday ? r.end_date : tday, plan ? plan.id : null, plan ? plan.months : 1, r.fee, r.end_date, 'Imported');
        added += 1;
      }
    });
    errors.sort((a, b) => a.line - b.line);
    logger.log(`[import] gym ${gym.id}: ${added} added, ${errors.length} skipped`);
    return render(req, res, t(L, 'import_title'), V.importPage({
      L, csrf: req.session.csrf, plans, result: { added, errors }, text: errors.length ? errors.map((e) => e.text).filter(Boolean).join('\n') : '',
    }));
  });

  // ---------- join requests (people who filled the form on the gym's QR poster) ----------
  app.get('/members/requests', auth, (req, res) => {
    const requests = db.prepare('SELECT * FROM join_requests WHERE gym_id = ? ORDER BY id DESC LIMIT 300').all(req.gym.id);
    render(req, res, t(req.L, 'req_title'), V.requestsPage({
      L: req.L, csrf: req.session.csrf, requests, plans: plansOf(req.gym.id), today: today(),
    }));
  });

  const requestOr404 = (req, res) => {
    const r = db.prepare('SELECT * FROM join_requests WHERE id = ? AND gym_id = ?').get(Number(req.params.id), req.gym.id);
    if (!r) render(req, res, '', V.errorPage(req.L, 404), 404);
    return r;
  };

  app.post('/members/requests/:id/approve', auth, (req, res) => {
    const r = requestOr404(req, res);
    if (!r) return;
    const { gym } = req;
    const plan = plansOf(gym.id).find((p) => String(p.id) === String(req.body.plan_id));
    const joinDate = isDate(req.body.join_date) ? req.body.join_date : today();
    if (!plan) {
      flash(req, 'Pick a plan first.', 'error');
      return res.redirect('/members/requests');
    }
    if (db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ?').get(gym.id, r.phone)) {
      db.prepare('DELETE FROM join_requests WHERE id = ?').run(r.id);
      flash(req, `${r.name} is already in your members list, so the request was removed.`, 'error');
      return res.redirect('/members/requests');
    }
    const fee = req.body.fee === '' || req.body.fee === undefined ? plan.price : Math.min(1000000, Math.max(0, Math.round(Number(req.body.fee) || 0)));
    // createMember runs its own transaction; the request is removed once the member is saved.
    const id = createMember(db, gym.id, {
      name: r.name, phone: r.phone, join_date: joinDate, plan_id: plan.id, plan_months: plan.months, fee,
      end_date: planEnd(joinDate, plan.months), notes: r.note ? `Joined from poster. ${r.note}` : 'Joined from poster',
    });
    db.prepare('DELETE FROM join_requests WHERE id = ?').run(r.id);
    flash(req, `${r.name} added. Take their photo when they come in.`);
    return res.redirect(`/members/${id}`);
  });

  app.post('/members/requests/:id/dismiss', auth, (req, res) => {
    const r = requestOr404(req, res);
    if (!r) return;
    db.prepare('DELETE FROM join_requests WHERE id = ?').run(r.id);
    flash(req, `${r.name}'s request was removed.`);
    return res.redirect('/members/requests');
  });

  app.get('/members/:id', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const payments = db.prepare('SELECT * FROM payments WHERE member_id = ? ORDER BY paid_on DESC, id DESC LIMIT 50').all(m.id);
    const checkins = db.prepare('SELECT day FROM checkins WHERE member_id = ? ORDER BY day DESC LIMIT 10').all(m.id);
    const base = appUrl || `${req.protocol}://${req.get('host')}`;
    render(req, res, m.name, V.memberPage({
      L: req.L, gym: req.gym, m, today: today(), csrf: req.session.csrf, payments, plans: plansOf(req.gym.id), checkins, waLive: wa.live,
      autopay: MP.ready(memberPayCfg, req.gym) || (memberPayCfg.enabled && MP.isRunning(MP.currentSub(db, m.id)))
        ? { sub: MP.currentSub(db, m.id), ready: MP.ready(memberPayCfg, req.gym), base, firstCharge: MP.firstChargeDate(m, today()) } : null,
    }));
  });

  app.get('/members/:id/edit', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    render(req, res, m.name, V.memberForm({
      L: req.L, csrf: req.session.csrf, plans: plansOf(req.gym.id), member: m, today: today(),
    }));
  });

  app.post('/members/:id/edit', auth, withUpload, async (req, res) => {
    const { L } = req;
    const m = memberOr404(req, res);
    if (!m) return;
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 80);
    const phone = normalizePhone(b.phone);
    let error = null;
    if (!name) error = t(L, 'err_required', { field: t(L, 'full_name') });
    else if (!phone) error = t(L, 'err_phone');
    else if (!isDate(b.end_date)) error = t(L, 'err_required', { field: t(L, 'valid_till_label') });
    else if (db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ? AND id != ?').get(req.gym.id, phone, m.id)) {
      error = hiEn(req, '', 'Another member already has this number.');
    }
    if (error) {
      return render(req, res, m.name, V.memberForm({
        L, csrf: req.session.csrf, plans: plansOf(req.gym.id), member: m, values: { name, phone_raw: b.phone, notes: b.notes }, error, today: today(),
      }), 400);
    }
    let { photo } = m;
    if (req.file) {
      try {
        photo = await savePhoto(dataDir, req.gym.id, req.file.buffer);
        if (m.photo) deletePhoto(dataDir, req.gym.id, m.photo);
      } catch {
        flash(req, hiEn(req, '', 'That file is not a photo we can read, so the old photo was kept.'), 'error');
      }
    }
    db.prepare('UPDATE members SET name = ?, phone = ?, end_date = ?, notes = ?, photo = ? WHERE id = ? AND gym_id = ?')
      .run(name, phone, b.end_date, String(b.notes || '').trim().slice(0, 500), photo, m.id, req.gym.id);
    if (!req.session.flash) flash(req, hiEn(req, '', 'Saved.'));
    return res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/delete', auth, async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const running = MP.currentSub(db, m.id);
    if (MP.isRunning(running)) {
      // Deleting the member must also stop their bank mandate, or Cashfree would keep charging them.
      const client = gymCf(req.gym);
      try {
        if (!client) throw new Error('Cashfree is not linked');
        await client.cancelSubscription(running.sub_id);
        db.prepare("UPDATE member_subs SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(running.id);
      } catch (e) {
        logger.error('[member-autopay] cancel before delete failed', e.message);
        flash(req, 'This member has autopay on and it could not be stopped. Try again, or cancel it in your Cashfree dashboard first.', 'error');
        return res.redirect(`/members/${m.id}`);
      }
    }
    db.prepare('DELETE FROM members WHERE id = ? AND gym_id = ?').run(m.id, req.gym.id);
    if (m.photo) deletePhoto(dataDir, req.gym.id, m.photo);
    flash(req, hiEn(req, '', `${m.name} deleted.`));
    res.redirect('/members');
  });

  app.post('/members/:id/pause', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    if (MP.isRunning(MP.currentSub(db, m.id))) {
      flash(req, 'Turn off autopay before pausing, so the member is not charged while paused.', 'error');
      return res.redirect(`/members/${m.id}`);
    }
    const r = pauseMember(db, m, today());
    if (r === 'expired') {
      flash(req, hiEn(req, '', `${m.name}'s membership has already ended, so there are no days to save. Renew it instead.`), 'error');
    } else if (r) {
      flash(req, hiEn(req, '', `${m.name}'s membership is paused. Their days are saved until you resume it.`));
    }
    res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/resume', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const days = resumeMember(db, m, today());
    if (days !== null) {
      flash(req, hiEn(req, '', `${m.name}'s membership is running again. ${days} paused day${days === 1 ? ' was' : 's were'} added.`));
    }
    res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/renew', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    if (m.status === 'paused') {
      flash(req, hiEn(req, '', 'Resume the membership before renewing it.'), 'error');
      return res.redirect(`/members/${m.id}`);
    }
    const plan = plansOf(req.gym.id).find((p) => String(p.id) === String(req.body.plan_id));
    const months = plan ? plan.months : m.plan_months;
    const amount = req.body.amount === '' || req.body.amount === undefined
      ? (plan ? plan.price : m.fee) : Math.min(1000000, Math.max(0, Math.round(Number(req.body.amount) || 0)));
    const end = renewMember(db, m, today(), { months, amount, planId: plan && plan.id });
    flash(req, hiEn(req, '', `Renewed. Valid till ${fmtDate(end)}.`));
    return res.redirect(`/members/${m.id}`);
  });

  // ---------- member fee autopay ----------
  app.post('/members/:id/autopay', auth, limit(limits.forgot, tooMany, (req) => `ap${req.gym.id}`), async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const gym = req.gym;
    const back = `/members/${m.id}`;
    const client = MP.ready(memberPayCfg, gym) && gymCf(gym);
    if (!client) {
      flash(req, 'Link your Cashfree account and switch on member autopay in Settings first.', 'error');
      return res.redirect('/settings#autopay');
    }
    if (MP.isRunning(MP.currentSub(db, m.id))) {
      flash(req, 'This member already has autopay. Stop it first to start a new one.', 'error');
      return res.redirect(back);
    }
    if (m.status === 'paused') {
      flash(req, 'Resume the membership before setting up autopay.', 'error');
      return res.redirect(back);
    }
    const plan = plansOf(gym.id).find((p) => String(p.id) === String(req.body.plan_id));
    const months = plan ? plan.months : m.plan_months;
    const amount = plan ? plan.price : m.fee;
    const email = String(req.body.email || '').trim().slice(0, 120);
    if (!(amount >= 1)) {
      flash(req, 'Pick a plan with a price above ₹0 for autopay.', 'error');
      return res.redirect(back);
    }
    if (email && !EMAIL_RE.test(email)) {
      flash(req, t(req.L, 'err_email'), 'error');
      return res.redirect(back);
    }
    const base = appUrl || `${req.protocol}://${req.get('host')}`;
    const token = crypto.randomBytes(16).toString('hex');
    const subscriptionId = `m${m.id}-${Date.now().toString(36)}`;
    const body = MP.subscriptionRequest(gym, m, {
      amount, months, email, appUrl: base, subscriptionId, token, today: today(),
    });
    let sub;
    try {
      sub = await client.createSubscription(body);
    } catch (e) {
      logger.error(`[member-autopay] create failed for gym ${gym.id}: ${e.message}`);
      flash(req, `Cashfree said: ${String(e.message).slice(0, 160)}. Check that Subscriptions are switched on for your Cashfree account.`, 'error');
      return res.redirect(back);
    }
    db.prepare(`INSERT INTO member_subs (gym_id, member_id, sub_id, status, amount, months, first_charge, link_token, session_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(gym.id, m.id, subscriptionId, sub.subscription_status || 'INITIALIZED', amount, months,
      body.subscription_first_charge_time.slice(0, 10), token, sub.subscription_session_id || null);
    flash(req, 'Autopay link ready. Send it to the member on WhatsApp.');
    return res.redirect(back);
  });

  app.post('/members/:id/autopay/check', auth, async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const sub = MP.currentSub(db, m.id);
    const client = gymCf(req.gym);
    if (sub && client) {
      try { await MP.syncSub(db, client, sub, today()); flash(req, 'Checked with Cashfree.'); } catch (e) {
        logger.error('[member-autopay] check failed', e.message);
        flash(req, 'Could not reach Cashfree. Try again in a minute.', 'error');
      }
    }
    return res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/autopay/cancel', auth, async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const sub = MP.currentSub(db, m.id);
    if (!sub || !MP.isRunning(sub)) return res.redirect(`/members/${m.id}`);
    const client = gymCf(req.gym);
    try {
      if (!client) throw new Error('Cashfree is not linked');
      // A link nobody opened yet has no mandate at Cashfree to cancel, but cancelling it there is still safe.
      await client.cancelSubscription(sub.sub_id);
      db.prepare("UPDATE member_subs SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?").run(sub.id);
      flash(req, 'Autopay stopped. No more charges for this member.');
    } catch (e) {
      logger.error('[member-autopay] cancel failed', e.message);
      flash(req, 'Could not stop autopay. Try again, or cancel it in your Cashfree dashboard.', 'error');
    }
    return res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/remind', auth, async (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const r = await remindMember(db, wa, req.gym, m, today());
    flash(req, r.status === 'failed' ? `WhatsApp: ${r.error}`
      : r.status === 'sent' ? hiEn(req, '', 'Reminder sent.')
        : hiEn(req, '', 'Test mode: the reminder was saved on the Messages page.'), r.status === 'failed' ? 'error' : 'ok');
    res.redirect(`/members/${m.id}`);
  });

  app.post('/members/:id/extend', auth, (req, res) => {
    const m = memberOr404(req, res);
    if (!m) return;
    const days = Math.round(Number(req.body.days));
    const end = extendMember(db, m, days);
    if (!end) flash(req, 'Add between 1 and 90 days.', 'error');
    else flash(req, `${days} free day${days === 1 ? '' : 's'} added. Valid till ${fmtDate(end)}.`);
    res.redirect(`/members/${m.id}`);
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
    const tday = today();
    const q = String(req.query.q || '').trim().slice(0, 60);
    const members = filterByQuery(db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(req.gym.id), q);
    const done = new Set(db.prepare('SELECT member_id FROM checkins WHERE gym_id = ? AND day = ?').all(req.gym.id, tday).map((r) => r.member_id));
    render(req, res, t(req.L, 'checkin_title'), V.checkinPage({
      L: req.L, members: members.slice(0, 100), more: Math.max(0, members.length - 100), today: tday, csrf: req.session.csrf, q, done,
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
  function audience(gymId, kind, tday, days) {
    const all = db.prepare('SELECT * FROM members WHERE gym_id = ?').all(gymId);
    if (kind === 'all') return all;
    if (kind === 'expired') return all.filter((m) => memberState(m, tday, days) === 'expired');
    return all.filter((m) => ['active', 'ending'].includes(memberState(m, tday, days)));
  }

  // Broadcast messages are WhatsApp "marketing" messages, charged per message (about ₹0.86 + GST each in India),
  // so each gym gets a monthly allowance of broadcast messages (BROADCAST_MONTHLY_MESSAGES, default 300).
  // Messages still being sent in the background count too, so two quick broadcasts can't slip past the limit.
  const sendingNow = new Map();
  function broadcastAllowance(gymId) {
    const month = today().slice(0, 7);
    const from = new Date(`${month}-01T00:00:00+05:30`).toISOString().slice(0, 19);
    const used = db.prepare("SELECT COUNT(*) c FROM messages WHERE gym_id = ? AND kind = 'broadcast' AND status != 'failed' AND created_at >= ?")
      .get(gymId, from).c + (sendingNow.get(gymId) || 0);
    const [y, m] = month.split('-').map(Number);
    const resets = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`;
    return {
      limit: broadcastMonthly, used, left: Math.max(0, broadcastMonthly - used), resets,
    };
  }

  app.get('/broadcast', auth, (req, res) => {
    const tday = today();
    const d = req.gym.reminder_days;
    const counts = {
      current: audience(req.gym.id, 'current', tday, d).length,
      all: audience(req.gym.id, 'all', tday, d).length,
      expired: audience(req.gym.id, 'expired', tday, d).length,
    };
    render(req, res, t(req.L, 'broadcast_title'), V.broadcastPage({
      L: req.L, csrf: req.session.csrf, counts, gym: req.gym, waLive: wa.live, allowance: broadcastAllowance(req.gym.id),
    }));
  });

  app.post('/broadcast', auth, limit(limits.broadcast, tooMany, (req) => `g${req.gym.id}`), (req, res) => {
    const { gym, L } = req;
    const message = String(req.body.message || '').trim().slice(0, 900);
    if (!message) {
      flash(req, t(L, 'err_required', { field: t(L, 'message') }), 'error');
      return res.redirect('/broadcast');
    }
    const kind = ['current', 'all', 'expired'].includes(req.body.audience) ? req.body.audience : 'current';
    const people = audience(gym.id, kind, today(), gym.reminder_days);
    const allow = broadcastAllowance(gym.id);
    if (people.length > allow.left) {
      flash(req, t(L, 'broadcast_over', {
        n: people.length, left: allow.left, limit: allow.limit, date: fmtDate(allow.resets),
      }), 'error');
      return res.redirect('/broadcast');
    }
    sendingNow.set(gym.id, (sendingNow.get(gym.id) || 0) + people.length);
    // Send in the background, gently paced, so the page returns at once. Results show on the Messages page.
    (async () => {
      let left = people.length;
      try {
        for (const m of people) {
          await sendAndLog(db, wa, {
            gymId: gym.id, memberId: m.id, to: m.phone, kind: 'broadcast', lang: 'en',
            text: `${gym.name}: ${message}`, params: [gym.name, message],
          });
          left -= 1;
          sendingNow.set(gym.id, sendingNow.get(gym.id) - 1); // now counted from the Messages log instead
          if (wa.live) await new Promise((r) => { setTimeout(r, 250); });
        }
      } finally {
        sendingNow.set(gym.id, Math.max(0, sendingNow.get(gym.id) - left));
      }
      logger.log(`[broadcast] gym ${gym.id}: ${people.length} messages`);
    })().catch((e) => logger.error('[broadcast] failed', e));
    flash(req, hiEn(req, '', `Sending to ${people.length} member${people.length === 1 ? '' : 's'}. You can follow it on the Messages page.`));
    return res.redirect('/messages');
  });

  app.get('/messages', auth, (req, res) => {
    const messages = db.prepare('SELECT * FROM messages WHERE gym_id = ? ORDER BY id DESC LIMIT 200').all(req.gym.id);
    render(req, res, t(req.L, 'messages_title'), V.messagesPage({ L: req.L, messages }));
  });

  // ---------- settings ----------
  app.get('/settings', auth, (req, res) => {
    req.session.plansSeen = true;
    render(req, res, t(req.L, 'settings_title'), V.settingsPage({
      L: req.L, gym: req.gym, plans: plansOf(req.gym.id), csrf: req.session.csrf, waLive: wa.live, isAdmin: Boolean(req.admin), billingOn: billingCfg.enabled,
      memberPay: memberPayCfg.enabled ? {
        connected: MP.connected(req.gym), on: Boolean(req.gym.member_pay_on), env: req.gym.cf_env,
        webhookUrl: `${appUrl || `${req.protocol}://${req.get('host')}`}/webhooks/cashfree/members/${req.gym.id}`,
      } : null,
    }));
  });

  app.post('/settings', auth, (req, res) => {
    const b = req.body;
    const phone = normalizePhone(b.owner_phone);
    const days = Math.round(Number(b.reminder_days));
    if (!String(b.name || '').trim() || !String(b.owner_name || '').trim() || !phone || !(days >= 1 && days <= 15)) {
      flash(req, hiEn(req, '', 'Please check: names, a valid mobile number, and reminder days between 1 and 15.'), 'error');
      return res.redirect('/settings');
    }
    db.prepare('UPDATE gyms SET name = ?, city = ?, address = ?, owner_name = ?, owner_phone = ?, reminder_days = ?, lang = ? WHERE id = ?')
      .run(String(b.name).trim().slice(0, 80), String(b.city || '').trim().slice(0, 60), String(b.address || '').trim().slice(0, 300),
        String(b.owner_name).trim().slice(0, 60), phone, days, 'en', req.gym.id);
    flash(req, hiEn(req, '', 'Settings saved.'));
    return res.redirect('/settings');
  });

  app.post('/settings/autopay', auth, limit(limits.forgot, tooMany, (req) => `apk${req.gym.id}`), async (req, res) => {
    if (!memberPayCfg.enabled) return res.redirect('/settings');
    const gym = req.gym;
    const b = req.body;
    const appId = String(b.cf_app_id || '').trim().slice(0, 100);
    const secret = String(b.cf_secret || '').trim().slice(0, 200);
    const env = b.cf_env === 'production' ? 'production' : 'sandbox';
    const on = b.member_pay_on === '1' ? 1 : 0;
    const keysChanged = Boolean(secret) || appId !== (gym.cf_app_id || '') || env !== gym.cf_env;
    if (keysChanged) {
      if (!appId || !(secret || gym.cf_secret_enc)) {
        flash(req, 'Paste both the App ID and the Secret key from your Cashfree dashboard.', 'error');
        return res.redirect('/settings#autopay');
      }
      const enc = secret ? MP.encryptSecret(memberPayCfg, secret) : gym.cf_secret_enc;
      const trial = { ...gym, cf_app_id: appId, cf_secret_enc: enc, cf_env: env };
      const client = gymCf(trial);
      if (!client || !(await MP.keysWork(client))) {
        flash(req, `Cashfree did not accept these keys (${env}). Check that you copied ${env === 'production' ? 'production' : 'test'} keys.`, 'error');
        return res.redirect('/settings#autopay');
      }
      db.prepare('UPDATE gyms SET cf_app_id = ?, cf_secret_enc = ?, cf_env = ? WHERE id = ?').run(appId, enc, env, gym.id);
    }
    db.prepare('UPDATE gyms SET member_pay_on = ? WHERE id = ?').run(on && (keysChanged || MP.connected(gym)) ? 1 : 0, gym.id);
    flash(req, on ? 'Member autopay saved and switched on.' : 'Member autopay saved. It is switched off.');
    return res.redirect('/settings#autopay');
  });

  app.post('/settings/autopay/unlink', auth, (req, res) => {
    const running = db.prepare("SELECT COUNT(*) c FROM member_subs WHERE gym_id = ? AND status IN ('ACTIVE', 'ON_HOLD', 'BANK_APPROVAL_PENDING', 'INITIALIZED')").get(req.gym.id).c;
    if (running) {
      flash(req, `${running} member${running > 1 ? 's have' : ' has'} autopay running. Stop those first, so nobody is charged without GymDesk knowing.`, 'error');
      return res.redirect('/settings#autopay');
    }
    db.prepare('UPDATE gyms SET cf_app_id = NULL, cf_secret_enc = NULL, member_pay_on = 0 WHERE id = ?').run(req.gym.id);
    flash(req, 'Cashfree unlinked.');
    return res.redirect('/settings#autopay');
  });

  app.post('/settings/plans', auth, (req, res) => {
    const arr = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
    const ids = arr(req.body.id).slice(0, 30);
    const names = arr(req.body.pname);
    const months = arr(req.body.months);
    const prices = arr(req.body.price);
    tx(db, () => {
      ids.forEach((id, i) => {
        const name = String(names[i] || '').trim().slice(0, 40);
        const mo = Math.round(Number(months[i]));
        const price = Math.min(1000000, Math.max(0, Math.round(Number(prices[i]) || 0)));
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
    flash(req, hiEn(req, '', 'Plans saved.'));
    res.redirect('/settings#plans');
  });

  app.post('/settings/test-message', auth, async (req, res) => {
    const r = await sendAndLog(db, wa, {
      gymId: req.gym.id, to: req.gym.owner_phone, kind: 'test',
      text: `Test message from ${req.gym.name}. WhatsApp is connected.`, params: [],
    });
    flash(req, r.status === 'failed' ? `WhatsApp: ${r.error}`
      : r.status === 'sent' ? hiEn(req, '', 'Test message sent to your WhatsApp.')
        : hiEn(req, '', 'Test mode: the message was saved on the Messages page, not sent.'),
    r.status === 'failed' ? 'error' : 'ok');
    res.redirect('/settings#whatsapp');
  });

  app.post('/settings/password', auth, limit(limits.login, tooMany), async (req, res) => {
    const { L } = req;
    const { ok } = await verifyPassword(String(req.body.current || '').slice(0, 200), req.gym.password_hash);
    const pw = String(req.body.password || '');
    if (!ok) flash(req, t(L, 'err_current_password'), 'error');
    else if (pw.length < 8 || pw.length > 200) flash(req, t(L, 'err_password'), 'error');
    else {
      const hash = await hashPassword(pw);
      db.prepare('UPDATE gyms SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, req.gym.id);
      req.session.sv = req.gym.session_version + 1; // stay logged in on this device
      flash(req, t(L, 'password_changed'));
    }
    res.redirect('/settings');
  });

  app.post('/settings/logout-all', auth, (req, res) => {
    db.prepare('UPDATE gyms SET session_version = session_version + 1 WHERE id = ?').run(req.gym.id);
    req.session = null;
    res.redirect('/login');
  });

  // ---------- billing ----------
  // ---------- join poster (QR) ----------
  const joinCode = (gymId, fresh = false) => {
    const row = db.prepare('SELECT code FROM join_links WHERE gym_id = ?').get(gymId);
    if (row && !fresh) return row.code;
    const code = crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x');
    db.prepare('INSERT INTO join_links (gym_id, code) VALUES (?, ?) ON CONFLICT(gym_id) DO UPDATE SET code = excluded.code, created_at = datetime(\'now\')')
      .run(gymId, code);
    return code;
  };
  const baseUrl = (req) => (appUrl || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

  app.get('/settings/poster', auth, async (req, res) => {
    const url = `${baseUrl(req)}/join/${joinCode(req.gym.id)}`;
    const qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#121316', light: '#ffffff' } });
    render(req, res, t(req.L, 'poster_title'), V.posterPage({
      L: req.L, gym: req.gym, csrf: req.session.csrf, url, qr, plans: plansOf(req.gym.id),
    }));
  });

  app.post('/settings/poster/new', auth, (req, res) => {
    joinCode(req.gym.id, true);
    flash(req, 'New link made. Old posters no longer work, so print this one.');
    res.redirect('/settings/poster');
  });

  const gymByCode = (code) => {
    const link = db.prepare('SELECT gym_id FROM join_links WHERE code = ?').get(String(code || '').slice(0, 20));
    return link ? db.prepare('SELECT * FROM gyms WHERE id = ?').get(link.gym_id) : null;
  };

  app.get('/join/:code', (req, res) => {
    const g = gymByCode(req.params.code);
    if (!g) return render(req, res, '', V.errorPage(req.L, 404), 404);
    return render(req, res, g.name, V.joinPage({
      L: req.L, g, csrf: req.session.csrf, plans: plansOf(g.id), code: req.params.code,
    }));
  });

  app.post('/join/:code', limit(limits.join, tooMany), (req, res) => {
    const g = gymByCode(req.params.code);
    if (!g) return render(req, res, '', V.errorPage(req.L, 404), 404);
    const b = req.body || {};
    const plans = plansOf(g.id);
    const name = String(b.name || '').trim().slice(0, 80);
    const phone = normalizePhone(b.phone);
    const plan = plans.find((p) => String(p.id) === String(b.plan_id)) || null;
    const values = { name, phone_raw: b.phone, plan_id: b.plan_id, note: b.note };
    let error = null;
    if (!name) error = t(req.L, 'err_required', { field: t(req.L, 'full_name') });
    else if (!phone) error = t(req.L, 'err_phone');
    if (error) {
      return render(req, res, g.name, V.joinPage({
        L: req.L, g, csrf: req.session.csrf, plans, code: req.params.code, values, error,
      }), 400);
    }
    // Bots fill the hidden field; they get the same thank-you page and nothing is saved.
    if (!b.website) {
      const pending = db.prepare('SELECT COUNT(*) c FROM join_requests WHERE gym_id = ?').get(g.id).c;
      const isMember = db.prepare('SELECT 1 FROM members WHERE gym_id = ? AND phone = ?').get(g.id, phone);
      if (!isMember && pending < 300) {
        db.prepare(`INSERT INTO join_requests (gym_id, name, phone, plan_id, note) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(gym_id, phone) DO UPDATE SET name = excluded.name, plan_id = excluded.plan_id, note = excluded.note`)
          .run(g.id, name, phone, plan ? plan.id : null, String(b.note || '').trim().slice(0, 200) || null);
        logger.log(`[join] gym ${g.id}: new request`);
      }
    }
    // Same page whether or not the number was already a member, so the form doesn't reveal who trains here.
    return render(req, res, g.name, V.joinDone({ L: req.L, g, name, plan }));
  });

  app.get('/billing', auth, (req, res) => {
    render(req, res, t(req.L, 'bill_title'), V.billingPage({
      L: req.L, csrf: req.session.csrf, bill: req.bill, gym: req.gym, price: billingCfg.price, enabled: billingCfg.enabled,
    }));
  });

  app.post('/billing/start', auth, limit(limits.forgot, tooMany, (req) => `bill${req.gym.id}`), async (req, res) => {
    if (!cf) return res.redirect('/billing');
    const gym = req.gym;
    // A second subscription would mean a second monthly charge, and its payments wouldn't be matched to the gym.
    if (['ACTIVE', 'BANK_APPROVAL_PENDING', 'ON_HOLD'].includes(gym.sub_status)) {
      flash(req, t(req.L, 'bill_already'));
      return res.redirect('/billing');
    }
    const base = appUrl || `${req.protocol}://${req.get('host')}`;
    const subscriptionId = `gym${gym.id}-${Date.now().toString(36)}`;
    let sub;
    try {
      sub = await cf.createSubscription(billing.subscriptionRequest(gym, billingCfg, { appUrl: base, today: today(), subscriptionId }));
    } catch (e) {
      logger.error('[cashfree] create subscription failed', e.message);
      flash(req, t(req.L, 'bill_error'), 'error');
      return res.redirect('/billing');
    }
    db.prepare('UPDATE gyms SET sub_id = ?, sub_status = ? WHERE id = ?').run(subscriptionId, sub.subscription_status || 'INITIALIZED', gym.id);
    // Cashfree's checkout script runs only on this page, so its address is allowed here and nowhere else.
    cashfreeCsp(res);
    return render(req, res, t(req.L, 'bill_title'), V.checkoutPage({
      L: req.L, sessionId: sub.subscription_session_id, production: billingCfg.production,
    }), 200, html`<script src="https://sdk.cashfree.com/js/v3/cashfree.js" defer></script><script src="/static/checkout.js?v=2" defer></script>`);
  });

  app.post('/billing/cancel', auth, async (req, res) => {
    const gym = req.gym;
    if (!cf || !gym.sub_id) return res.redirect('/billing');
    try {
      await cf.cancelSubscription(gym.sub_id);
      db.prepare("UPDATE gyms SET sub_status = 'CANCELLED' WHERE id = ?").run(gym.id);
    } catch (e) {
      logger.error('[cashfree] cancel failed', e.message);
      flash(req, t(req.L, 'bill_error'), 'error');
    }
    return res.redirect('/billing');
  });

  // ---------- admin (platform admins only: made on the server with `npm run admin -- email`) ----------
  const adminAuth = (req, res, next) => (req.admin ? next() : res.redirect('/admin/login'));

  app.get('/admin/login', (req, res) => (req.admin ? res.redirect('/admin')
    : render(req, res, 'Admin', V.adminLoginPage({ csrf: req.session.csrf }))));
  app.post('/admin/login', limit(limits.login, tooMany), async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
    const pwIn = String(req.body.password || '').slice(0, 200);
    const a = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);
    const { ok } = await verifyPassword(pwIn, a && a.password_hash ? a.password_hash : DUMMY_HASH);
    if (!a || !a.password_hash || !ok) {
      return render(req, res, 'Admin', V.adminLoginPage({ csrf: req.session.csrf, email, error: 'Wrong email or password.' }), 401);
    }
    limits.login.reset(req.ip);
    req.session.adminId = a.id;
    req.session.asv = a.session_version;
    req.session.csrf = crypto.randomBytes(18).toString('hex');
    db.prepare("UPDATE admins SET last_login_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").run(a.id);
    logger.log(`[admin] login ${a.email}`);
    return res.redirect('/admin');
  });
  app.post('/admin/logout', (req, res) => {
    req.session.adminId = null;
    req.session.asv = null;
    res.redirect('/admin/login');
  });
  app.get('/admin/setup/:token', (req, res) => {
    const a = findAdminSetup(db, req.params.token);
    render(req, res, 'Admin', V.adminSetupPage({
      csrf: req.session.csrf, token: req.params.token, email: a && a.email, bad: !a,
    }), a ? 200 : 400);
  });
  app.post('/admin/setup/:token', limit(limits.forgot, tooMany), async (req, res) => {
    const a = findAdminSetup(db, req.params.token);
    if (!a) return render(req, res, 'Admin', V.adminSetupPage({ csrf: req.session.csrf, bad: true }), 400);
    const pw = String(req.body.password || '');
    if (pw.length < 10 || pw.length > 200) {
      return render(req, res, 'Admin', V.adminSetupPage({
        csrf: req.session.csrf, token: req.params.token, email: a.email, error: 'Use at least 10 characters.',
      }), 400);
    }
    const hash = await hashPassword(pw);
    tx(db, () => {
      db.prepare('UPDATE admins SET password_hash = ?, session_version = session_version + 1 WHERE id = ?').run(hash, a.id);
      db.prepare('DELETE FROM admin_setup WHERE admin_id = ?').run(a.id);
    });
    req.session.adminId = null;
    flash(req, 'Password set. Log in with it now.');
    logger.log(`[admin] password set for ${a.email}`);
    return res.redirect('/admin/login');
  });

  app.get('/admin', adminAuth, (req, res) => {
    const tday = today();
    const gyms = db.prepare(`SELECT g.*, (SELECT COUNT(*) FROM members m WHERE m.gym_id = g.id) AS members
      FROM gyms g ORDER BY g.id DESC LIMIT 500`).all().map((g) => ({
      ...g, bill: billingCfg.enabled ? billing.accessFor(g, billingCfg, tday).state : '',
    }));
    const paying = db.prepare('SELECT COUNT(*) c FROM gyms WHERE paid_until >= ?').get(tday).c;
    const totals = {
      gyms: db.prepare('SELECT COUNT(*) c FROM gyms').get().c,
      members: db.prepare('SELECT COUNT(*) c FROM members').get().c,
      new7: db.prepare("SELECT COUNT(*) c FROM gyms WHERE created_at >= datetime('now', '-7 days')").get().c,
      billing: billingCfg.enabled,
      paying,
      mrr: paying * billingCfg.price,
    };
    return render(req, res, 'Admin', V.adminPage({ gyms, totals }));
  });

  // One gym and its members (read-only), plus a way to record a payment the owner made by UPI or cash.
  app.get('/admin/gyms/:id', adminAuth, (req, res) => {
    const g = db.prepare('SELECT * FROM gyms WHERE id = ?').get(Number(req.params.id));
    if (!g) return render(req, res, '', V.errorPage(req.L, 404), 404);
    const tday = today();
    const members = db.prepare('SELECT * FROM members WHERE gym_id = ? ORDER BY name COLLATE NOCASE').all(g.id)
      .map((m) => ({ ...m, state: memberState(m, tday, g.reminder_days) }));
    const events = db.prepare('SELECT * FROM billing_events WHERE gym_id = ? ORDER BY id DESC LIMIT 20').all(g.id);
    return render(req, res, `Admin: ${g.name}`, V.adminGymPage({
      g, members, events, csrf: req.session.csrf, bill: billing.accessFor(g, billingCfg, tday), price: billingCfg.price,
    }));
  });

  app.post('/admin/gyms/:id/payment', adminAuth, (req, res) => {
    const g = db.prepare('SELECT * FROM gyms WHERE id = ?').get(Number(req.params.id));
    if (!g) return render(req, res, '', V.errorPage(req.L, 404), 404);
    const months = Math.round(Number(req.body.months));
    const amount = Math.round(Number(req.body.amount));
    if (!(months >= 1 && months <= 24) || !(amount >= 0 && amount <= 1000000)) {
      flash(req, 'Check the months (1 to 24) and the amount.', 'error');
      return res.redirect(`/admin/gyms/${g.id}`);
    }
    const tday = today();
    // The paid period starts after whatever the gym already has (paid days or free trial), else today.
    const covered = [g.paid_until || '', billing.trialEnd(g, billingCfg)].sort().pop();
    const from = covered >= tday ? addDays(covered, 1) : tday;
    const until = addDays(addMonths(from, months), -1);
    tx(db, () => {
      db.prepare('UPDATE gyms SET paid_until = ? WHERE id = ?').run(until, g.id);
      db.prepare('INSERT INTO billing_events (gym_id, type, status, amount, payment_id) VALUES (?, ?, ?, ?, ?)')
        .run(g.id, 'MANUAL_PAYMENT', String(req.body.note || '').trim().slice(0, 80) || 'manual', amount, null);
    });
    logger.log(`[admin] ${req.admin.email} recorded ${amount} for gym ${g.id}: paid until ${until}`);
    flash(req, `Recorded. ${g.name} is paid until ${fmtDate(until)}.`);
    return res.redirect(`/admin/gyms/${g.id}`);
  });

  app.use((req, res) => render(req, res, '', V.errorPage(req.L || 'en', 404), 404));
  // eslint-disable-next-line no-unused-vars
  app.use((e, req, res, next) => {
    logger.error(`[error] ${req.method} ${req.path}`, e);
    if (res.headersSent) return;
    res.status(500).type('html').send(String(V.layout({
      L: req.L || 'en', title: '', gym: req.gym, csrf: req.session && req.session.csrf, body: V.errorPage(req.L || 'en', 500), waLive: wa.live,
    })));
  });

  return app;
}

module.exports = { createApp };
