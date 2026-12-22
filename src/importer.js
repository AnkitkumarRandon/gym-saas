'use strict';
// Bulk member import: the owner pastes rows copied from Excel, Google Sheets or a typed list.
// Columns (in this order, or any order with a header row): Name, Phone, Valid till, Fee.
// Valid till and Fee are optional; without a date the chosen plan starts today.

const { normalizePhone, isDate, planEnd } = require('./util');

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const MAX_ROWS = 1000;

/** Read a date the way Indian sheets write it: 31/01/2027, 31-1-27, 31.01.2027, 31 Jan 2027, 2027-01-31. */
function parseDate(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (isDate(s)) return s;
  let d; let m; let y;
  let x = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
  if (x) [, d, m, y] = x;
  else {
    x = s.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3,9})[\s\-/.,]*(\d{2}|\d{4})$/);
    if (!x || !MONTHS[x[2].slice(0, 4).toLowerCase()] && !MONTHS[x[2].slice(0, 3).toLowerCase()]) return null;
    [, d, , y] = x;
    m = MONTHS[x[2].slice(0, 4).toLowerCase()] || MONTHS[x[2].slice(0, 3).toLowerCase()];
  }
  if (String(y).length === 2) y = `20${y}`;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isDate(iso) ? iso : null;
}

function splitLine(line) {
  if (line.includes('\t')) return line.split('\t');
  // Commas: a quoted cell may hold a comma.
  const out = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const HEADER = {
  name: /^(full )?name|member/i,
  phone: /phone|mobile|whatsapp|number|contact/i,
  end: /valid|till|expir|end|due|renew/i,
  fee: /fee|amount|price|paid|rs|₹/i,
};

/**
 * @returns {{ rows: Array<{line, name, phone, end_date, fee}>, errors: Array<{line, text, reason}> }}
 */
function parseImport(text, { today, months = 1, fee = 0 }) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/^\uFEFF/, '')).filter((l) => l.trim());
  const rows = [];
  const errors = [];
  let cols = { name: 0, phone: 1, end: 2, fee: 3 };
  lines.slice(0, MAX_ROWS + 1).forEach((lineText, i) => {
    const cells = splitLine(lineText).map((c) => c.trim());
    if (i === 0 && !cells.some((c) => normalizePhone(c))) {
      // A header row: map the columns by their names.
      const found = {};
      cells.forEach((c, idx) => {
        for (const [k, re] of Object.entries(HEADER)) if (found[k] === undefined && re.test(c)) { found[k] = idx; break; }
      });
      if (found.name !== undefined && found.phone !== undefined) cols = found;
      return;
    }
    const line = i + 1;
    const name = String(cells[cols.name] || '').slice(0, 80);
    const phone = normalizePhone(cells[cols.phone]);
    const endRaw = cols.end === undefined ? '' : cells[cols.end] || '';
    const feeRaw = cols.fee === undefined ? '' : String(cells[cols.fee] || '').replace(/[₹,\s]|rs\.?/gi, '');
    if (!name) return errors.push({ line, text: lineText, reason: 'no name' });
    if (!phone) return errors.push({ line, text: lineText, reason: 'phone number is not a 10-digit Indian mobile' });
    const end = endRaw ? parseDate(endRaw) : planEnd(today, months);
    if (!end) return errors.push({ line, text: lineText, reason: `date "${endRaw}" not understood (use 31/01/2027)` });
    const f = feeRaw === '' || Number.isNaN(Number(feeRaw)) ? fee : Math.min(1000000, Math.max(0, Math.round(Number(feeRaw))));
    return rows.push({
      line, name, phone, end_date: end, fee: f,
    });
  });
  if (lines.length > MAX_ROWS + 1) errors.push({ line: MAX_ROWS + 2, text: '', reason: `only the first ${MAX_ROWS} rows are read at a time` });
  return { rows, errors };
}

module.exports = { parseImport, parseDate };
