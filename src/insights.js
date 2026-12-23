'use strict';
// Home-screen groupings: who renews when, and who has stopped coming.

const { diffDays } = require('./util');

// Renewal windows on Home, in the order they are shown. `from`/`to` are days left (inclusive).
const DUE_BUCKETS = [
  { key: 'ended', from: -Infinity, to: -1 },
  { key: 'today', from: 0, to: 0 },
  { key: 'd3', from: 1, to: 3 },
  { key: 'd7', from: 4, to: 7 },
  { key: 'd15', from: 8, to: 15 },
];

/**
 * Members whose plan ends in the next 15 days or has already ended, grouped by window.
 * Paused members are left out (their days are saved). Lists are sorted most urgent first.
 */
function renewalBuckets(members, today) {
  const out = Object.fromEntries(DUE_BUCKETS.map((b) => [b.key, []]));
  for (const m of members) {
    if (m.status === 'paused') continue;
    const n = diffDays(today, m.end_date);
    const b = DUE_BUCKETS.find((x) => n >= x.from && n <= x.to);
    if (b) out[b.key].push(m);
  }
  out.ended.sort((a, b) => (a.end_date < b.end_date ? 1 : -1)); // ended most recently first
  for (const k of ['today', 'd3', 'd7', 'd15']) out[k].sort((a, b) => (a.end_date < b.end_date ? -1 : 1));
  return out;
}

const AWAY_DAYS = 7;

/**
 * Members with a running plan who have not checked in for AWAY_DAYS or more (or never, if they joined that long ago).
 * Only meaningful for gyms that use check-in, so it returns null when the gym has no check-ins in the last 30 days.
 * `lastVisit` maps member id to their last check-in day.
 */
function awayMembers(members, lastVisit, today, usesCheckin) {
  if (!usesCheckin) return null;
  const out = [];
  for (const m of members) {
    if (m.status === 'paused' || m.end_date < today) continue;
    const last = lastVisit.get(m.id) || null;
    const since = diffDays(last || m.join_date, today);
    if (since >= AWAY_DAYS) out.push({ m, last, since });
  }
  return out.sort((a, b) => b.since - a.since);
}

// Which window Home opens on: the most urgent one that has someone in it.
const DEFAULT_ORDER = ['today', 'd3', 'ended', 'd7', 'd15'];
function defaultBucket(buckets) {
  return DEFAULT_ORDER.find((k) => buckets[k].length) || 'd3';
}

module.exports = {
  defaultBucket, DUE_BUCKETS, renewalBuckets, awayMembers, AWAY_DAYS,
};
