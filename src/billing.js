'use strict';
/*
 * Gym-owner subscriptions with Cashfree (UPI Autopay, cards, e-mandate).
 *
 * Settings (.env): CASHFREE_APP_ID, CASHFREE_SECRET, CASHFREE_ENV=sandbox|production,
 * CASHFREE_WEBHOOK_SECRET (defaults to CASHFREE_SECRET), CASHFREE_API_VERSION (default 2025-01-01),
 * CASHFREE_PLAN_ID (optional: use a plan made in the Cashfree dashboard instead of the price below),
 * BILLING_PRICE (rupees a month, default 699), TRIAL_DAYS (default 14), GRACE_DAYS (default 3).
 * CASHFREE_AUTOPAY=on switches on UPI Autopay subscriptions (needs Cashfree's approval of Subscriptions on
 * your account). Until then (the default) owners pay one month at a time with a normal Cashfree payment
 * (UPI, card, net banking), and each payment adds a month to their paid period.
 * Without CASHFREE_APP_ID and CASHFREE_SECRET billing is off and every gym has full access.
 *
 * Access: a gym may use the app while its free trial runs, or while it is paid up (paid_until) plus GRACE_DAYS.
 * Cashfree tells us about mandates and charges through the webhook; the return page also re-reads the
 * subscription from Cashfree so the owner sees the result at once.
 */

const crypto = require('node:crypto');
const { addDays, addMonths, todayIST } = require('./util');

function billingConfig(env = process.env) {
  const appId = env.CASHFREE_APP_ID || '';
  const secret = env.CASHFREE_SECRET || '';
  const production = String(env.CASHFREE_ENV || 'sandbox').toLowerCase() === 'production';
  return {
    enabled: Boolean(appId && secret),
    appId,
    secret,
    webhookSecret: env.CASHFREE_WEBHOOK_SECRET || secret,
    production,
    apiBase: production ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg',
    apiVersion: env.CASHFREE_API_VERSION || '2025-01-01',
    planId: env.CASHFREE_PLAN_ID || '',
    price: Math.max(1, Math.round(Number(env.BILLING_PRICE || 699))),
    trialDays: Math.max(0, Math.round(Number(env.TRIAL_DAYS ?? 14))),
    graceDays: Math.max(0, Math.round(Number(env.GRACE_DAYS ?? 3))),
    autopay: String(env.CASHFREE_AUTOPAY || '').toLowerCase() === 'on',
  };
}

/** Trial end for a gym: stored, or worked out from when the gym signed up. */
function trialEnd(gym, cfg) {
  return gym.trial_ends_at || addDays(String(gym.created_at).slice(0, 10), cfg.trialDays);
}

/**
 * Where a gym stands: { access, state, trialEnd, paidUntil, daysLeft }.
 * state: off (billing not set up) | trial | active | grace | locked
 */
function accessFor(gym, cfg, today = todayIST()) {
  if (!cfg.enabled) return { access: true, state: 'off' };
  const tEnd = trialEnd(gym, cfg);
  const paid = gym.paid_until;
  if (paid && paid >= today) return { access: true, state: 'active', paidUntil: paid, trialEnd: tEnd };
  if (tEnd >= today) {
    return { access: true, state: 'trial', trialEnd: tEnd, daysLeft: Math.round((Date.parse(tEnd) - Date.parse(today)) / 864e5) };
  }
  const graceEnd = addDays(paid || tEnd, cfg.graceDays);
  if (graceEnd >= today) return { access: true, state: 'grace', paidUntil: paid, trialEnd: tEnd, graceEnd };
  return { access: false, state: 'locked', paidUntil: paid, trialEnd: tEnd };
}

