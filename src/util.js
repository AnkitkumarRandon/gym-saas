'use strict';
// Small helpers: India time, dates as 'YYYY-MM-DD' strings, phone numbers, money, HTML escaping.

const TZ = 'Asia/Kolkata';

/** Today's date in India as 'YYYY-MM-DD'. */
function todayIST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Current hour (0-23) in India. */
function hourIST(now = new Date()) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(now);
  return Number(h);
}

function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toUTC(s) {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(s, n) {
  return fromUTC(toUTC(s) + n * 86400000);
}

/** Add calendar months; clamps to the last day of the month (31 Jan + 1 month = 28/29 Feb). */
function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

/**
 * Last valid day of a membership that starts on `start` and runs `months` months.
 * Joining 1 Jan for 1 month is valid till 31 Jan.
 */
function planEnd(start, months) {
  return addDays(addMonths(start, months), -1);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function fmtDateTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(new Date(iso));
}

function inr(n) {
  return '₹' + Number(n || 0).toLocaleString('en-IN');
}

/**
 * Normalise an Indian mobile number to WhatsApp format: '91' + 10 digits (no plus).
 * Accepts '98765 43210', '+91-98765-43210', '098765 43210', '919876543210'.
 * Returns null when it isn't a valid Indian mobile number.
 */
function normalizePhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length !== 10 || !/^[6-9]/.test(d)) return null;
  return '91' + d;
}

function fmtPhone(p) {
  if (!p) return '';
  const d = p.startsWith('91') ? p.slice(2) : p;
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

// ---- HTML: a tagged template that escapes every value unless it is already safe HTML ----
class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
const raw = (s) => new Safe(String(s));

function esc(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(esc).join('');
  return String(v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += esc(v) + strings[i + 1]; });
  return new Safe(out);
}

module.exports = {
  todayIST, hourIST, isDate, addDays, addMonths, diffDays, planEnd, fmtDate, fmtDateTime,
  inr, normalizePhone, fmtPhone, html, raw, esc, Safe,
};
