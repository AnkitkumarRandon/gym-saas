'use strict';
/*
 * Member fees by UPI, straight to the gym. The owner types the gym's UPI ID once in Settings.
 * Each member gets a pay page (/pay/<token>) with a "Pay with UPI app" button and a QR code, and the
 * WhatsApp renewal reminder carries that page's link. The money goes from the member's UPI app to the
 * gym's own UPI ID: GymDesk never receives or holds it.
 *
 * UPI tells nobody but the two banks that a payment happened, so the app cannot confirm it by itself.
 * The owner checks their UPI app and taps "Mark paid", which renews the membership and records the payment.
 */

const crypto = require('node:crypto');

// name@bank, e.g. irondengym@okicici, 9876543210@ybl
const UPI_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,255}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;
const isUpiId = (s) => UPI_RE.test(String(s || '').trim());
const cleanUpiId = (s) => String(s || '').trim().replace(/\s+/g, '').toLowerCase();

/** The amount the member pays next: their current plan's price, else what they paid last time. */
function dueAmount(db, m) {
  const p = (m.plan_id && db.prepare('SELECT * FROM plans WHERE id = ? AND gym_id = ? AND active = 1').get(m.plan_id, m.gym_id))
    || db.prepare('SELECT * FROM plans WHERE gym_id = ? AND active = 1 AND months = ? ORDER BY price LIMIT 1').get(m.gym_id, m.plan_months);
  return Math.max(0, Math.round(p ? p.price : m.fee || 0));
}

/** upi://pay link that opens any UPI app with the gym, the amount and a note filled in. */
function upiLink({ upiId, payee, amount, note }) {
  const q = [
    ['pa', cleanUpiId(upiId)],
    ['pn', String(payee || '').slice(0, 50)],
    ...(amount > 0 ? [['am', `${Math.round(amount)}.00`]] : []),
    ['cu', 'INR'],
    ['tn', String(note || '').slice(0, 60)],
  ];
  return `upi://pay?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

const memberNote = (gym, m) => `${gym.name} fee ${m.name}`;

/** The member's pay-page token, made the first time it is needed. */
function payToken(db, m) {
  if (m.pay_token) return m.pay_token;
  const token = crypto.randomBytes(12).toString('hex');
  db.prepare('UPDATE members SET pay_token = ? WHERE id = ? AND pay_token IS NULL').run(token, m.id);
  const saved = db.prepare('SELECT pay_token FROM members WHERE id = ?').get(m.id).pay_token;
  m.pay_token = saved;
  return saved;
}

/** Address of the member's pay page, or '' when the gym has no UPI ID or the app has no public address. */
function payUrl(db, gym, m, base) {
  if (!gym.upi_id || !base) return '';
  return `${String(base).replace(/\/+$/, '')}/pay/${payToken(db, m)}`;
}

module.exports = {
  isUpiId, cleanUpiId, dueAmount, upiLink, memberNote, payToken, payUrl,
};
