import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneBuckets, bucketTotals, periodRunning, statTiles, whereRows, shortAmount } from '../../web/js/analytics/phone-dash.js';
import { formatSigned } from '../../web/js/format.js';
import { addDays } from '../../web/js/dates.js';

const TODAY = '2026-12-30';
const range = (from, to) => ({ from, to });
const trade = (id, date_sold, profit_loss, extra = {}) => ({
  id, status: 'closed', date_opened: date_sold, date_sold, profit_loss, instrument: 'BTC', type: 'LONG', size_count: 1, total_size: 100, ...extra,
});
const fee = (id, date, amount, trade_id = '') => ({ id, date, amount, trade_id });
const data = (trades = [], fees = []) => ({ trades, fees });
const EMPTY = data();

test('phoneBuckets: none for Today', () => {
  assert.equal(phoneBuckets('today', range(TODAY, TODAY), TODAY), null);
});

test('phoneBuckets: a week is seven days, today marked', () => {
  const r = phoneBuckets('week', range('2026-12-28', '2027-01-03'), TODAY);
  assert.equal(r.by, 'day');
  assert.equal(r.buckets.length, 7);
  assert.deepEqual(r.buckets.map((b) => b.label), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(r.buckets[2].tip, 'Wed 30 Dec');
  assert.equal(r.buckets[4].tip, 'Fri 1 Jan 2027');
  assert.deepEqual(r.buckets.map((b) => b.now), [false, false, true, false, false, false, false]);
});

test('phoneBuckets: a month is Monday–Sunday weeks cut to the month', () => {
  const r = phoneBuckets('month', range('2026-12-01', '2026-12-31'), TODAY);
  assert.equal(r.by, 'week');
  assert.deepEqual(r.buckets.map((b) => b.label), ['1–6', '7–13', '14–20', '21–27', '28–31']);
  assert.equal(r.buckets[0].tip, '1 – 6 Dec');
  assert.equal(r.buckets[4].now, true);
});

test('phoneBuckets: a year is twelve months', () => {
  const r = phoneBuckets('year', range('2026-01-01', '2026-12-31'), TODAY);
  assert.equal(r.by, 'month');
  assert.equal(r.buckets.length, 12);
  assert.equal(r.buckets[0].label, 'Jan');
  assert.equal(r.buckets[11].to, '2026-12-31');
  assert.equal(r.buckets[11].now, true);
});

test('phoneBuckets: custom goes by day, week or month with its length', () => {
  const of = (days) => phoneBuckets('custom', range('2026-09-01', addDays('2026-09-01', days - 1)), TODAY);
  assert.equal(of(10).by, 'day');
  assert.equal(of(10).buckets.length, 10);
  assert.equal(of(10).buckets[0].label, '1');
  assert.equal(of(14).by, 'day');
  assert.equal(of(15).by, 'week');
  assert.equal(of(40).by, 'week');
  assert.equal(of(62).by, 'week');
  assert.equal(of(63).by, 'month');
  const long = of(100);
  assert.equal(long.by, 'month');
  assert.equal(long.buckets[0].from, '2026-09-01');
  assert.equal(long.buckets.at(-1).to, '2026-12-09');
  const across = phoneBuckets('custom', range('2025-11-15', '2026-02-10'), TODAY);
  assert.deepEqual(across.buckets.map((b) => b.label), ['Nov 25', 'Dec 25', 'Jan 26', 'Feb 26']);
});

test('bucketTotals: empty is null, a fees-only bucket counts its fees', () => {
  const { buckets } = phoneBuckets('week', range('2026-12-27', '2027-01-02'), TODAY);
  const d = data([trade('a', '2026-12-28', 10), trade('b', '2026-12-28', -4)], [fee('f', '2026-12-29', -1.5)]);
  const t = bucketTotals(d, buckets);
  assert.deepEqual([t[0].v, t[0].n], [null, 0]);
  assert.deepEqual([t[1].v, t[1].n], [600, 2]);
  assert.deepEqual([t[2].v, t[2].n], [-150, 0]);
  assert.equal(t[1].label, 'Mon');
});

test('periodRunning: no trades is only the start', () => {
  assert.deepEqual(periodRunning(EMPTY, range(TODAY, TODAY)), [{ y: 0, tip: 'Start' }]);
});

test('periodRunning: after each trade, oldest first, ending at the total after fees', () => {
  const d = data(
    [trade('b', '2026-12-02', -4), trade('a', '2026-12-01', 10)],
    [fee('f', '2026-12-02', -1), fee('g', '2026-12-20', -2)],
  );
  const p = periodRunning(d, range('2026-12-01', '2026-12-31'));
  assert.deepEqual(p.map((q) => q.y), [0, 1000, 300]);
  assert.equal(p[1].tip, '1 Dec · BTC +10.00');
});

test('statTiles: no trades', () => {
  const t = statTiles(EMPTY, range(TODAY, TODAY));
  assert.deepEqual(t.map((x) => x[0]), ['Trades', 'Days traded', 'Biggest win', 'Biggest loss', 'Average win', 'Average loss']);
  assert.equal(t[0][1], '0');
  assert.equal(t[2][1], '—');
});

test('statTiles: counts and signed figures', () => {
  const d = data([trade('a', TODAY, 10), trade('b', TODAY, 30), trade('c', TODAY, -5)]);
  const t = statTiles(d, range(TODAY, TODAY));
  assert.deepEqual(t.map((x) => x[1]), ['3', '1', '+30.00', formatSigned(-5), '+20.00', formatSigned(-5)]);
  assert.deepEqual(t.map((x) => x[2]), ['', '', 'pos', 'neg', 'pos', 'neg']);
});

test('whereRows: today’s breakdowns, with Shared fees', () => {
  const d = data([trade('a', '2026-12-28', 10, { size_count: 2 })], [fee('f', '2026-12-28', -1)]);
  const r = range('2026-12-01', '2026-12-31');
  const labels = (by, groups) => whereRows(d, r, by, groups).map((x) => x.label);
  assert.deepEqual(labels('Day'), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Shared fees']);
  assert.deepEqual(labels('Held'), ['Same day', '1 day', '2–3 days', '4+ days', 'Shared fees']);
  assert.deepEqual(labels('Name'), ['BTC', 'Shared fees']);
  assert.deepEqual(labels('Adds'), ['1 add', 'Shared fees']);
  assert.deepEqual(labels('Size', { status: 'ok', boundaries: [500], labels: ['Up to 500', 'Over 500'] }), ['Up to 500', 'Shared fees']);
  assert.equal(whereRows(d, r, 'Size', { status: 'needs_more', boundaries: [], labels: [] }), null);
});

test('shortAmount: the figure over a bar', () => {
  assert.equal(shortAmount(0), '0');
  assert.equal(shortAmount(12340), '+123');
  assert.equal(shortAmount(123456), '+1.2k');
  assert.match(shortAmount(-99960), /1\.0k$/);
});
