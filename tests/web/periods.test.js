import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inRange, monthRange, periodRange } from '../../web/js/analytics/periods.js';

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