/** Cashfree API client (fetch is injectable for tests). */
function createCashfree(cfg, { fetchImpl = globalThis.fetch } = {}) {
  async function call(method, path, body) {
    const res = await fetchImpl(cfg.apiBase + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': cfg.appId,
        'x-client-secret': cfg.secret,
        'x-api-version': cfg.apiVersion,
        'x-request-id': crypto.randomUUID(),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || `Cashfree HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }
  return {
    createSubscription: (body) => call('POST', '/subscriptions', body),
    getSubscription: (id) => call('GET', `/subscriptions/${encodeURIComponent(id)}`),
    cancelSubscription: (id) => call('POST', `/subscriptions/${encodeURIComponent(id)}/manage`, { subscription_id: id, action: 'CANCEL' }),
    createOrder: (body) => call('POST', '/orders', body),
    getOrder: (id) => call('GET', `/orders/${encodeURIComponent(id)}`),
  };
}

/** The request that starts a monthly subscription for a gym. */
function subscriptionRequest(gym, cfg, { appUrl, today = todayIST(), subscriptionId }) {
  // First automatic charge: when the trial ends, or tomorrow if it already has. 10:00 India time.
  const firstDay = [trialEnd(gym, cfg), addDays(today, 1)].sort().pop();
  const plan = cfg.planId ? { plan_id: cfg.planId } : {
    plan_name: 'GymDesk monthly',
    plan_type: 'PERIODIC',
    plan_amount: cfg.price,
    plan_max_amount: cfg.price,
    plan_intervals: 1,
    plan_interval_type: 'MONTH',
    plan_currency: 'INR',
    plan_note: `GymDesk for ${gym.name}`.slice(0, 100),
  };
  return {
    subscription_id: subscriptionId,
    customer_details: {
      customer_name: gym.owner_name,
      customer_email: gym.email,
      customer_phone: String(gym.owner_phone).replace(/^91/, ''),
    },
    plan_details: plan,
    authorization_details: { authorization_amount: 1, authorization_amount_refund: true, payment_methods: ['upi', 'card', 'enach'] },
    subscription_meta: { return_url: `${appUrl}/billing/return?sid=${encodeURIComponent(subscriptionId)}` },
    subscription_first_charge_time: `${firstDay}T10:00:00+05:30`,
    subscription_expiry_time: `${addDays(today, 3650)}T23:59:59+05:30`,
    subscription_tags: { gym_id: String(gym.id) },
  };
}

/** A one-time payment of `months` months for a gym (used while autopay is off). */
function orderRequest(gym, cfg, { appUrl, orderId, months = 1 }) {
  return {
    order_id: orderId,
    order_amount: cfg.price * months,
    order_currency: 'INR',
    customer_details: {
      customer_id: `gym${gym.id}`,
      customer_name: String(gym.owner_name || 'Gym owner').padEnd(3, ' ').slice(0, 100),
      customer_email: gym.email,
      customer_phone: String(gym.owner_phone).replace(/^91/, ''),
    },
    order_meta: { return_url: `${appUrl}/billing/paid?order_id=${encodeURIComponent(orderId)}` },
    order_note: `GymDesk ${months} month${months === 1 ? '' : 's'} for ${gym.name}`.slice(0, 200),
    order_tags: { gym_id: String(gym.id), months: String(months) },
  };
}

/**
 * Add `months` to a gym's paid period. It starts the day after what the gym already has
 * (paid days or free trial), or today if both have run out. Returns the new paid-until date.
 */
function extendPaid(db, gym, cfg, months, today = todayIST()) {
  const covered = [gym.paid_until || '', trialEnd(gym, cfg)].sort().pop();
  const from = covered >= today ? addDays(covered, 1) : today;
  const until = addDays(addMonths(from, months), -1);
  db.prepare('UPDATE gyms SET paid_until = ? WHERE id = ?').run(until, gym.id);
  return until;
}

/**
 * Credit a one-time order once Cashfree says it is paid (from the return page or the webhook, whichever
 * comes first). Safe to call twice: the second call changes nothing. Returns a short description.
 */
function applyOrderPaid(db, cfg, orderId, { amount, paymentId = null } = {}, today = todayIST()) {
  const order = db.prepare('SELECT * FROM billing_orders WHERE order_id = ?').get(String(orderId || ''));
  if (!order) return 'ignored: unknown order';
  if (order.status === 'PAID') return `order ${order.order_id} already credited`;
  if (!(Number(amount) >= order.amount)) return `ignored: order ${order.order_id} paid ${amount}, expected ${order.amount}`;
  const gym = db.prepare('SELECT * FROM gyms WHERE id = ?').get(order.gym_id);
  if (!gym) return 'ignored: gym deleted';
  let until = null;
  db.exec('BEGIN');
  try {
    // Mark first, inside the transaction, so a webhook and the return page arriving together credit it once.
    const r = db.prepare("UPDATE billing_orders SET status = 'PAID', payment_id = ?, paid_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE order_id = ? AND status != 'PAID'")
      .run(paymentId ? String(paymentId) : null, order.order_id);
    if (r.changes) {
      until = extendPaid(db, gym, cfg, order.months, today);
      db.prepare('INSERT INTO billing_events (gym_id, type, subscription_id, status, amount, payment_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(gym.id, 'ORDER_PAID', order.order_id, 'SUCCESS', Number(amount), paymentId ? String(paymentId) : null);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return until ? `gym ${gym.id} paid until ${until} (order ${order.order_id})` : `order ${order.order_id} already credited`;
}

/** True when the webhook really came from Cashfree: base64(HMAC-SHA256(timestamp + raw body, secret)). */
function verifyWebhook(cfg, { signature, timestamp, rawBody }, now = Date.now()) {
  if (!signature || !timestamp || !rawBody || !cfg.webhookSecret) return false;
  const ts = Number(timestamp);
  if (Number.isFinite(ts) && Math.abs(now - (ts < 1e12 ? ts * 1000 : ts)) > 15 * 60 * 1000) return false; // stale
  const expected = crypto.createHmac('sha256', cfg.webhookSecret).update(String(timestamp) + rawBody).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Pull subscription id and status out of any webhook version (2023-08-01, 2025-01-01, 2026-01-01). */
function readEvent(payload) {
  const d = (payload && payload.data) || {};
  const sd = d.subscription_details || (d.subscription_status_webhook && d.subscription_status_webhook.subscription_details) || {};
  return {
    type: String(payload && payload.type || ''),
    subscriptionId: d.subscription_id || sd.subscription_id || null,
    cfSubscriptionId: d.cf_subscription_id || sd.cf_subscription_id || null,
    subscriptionStatus: sd.subscription_status || d.subscription_status || null,
    paymentStatus: d.payment_status || null,
    paymentAmount: d.payment_amount ?? null,
    paymentId: d.cf_payment_id || d.payment_id || null,
  };
}

/** Apply a subscription status (from a webhook or from re-reading the subscription) to the gym. */
function applyStatus(db, gym, status, cfg, today = todayIST()) {
  if (!status) return;
  const updates = { sub_status: status };
  // Mandate approved: the owner keeps access until the first automatic charge is due.
  if (status === 'ACTIVE' && (!gym.paid_until || gym.paid_until < today)) {
    updates.paid_until = [trialEnd(gym, cfg), today].sort().pop();
  }
  const keys = Object.keys(updates);
  db.prepare(`UPDATE gyms SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => updates[k]), gym.id);
}

