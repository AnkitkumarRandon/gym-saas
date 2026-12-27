'use strict';
// Membership rules: add, renew, pause/resume (pausing extends the end date), check-in, status.

const { tx } = require('./db');
const { addDays, diffDays, planEnd } = require('./util');

/** active | ending | expired | paused */
function memberState(m, today, reminderDays = 3) {
  if (m.status === 'paused') return 'paused';
  if (m.end_date < today) return 'expired';
  if (diffDays(today, m.end_date) <= reminderDays) return 'ending';
  return 'active';
}

function daysLeft(m, today) {
  return diffDays(today, m.end_date);
}

function createMember(db, gymId, data) {
  return tx(db, () => {
    const end = data.end_date || planEnd(data.join_date, data.plan_months);
    const r = db.prepare(`INSERT INTO members (gym_id, name, phone, photo, join_date, plan_id, plan_months, fee, end_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      gymId, data.name, data.phone, data.photo || null, data.join_date, data.plan_id || null,
      data.plan_months, data.fee || 0, end, data.notes || null,
    );
    const id = Number(r.lastInsertRowid);
    if (data.fee > 0) {
      db.prepare('INSERT INTO payments (gym_id, member_id, amount, months, paid_on, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(gymId, id, data.fee, data.plan_months, data.join_date, 'Joining');
    }
    return id;
  });
}

function getMember(db, gymId, id) {
  return db.prepare('SELECT * FROM members WHERE id = ? AND gym_id = ?').get(Number(id), gymId) || null;
}

/** Pause a running membership. Returns true, false (already paused) or 'expired' (nothing left to save). */
function pauseMember(db, member, today) {
  if (member.status === 'paused') return false;
  // Pausing after the end date and resuming later would push the end date forward: free days.
  if (member.end_date < today) return 'expired';
  tx(db, () => {
    db.prepare("UPDATE members SET status = 'paused', paused_on = ? WHERE id = ?").run(today, member.id);
    db.prepare('INSERT INTO pauses (member_id, paused_on) VALUES (?, ?)').run(member.id, today);
  });
  return true;
}

/** Resume: the days spent paused are added to the end date. Returns days added, or null if not paused. */
function resumeMember(db, member, today) {
  if (member.status !== 'paused') return null;
  const days = Math.max(0, diffDays(member.paused_on, today));
  const newEnd = addDays(member.end_date, days);
  tx(db, () => {
    db.prepare("UPDATE members SET status = 'active', paused_on = NULL, end_date = ? WHERE id = ?").run(newEnd, member.id);
    db.prepare('UPDATE pauses SET resumed_on = ?, days_added = ? WHERE member_id = ? AND resumed_on IS NULL')
      .run(today, days, member.id);
  });
  return days;
}

/**
 * Renew for another plan period. If the membership is still running, the new period starts the day after
 * it ends; if it already expired, it starts today (or right after the end, within graceDays). Records the payment.
 */
function renewMember(db, member, today, {
  months, amount, planId, note = 'Renewal', graceDays = 0,
} = {}) {
  const m = months || member.plan_months;
  const fee = amount === undefined ? member.fee : amount;
  // graceDays: an autopay charge that lands a few days late (bank retry) still pays for the period that
  // started the day after the old plan ended, so the member's dates don't drift.
  const start = member.end_date >= addDays(today, -graceDays) ? addDays(member.end_date, 1) : today;
  const newEnd = planEnd(start, m);
  tx(db, () => {
    db.prepare('UPDATE members SET end_date = ?, plan_months = ?, fee = ?, plan_id = COALESCE(?, plan_id) WHERE id = ?')
      .run(newEnd, m, fee, planId || null, member.id);
    if (fee > 0) {
      db.prepare('INSERT INTO payments (gym_id, member_id, amount, months, paid_on, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(member.gym_id, member.id, fee, m, today, note);
    }
  });
  return newEnd;
}

/** Add free days to a membership (a gift, or days the gym was closed). Returns the new end date. */
function extendMember(db, member, days) {
  const n = Math.round(Number(days));
  if (!(n >= 1 && n <= 90)) return null;
  const newEnd = addDays(member.end_date, n);
  db.prepare('UPDATE members SET end_date = ? WHERE id = ?').run(newEnd, member.id);
  return newEnd;
}

/** Mark attendance for today. Returns 'ok', 'already', 'expired' or 'paused'. */
function checkIn(db, member, today) {
  const state = memberState(member, today);
  if (state === 'expired' || state === 'paused') return state;
  const r = db.prepare('INSERT OR IGNORE INTO checkins (gym_id, member_id, day) VALUES (?, ?, ?)')
    .run(member.gym_id, member.id, today);
  return r.changes ? 'ok' : 'already';
}

module.exports = {
  memberState, daysLeft, createMember, getMember, pauseMember, resumeMember, renewMember, checkIn, extendMember,
};
