'use strict';
/*
 * Member fee autopay (UPI Autopay, card or bank e-mandate) through each gym's OWN Cashfree account.
 *
 * Why the gym's own account: the money a member pays goes straight from Cashfree to that gym's bank.
 * GymDesk never receives or holds members' money, so it does not act as a payment aggregator.
 *
 * Server setting (.env): MEMBER_PAY_KEY, a long random string (openssl rand -hex 32). It encrypts the
 * Cashfree secret each gym pastes in Settings. Without it the feature is off and nothing shows.
 * Per gym (Settings > Member autopay): Cashfree App ID, Secret key, sandbox or production, and an on/off switch.
 *
 * Flow: owner taps "Set up autopay" on a member -> we create a Cashfree subscription on the gym's account ->
 * the member gets a link (/pay/<token>) on WhatsApp, opens it and approves the mandate in their UPI app ->
 * on each charge Cashfree tells us (webhook /webhooks/cashfree/members/<gym id>, and a daily check as backup)
 * and the membership is renewed for the plan's months, with the payment recorded as "Autopay".
 * A failed charge shows on Home under "Autopay failed".
 */

const crypto = require('node:crypto');
const { createCashfree, verifyWebhook } = require('./billing');
const { renewMember } = require('./members');
const { addDays, todayIST } = require('./util');

const RUNNING = ['ACTIVE', 'BANK_APPROVAL_PENDING', 'ON_HOLD', 'INITIALIZED'];

function memberPayConfig(env = process.env) {
  const k = String(env.MEMBER_PAY_KEY || '');
  return {
    enabled: k.length >= 32,
    key: k.length >= 32 ? crypto.createHash('sha256').update(k).digest() : null,
    apiVersion: env.CASHFREE_API_VERSION || '2025-01-01',
  };
}

