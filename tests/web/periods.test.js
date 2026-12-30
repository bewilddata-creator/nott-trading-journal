import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inRange, monthRange, periodRange, quickRange, withCustomDate, customLabel, QUICK_PICKS } from '../../web/js/analytics/periods.js';

test('periodRange today', () => {
  assert.deepEqual(periodRange('today', '2026-12-10'), { from: '2026-12-10', to: '2026-12-10', label: '10 Dec 2026' });
});

test('periodRange week runs Sunday to Saturday', () => {
  // Wednesday
  assert.deepEqual(periodRange('week', '2026-12-09'), { from: '2026-12-06', to: '2026-12-12', label: '6 Dec 2026 – 12 Dec 2026' });
  // Sunday starts the week
  assert.deepEqual(periodRange('week', '2026-12-06'), { from: '2026-12-06', to: '2026-12-12', label: '6 Dec 2026 – 12 Dec 2026' });
  // Saturday ends the week
  assert.deepEqual(periodRange('week', '2026-12-12'), { from: '2026-12-06', to: '2026-12-12', label: '6 Dec 2026 – 12 Dec 2026' });
});

test('periodRange week across a year end', () => {
  assert.deepEqual(periodRange('week', '2026-12-31'), { from: '2026-12-27', to: '2027-01-02', label: '27 Dec 2026 – 2 Jan 2027' });
});

test('periodRange month covers the whole month', () => {
  assert.deepEqual(periodRange('month', '2028-02-10'), { from: '2028-02-01', to: '2028-02-29', label: '1 Feb 2028 – 29 Feb 2028' });
  assert.deepEqual(periodRange('month', '2027-02-28'), { from: '2027-02-01', to: '2027-02-28', label: '1 Feb 2027 – 28 Feb 2027' });
  assert.deepEqual(periodRange('month', '2026-04-15'), { from: '2026-04-01', to: '2026-04-30', label: '1 Apr 2026 – 30 Apr 2026' });
  assert.deepEqual(periodRange('month', '2026-12-31'), { from: '2026-12-01', to: '2026-12-31', label: '1 Dec 2026 – 31 Dec 2026' });
});

test('monthRange', () => {
  assert.deepEqual(monthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(monthRange('2026-04'), { from: '2026-04-01', to: '2026-04-30' });
});

test('inRange is an inclusive string comparison', () => {
  assert.equal(inRange('2026-12-06', '2026-12-06', '2026-12-12'), true);
  assert.equal(inRange('2026-12-12', '2026-12-06', '2026-12-12'), true);
  assert.equal(inRange('2026-12-05', '2026-12-06', '2026-12-12'), false);
  assert.equal(inRange('2026-12-13', '2026-12-06', '2026-12-12'), false);
});

test('periodRange year covers the whole trading year', () => {
  assert.deepEqual(periodRange('year', '2026-03-05'), { from: '2026-01-01', to: '2026-12-31', label: '1 Jan 2026 – 31 Dec 2026' });
});

test('periodRange custom uses the chosen dates, swapped when From is after To', () => {
  const want = { from: '2026-10-01', to: '2026-12-15', label: '1 Oct 2026 – 15 Dec 2026' };
  assert.deepEqual(periodRange('custom', '2026-12-30', { from: '2026-10-01', to: '2026-12-15' }), want);
  assert.deepEqual(periodRange('custom', '2026-12-30', { from: '2026-12-15', to: '2026-10-01' }), want);
});

test('periodRange custom without dates is the last 30 days', () => {
  assert.deepEqual(periodRange('custom', '2026-12-30', null), { from: '2026-12-01', to: '2026-12-30', label: '1 Dec 2026 – 30 Dec 2026' });
});

test('quick picks are listed in order', () => {
  assert.deepEqual(QUICK_PICKS.map(([, label]) => label), ['Last 30 days', 'Last month', 'Last year', 'All time']);
});

test('quickRange: last 30 days, last month, last year', () => {
  assert.deepEqual(quickRange('last30', '2027-01-10'), { from: '2026-12-12', to: '2027-01-10' });
  assert.deepEqual(quickRange('lastMonth', '2027-01-10'), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(quickRange('lastMonth', '2028-03-31'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(quickRange('lastYear', '2027-01-10'), { from: '2026-01-01', to: '2026-12-31' });
});

test('quickRange all time starts at the earliest trade or fee date', () => {
  const data = {
    trades: [{ date_opened: '2025-03-04', date_sold: '2025-03-09' }, { date_opened: '2026-01-01', date_sold: '' }],
    fees: [{ date: '2025-02-28' }, { date: '' }],
  };
  assert.deepEqual(quickRange('all', '2026-12-30', data), { from: '2025-02-28', to: '2026-12-30' });
  assert.deepEqual(quickRange('all', '2026-12-30', { trades: [{ date_opened: '', date_sold: '2024-05-05' }], fees: [] }), { from: '2024-05-05', to: '2026-12-30' });
});

test('quickRange all time with no data, or only later dates, is today', () => {
  const today = { from: '2026-12-30', to: '2026-12-30' };
  assert.deepEqual(quickRange('all', '2026-12-30', { trades: [], fees: [] }), today);
  assert.deepEqual(quickRange('all', '2026-12-30', null), today);
  assert.deepEqual(quickRange('all', '2026-12-30', { trades: [], fees: [{ date: '2027-01-02' }] }), today);
});

test('withCustomDate changes one end; blank or half-typed dates keep the previous value', () => {
  const c = { from: '2026-10-01', to: '2026-12-15' };
  assert.deepEqual(withCustomDate(c, 'from', '2026-11-01'), { from: '2026-11-01', to: '2026-12-15' });
  assert.deepEqual(withCustomDate(c, 'to', '2026-09-01'), { from: '2026-10-01', to: '2026-09-01' });
  for (const bad of ['', '0002-10-01', '0202-10-01', '20261-10-01', undefined]) {
    assert.equal(withCustomDate(c, 'from', bad), c);
  }
});

test('customLabel is short within this year and carries years otherwise', () => {
  const today = '2026-12-30';
  assert.equal(customLabel({ from: '2026-10-01', to: '2026-12-15' }, today), '1 Oct – 15 Dec');
  assert.equal(customLabel({ from: '2025-10-01', to: '2026-12-15' }, today), '1 Oct 2025 – 15 Dec 2026');
  assert.equal(customLabel({ from: '2025-01-01', to: '2025-12-31' }, today), '1 Jan 2025 – 31 Dec 2025');
  assert.equal(customLabel({ from: '2026-10-01', to: '2026-10-01' }, today), '1 Oct');
});