/** Handle one verified webhook. Returns a short description for the log. */
function handleWebhook(db, cfg, payload, today = todayIST()) {
  // One-time payments (Payment Gateway webhooks: PAYMENT_SUCCESS_WEBHOOK, PAYMENT_FAILED_WEBHOOK, ...).
  const d = (payload && payload.data) || {};
  if (d.order && d.order.order_id && d.payment) {
    const type = String(payload.type || '');
    if (type === 'PAYMENT_SUCCESS_WEBHOOK' && String(d.payment.payment_status).toUpperCase() === 'SUCCESS') {
      return applyOrderPaid(db, cfg, d.order.order_id, { amount: d.payment.payment_amount ?? d.order.order_amount, paymentId: d.payment.cf_payment_id }, today);
    }
    const order = db.prepare('SELECT * FROM billing_orders WHERE order_id = ?').get(String(d.order.order_id));
    if (order && order.status !== 'PAID') {
      db.prepare('UPDATE billing_orders SET status = ? WHERE order_id = ?').run(String(d.payment.payment_status || type).slice(0, 30), order.order_id);
    }
    return `order ${d.order.order_id}: ${type} ${d.payment.payment_status || ''}`.trim();
  }
  const ev = readEvent(payload);
  if (!ev.subscriptionId) return 'ignored: no subscription id';
  const gym = db.prepare('SELECT * FROM gyms WHERE sub_id = ?').get(ev.subscriptionId);
  if (!gym) return `ignored: unknown subscription ${ev.subscriptionId}`;
  db.prepare('INSERT INTO billing_events (gym_id, type, subscription_id, status, amount, payment_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(gym.id, ev.type, ev.subscriptionId, ev.paymentStatus || ev.subscriptionStatus, ev.paymentAmount, ev.paymentId);

  if (ev.type === 'SUBSCRIPTION_PAYMENT_SUCCESS') {
    // Only real monthly charges extend access; the ₹1 authorisation (refunded) does not.
    if (Number(ev.paymentAmount) >= cfg.price) {
      if (ev.paymentId && db.prepare('SELECT COUNT(*) c FROM billing_events WHERE payment_id = ? AND type = ?').get(ev.paymentId, ev.type).c > 1) {
        return 'duplicate payment event';
      }
      const from = gym.paid_until && gym.paid_until > today ? gym.paid_until : today;
      db.prepare("UPDATE gyms SET paid_until = ?, sub_status = 'ACTIVE' WHERE id = ?").run(addMonths(from, 1), gym.id);
      return `gym ${gym.id} paid until ${addMonths(from, 1)}`;
    }
    return 'authorisation payment';
  }
  if (ev.subscriptionStatus) applyStatus(db, gym, ev.subscriptionStatus, cfg, today);
  return `gym ${gym.id} ${ev.type} ${ev.subscriptionStatus || ev.paymentStatus || ''}`.trim();
}

module.exports = {
  billingConfig, accessFor, trialEnd, createCashfree, subscriptionRequest, verifyWebhook, readEvent, applyStatus, handleWebhook,
  orderRequest, extendPaid, applyOrderPaid,
};