function encryptSecret(cfg, plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cfg.key, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`;
}

function decryptSecret(cfg, enc) {
  if (!enc || !String(enc).startsWith('v1:')) return null;
  try {
    const buf = Buffer.from(String(enc).slice(3), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', cfg.key, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null; // wrong MEMBER_PAY_KEY or damaged value
  }
}

const connected = (gym) => Boolean(gym && gym.cf_app_id && gym.cf_secret_enc);
/** The gym has linked Cashfree and switched member autopay on. */
const ready = (cfg, gym) => Boolean(cfg.enabled && connected(gym) && gym.member_pay_on);

/** The Cashfree settings for one gym's own account (null if not linked or the secret can't be read). */
function gymCashfreeCfg(cfg, gym) {
  if (!cfg.enabled || !connected(gym)) return null;
  const secret = decryptSecret(cfg, gym.cf_secret_enc);
  if (!secret) return null;
  const production = gym.cf_env === 'production';
  return {
    appId: gym.cf_app_id,
    secret,
    webhookSecret: secret,
    production,
    apiBase: production ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg',
    apiVersion: cfg.apiVersion,
  };
}

function clientFor(cfg, gym, opts) {
  const c = gymCashfreeCfg(cfg, gym);
  return c ? createCashfree(c, opts) : null;
}

/** True if Cashfree accepts the keys. Asking for a made-up subscription gives 404 with good keys, 401/403 with bad ones. */
async function keysWork(client) {
  try {
    await client.getSubscription('gymdesk-key-check');
    return true;
  } catch (e) {
    return !(e.status === 401 || e.status === 403);
  }
}

/** First automatic charge: the day after the current plan ends, and never earlier than tomorrow. */
function firstChargeDate(member, today = todayIST()) {
  return [addDays(member.end_date, 1), addDays(today, 1)].sort().pop();
}

function subscriptionRequest(gym, member, {
  amount, months, email, appUrl, subscriptionId, token, today = todayIST(),
}) {
  const first = firstChargeDate(member, today);
  return {
    subscription_id: subscriptionId,
    customer_details: {
      customer_name: member.name,
      customer_email: email || gym.email, // Cashfree requires an email; members often have none, so the gym's is used
      customer_phone: String(member.phone).replace(/^91/, ''),
    },
    plan_details: {
      plan_name: `${gym.name} ${months === 1 ? 'monthly' : `${months} months`}`.slice(0, 40),
      plan_type: 'PERIODIC',
      plan_amount: amount,
      plan_max_amount: amount,
      plan_intervals: months,
      plan_interval_type: 'MONTH',
      plan_currency: 'INR',
      plan_note: `${gym.name} membership for ${member.name}`.slice(0, 100),
    },
    authorization_details: { authorization_amount: 1, authorization_amount_refund: true, payment_methods: ['upi', 'card', 'enach'] },
    subscription_meta: { return_url: `${appUrl}/pay/${token}/return` },
    subscription_first_charge_time: `${first}T10:00:00+05:30`,
    subscription_expiry_time: `${addDays(today, 3650)}T23:59:59+05:30`,
    subscription_tags: { gym_id: String(gym.id), member_id: String(member.id) },
  };
}

/** The member's latest autopay (any status), or null. */
function currentSub(db, memberId) {
  return db.prepare('SELECT * FROM member_subs WHERE member_id = ? ORDER BY id DESC LIMIT 1').get(memberId) || null;
}

const isRunning = (sub) => Boolean(sub && RUNNING.includes(sub.status));
/** Autopay is on and its last charge did not fail: the member doesn't need a "please renew" reminder. */
const coveredByAutopay = (sub) => Boolean(sub && sub.status === 'ACTIVE' && !failedNow(sub));
/** The latest charge failed and nothing has been paid since. */
const failedNow = (sub) => Boolean(sub && sub.failed_on && (!sub.last_paid_on || sub.failed_on >= sub.last_paid_on));

function setStatus(db, sub, status) {
  if (!status || status === sub.status) return;
  db.prepare("UPDATE member_subs SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, sub.id);
  sub.status = status;
}

/**
 * A successful charge: renew the membership once per Cashfree payment id. Returns 'renewed', 'duplicate',
 * 'small' (the ₹1 check payment, refunded by Cashfree) or 'no member'.
 */
function recordCharge(db, sub, { paymentId, amount }, today = todayIST()) {
  if (Number(amount) < sub.amount) return 'small';
  const member = sub.member_id && db.prepare('SELECT * FROM members WHERE id = ?').get(sub.member_id);
  if (!member) return 'no member';
  try {
    db.prepare("INSERT INTO member_pay_events (gym_id, member_sub_id, type, payment_id, status, amount) VALUES (?, ?, 'PAID', ?, 'SUCCESS', ?)")
      .run(sub.gym_id, sub.id, String(paymentId || `${sub.sub_id}-${today}`), Number(amount));
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) return 'duplicate';
    throw e;
  }
  renewMember(db, member, today, {
    months: sub.months, amount: Math.round(Number(amount)), note: 'Autopay', graceDays: 15,
  });
  db.prepare("UPDATE member_subs SET last_paid_on = ?, failed_on = NULL, fail_reason = NULL, status = 'ACTIVE', updated_at = datetime('now') WHERE id = ?")
    .run(today, sub.id);
  return 'renewed';
}

function recordFailure(db, sub, { reason, paymentId }, today = todayIST()) {
  db.prepare("INSERT INTO member_pay_events (gym_id, member_sub_id, type, payment_id, status) VALUES (?, ?, 'FAILED', ?, ?)")
    .run(sub.gym_id, sub.id, paymentId ? String(paymentId) : null, String(reason || '').slice(0, 200));
  db.prepare("UPDATE member_subs SET failed_on = ?, fail_reason = ?, updated_at = datetime('now') WHERE id = ?")
    .run(today, String(reason || 'Charge failed').slice(0, 200), sub.id);
}

/** Handle one webhook from a gym's Cashfree account (already verified). Returns a line for the log. */
function handleWebhook(db, gym, payload, today = todayIST()) {
  const d = (payload && payload.data) || {};
  const sd = d.subscription_details || {};
  const type = String((payload && payload.type) || '');
  const sid = d.subscription_id || sd.subscription_id;
  const sub = sid && db.prepare('SELECT * FROM member_subs WHERE sub_id = ? AND gym_id = ?').get(String(sid), gym.id);
  if (!sub) return `ignored: unknown subscription ${sid || ''}`.trim();
  if (type === 'SUBSCRIPTION_PAYMENT_SUCCESS') {
    if (d.payment_type && d.payment_type !== 'CHARGE') return 'authorisation payment';
    return `sub ${sub.id}: ${recordCharge(db, sub, { paymentId: d.cf_payment_id || d.payment_id, amount: d.payment_amount }, today)}`;
  }
  if (type === 'SUBSCRIPTION_PAYMENT_FAILED') {
    if (d.payment_type && d.payment_type !== 'CHARGE') return 'authorisation failed';
    const reason = (d.failure_details && d.failure_details.failure_reason) || d.payment_status || 'Charge failed';
    recordFailure(db, sub, { reason, paymentId: d.cf_payment_id || d.payment_id }, today);
    return `sub ${sub.id}: charge failed`;
  }
  const status = sd.subscription_status || d.subscription_status;
  if (status) setStatus(db, sub, status);
  return `sub ${sub.id}: ${type} ${status || ''}`.trim();
}

/** Webhook check with the gym's own secret (Cashfree signs with the merchant's secret key). */
function verifyGymWebhook(cfg, gym, headers) {
  const c = gymCashfreeCfg(cfg, gym);
  return Boolean(c && verifyWebhook(c, headers));
}

/**
 * Ask Cashfree for the subscription and its payments: status, every successful charge (renews once each),
 * and a failed charge newer than the last success. Backup for webhooks that never arrive.
 */
async function syncSub(db, client, sub, today = todayIST()) {
  const out = { status: sub.status, renewed: 0, failed: false };
  const s = await client.getSubscription(sub.sub_id);
  setStatus(db, sub, s && s.subscription_status);
  out.status = sub.status;
  if (!['ACTIVE', 'ON_HOLD', 'CANCELLED', 'COMPLETED', 'EXPIRED'].includes(sub.status)) return out;
  const payments = await client.getPayments(sub.sub_id).catch(() => []);
  const charges = (Array.isArray(payments) ? payments : []).filter((p) => p.payment_type === 'CHARGE');
  let lastOk = '';
  let lastFail = null;
  for (const p of charges) {
    const when = String(p.payment_initiated_date || p.payment_schedule_date || '').slice(0, 10);
    if (p.payment_status === 'SUCCESS') {
      if (recordCharge(db, sub, { paymentId: p.cf_payment_id || p.payment_id, amount: p.payment_amount }, today) === 'renewed') out.renewed += 1;
      if (when > lastOk) lastOk = when;
    } else if (p.payment_status === 'FAILED' && (!lastFail || when > lastFail.when)) {
      lastFail = { when, p };
    }
  }
  const fresh = db.prepare('SELECT * FROM member_subs WHERE id = ?').get(sub.id);
  if (lastFail && lastFail.when >= lastOk && !(fresh.failed_on && fresh.failed_on >= lastFail.when)) {
    recordFailure(db, fresh, { reason: (lastFail.p.failure_details && lastFail.p.failure_details.failure_reason) || 'Charge failed', paymentId: lastFail.p.cf_payment_id }, today);
    out.failed = true;
  }
  return out;
}

/** Daily: check every running autopay of every gym that has member autopay set up. */
async function syncAll(db, cfg, { today = todayIST(), makeClient = (gym) => clientFor(cfg, gym), logger = console } = {}) {
  if (!cfg.enabled) return { checked: 0, renewed: 0, failed: 0 };
  const sum = { checked: 0, renewed: 0, failed: 0 };
  const subs = db.prepare("SELECT s.*, g.id AS g_id FROM member_subs s JOIN gyms g ON g.id = s.gym_id WHERE s.status IN ('ACTIVE', 'ON_HOLD', 'BANK_APPROVAL_PENDING', 'INITIALIZED') AND g.cf_secret_enc IS NOT NULL").all();
  const clients = new Map();
  for (const sub of subs) {
    if (!clients.has(sub.gym_id)) clients.set(sub.gym_id, makeClient(db.prepare('SELECT * FROM gyms WHERE id = ?').get(sub.gym_id)));
    const client = clients.get(sub.gym_id);
    if (!client) continue;
    try {
      const r = await syncSub(db, client, sub, today);
      sum.checked += 1;
      sum.renewed += r.renewed;
      if (r.failed) sum.failed += 1;
    } catch (e) {
      logger.error(`[member-autopay] check of ${sub.sub_id} failed: ${e.message}`);
    }
  }
  return sum;
}

module.exports = {
  memberPayConfig, encryptSecret, decryptSecret, connected, ready, gymCashfreeCfg, clientFor, keysWork,
  firstChargeDate, subscriptionRequest, currentSub, isRunning, coveredByAutopay, failedNow,
  recordCharge, recordFailure, handleWebhook, verifyGymWebhook, syncSub, syncAll,
};
