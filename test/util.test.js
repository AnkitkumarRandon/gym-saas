'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const u = require('../src/util');

test('normalizePhone accepts common Indian formats', () => {
  for (const x of ['9876543210', '+91 98765 43210', '098765-43210', '919876543210', '91-9876543210']) {
    assert.equal(u.normalizePhone(x), '919876543210', x);
  }
  for (const x of ['12345', '5876543210', '', 'abc', '+1 415 555 0100']) assert.equal(u.normalizePhone(x), null, x);
  assert.equal(u.fmtPhone('919876543210'), '+91 98765 43210');
});

test('plan dates', () => {
  assert.equal(u.planEnd('2026-01-01', 1), '2026-01-31');
  assert.equal(u.planEnd('2026-01-31', 1), '2026-02-27');
  assert.equal(u.planEnd('2026-12-19', 3), '2027-03-18');
  assert.equal(u.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(u.diffDays('2026-12-19', '2026-12-22'), 3);
  assert.equal(u.fmtDate('2026-12-19'), '19 Dec 2026');
  assert.equal(u.isDate('2026-02-30'), false);
});

test('India date and money', () => {
  assert.equal(u.todayIST(new Date('2026-12-19T19:00:00Z')), '2026-12-20'); // 00:30 IST next day
  assert.equal(u.hourIST(new Date('2026-12-19T03:30:00Z')), 9);
  assert.equal(u.inr(130000), '₹1,30,000');
});

test('html escapes values', () => {
  assert.equal(String(u.html`<b>${'<script>'}</b>`), '<b>&lt;script&gt;</b>');
  assert.equal(String(u.html`${[u.html`<i>${'&'}</i>`]}`), '<i>&amp;</i>');
});
