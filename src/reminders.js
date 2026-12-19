'use strict';
// Daily renewal reminders: WhatsApp the member and the gym owner before a membership ends
// (3 days before by default, set per gym in Settings).

const { getMeta, setMeta } = require('./db');
const { addDays, diffDays, fmtDate, todayIST, hourIST } = require('./util');
const { sendAndLog } = require('./whatsapp');

function memberText(gym, m, left, today) {
  if (left < 0) {
    return gym.lang === 'hi'
      ? `नमस्ते ${m.name}, ${gym.name} में आपकी मेंबरशिप ${fmtDate(m.end_date)} को खत्म हो गई है। ट्रेनिंग फिर शुरू करने के लिए कृपया फ़्रंट डेस्क पर रिन्यू कराएँ।`
      : `Hi ${m.name}, your ${gym.name} membership ended on ${fmtDate(m.end_date)}. Please renew at the front desk to start training again.`;
  }
  if (gym.lang === 'hi') {
    const when = left === 0 ? 'आज' : left === 1 ? 'कल' : `${left} दिन में`;
    return `नमस्ते ${m.name}, ${gym.name} में आपकी मेंबरशिप ${when} (${fmtDate(m.end_date)}) खत्म हो रही है। `
      + 'बिना रुकावट ट्रेनिंग जारी रखने के लिए कृपया फ़्रंट डेस्क पर रिन्यू कराएँ। जिम में मिलते हैं!';
  }
  const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`;
  return `Hi ${m.name}, your ${gym.name} membership ends ${when} (${fmtDate(m.end_date)}). `
    + 'Please renew at the front desk to keep training without a break. See you at the gym!';
}

/** Send one member their renewal reminder now (the "Send renewal reminder" button). */
async function remindMember(db, wa, gym, m, today = todayIST()) {
  const left = diffDays(today, m.end_date);
  return sendAndLog(db, wa, {
    gymId: gym.id, memberId: m.id, to: m.phone, kind: 'reminder_member', lang: gym.lang,
    text: memberText(gym, m, left, today), params: [m.name, gym.name, fmtDate(m.end_date), Math.max(0, left)],
  });
}

function ownerText(gym, rows, today) {
  const list = rows.map((m) => `${m.name} (${fmtDate(m.end_date)}, ${diffDays(today, m.end_date)} days)`);
  return `Hi ${gym.owner_name}, ${rows.length} membership${rows.length > 1 ? 's' : ''} at ${gym.name} `
    + `end soon:\n${list.join('\n')}\nThey have been sent a renewal reminder on WhatsApp.`;
}

/**
 * Find active (not paused) members whose membership ends within the gym's reminder window and who have not
 * been reminded for this end date yet. Sends each one a reminder and the owner one summary per gym.
 */
async function runReminders(db, wa, today = todayIST()) {
  const gyms = db.prepare('SELECT * FROM gyms').all();
  const summary = { members: 0, owners: 0 };

  for (const gym of gyms) {
    const until = addDays(today, gym.reminder_days);
    const due = db.prepare(`SELECT * FROM members m
      WHERE m.gym_id = ? AND m.status = 'active' AND m.end_date >= ? AND m.end_date <= ?
        AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.member_id = m.id AND r.end_date = m.end_date)
      ORDER BY m.end_date, m.name`).all(gym.id, today, until);
    if (!due.length) continue;

    for (const m of due) {
      // Record first so a crash mid-run can never send the same reminder twice.
      db.prepare('INSERT OR IGNORE INTO reminders (member_id, end_date) VALUES (?, ?)').run(m.id, m.end_date);
      await remindMember(db, wa, gym, m, today);
      summary.members += 1;
    }

    await sendAndLog(db, wa, {
      gymId: gym.id, to: gym.owner_phone, kind: 'reminder_owner', lang: 'en',
      text: ownerText(gym, due, today),
      params: [gym.owner_name, due.length, due.map((m) => `${m.name} (${fmtDate(m.end_date)})`).join(', ')],
    });
    summary.owners += 1;
  }
  return summary;
}

/** Runs reminders once a day, at or after REMINDER_HOUR_IST (default 9 AM India time). */
function startReminderScheduler(db, wa, {
  hour = 9, everyMs = 10 * 60 * 1000, logger = console, onDaily = null,
} = {}) {
  let running = false;
  const tick = async () => {
    if (running) return;
    const now = new Date();
    const today = todayIST(now);
    if (hourIST(now) < hour || getMeta(db, 'reminders_last_run') === today) return;
    running = true;
    try {
      setMeta(db, 'reminders_last_run', today);
      if (onDaily) {
        try { onDaily(today); } catch (e) { logger.error('[daily] failed', e); }
      }
      const s = await runReminders(db, wa, today);
      logger.log(`[reminders] ${today}: ${s.members} member reminders, ${s.owners} owner summaries`);
    } catch (e) {
      logger.error('[reminders] failed', e);
    } finally {
      running = false;
    }
  };
  tick();
  return setInterval(tick, everyMs);
}

module.exports = {
  runReminders, startReminderScheduler, memberText, ownerText, remindMember,
};
