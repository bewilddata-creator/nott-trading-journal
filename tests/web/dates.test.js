import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tradingDate, formatDateLong } from '../../web/js/dates.js';

const TABLE = [
  ['2026-12-09T06:30:00+07:00', '2026-12-08'],
  ['2026-12-09T06:59:59+07:00', '2026-12-08'],
  ['2026-12-09T07:00:00+07:00', '2026-12-09'],
  ['2026-12-09T23:59:00+07:00', '2026-12-09'],
  ['2027-01-01T06:59:00+07:00', '2026-12-31'],
  ['2027-03-01T06:00:00+07:00', '2027-02-28']
];

test('tradingDate applies the 07:00 Bangkok day start', () => {
  for (const [iso, expected] of TABLE) {
    assert.equal(tradingDate(new Date(iso)), expected, iso);
  }
});

test('formatDateLong formats yyyy-MM-dd as d MMM yyyy', () => {
  assert.equal(formatDateLong('2026-12-05'), '5 Dec 2026');
  assert.equal(formatDateLong('2027-01-31'), '31 Jan 2027');
});

test('addDays crosses month and year boundaries', async () => {
  const { addDays } = await import('../../web/js/dates.js');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
});

test('daysBetween counts whole days, possibly negative', async () => {
  const { daysBetween } = await import('../../web/js/dates.js');
  assert.equal(daysBetween('2026-12-01', '2026-12-09'), 8);
  assert.equal(daysBetween('2026-12-09', '2026-12-01'), -8);
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
});

test('formatDateLong tolerates bad input', () => {
  assert.equal(formatDateLong(45000), '45000');
  assert.equal(formatDateLong(null), '');
  assert.equal(formatDateLong('garbage'), 'garbage');
});
