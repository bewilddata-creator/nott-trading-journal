import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barTipText, barSpan, daySides, periodSides, sideLine, latestTipRows, runningTip, nearestIndex } from '../../web/js/ui/tip-text.js';
import { placeTip } from '../../web/js/ui/tip.js';
import { heldMarker, sheetRows } from '../../web/js/sheet/model.js';

const TODAY = '2026-12-30';
const trade = (id, o = {}) => ({
  id, status: 'closed', date_opened: '2026-12-29', date_sold: '2026-12-29', profit_loss: 0, type: 'LONG', instrument: 'SOL', ...o,
});
const fee = (id, o = {}) => ({ id, date: '2026-12-29', trade_id: '', amount: 0, ...o });

test('bar pop-up: daily with trades, one trade, none, fees only, another year, monthly', () => {
  const day = (cents, trades, date = '2026-12-29', unit = 'day') => barTipText({ unit, date, cents, trades }, TODAY);
  assert.equal(day(18240, 3), 'Tue 29 Dec · +182.40 · 3 trades');
  assert.equal(day(-500, 1), 'Tue 29 Dec · −5.00 · 1 trade');
  assert.equal(day(0, 2), 'Tue 29 Dec · 0.00 · 2 trades');
  assert.equal(day(0, 0), 'Tue 29 Dec · No trades');
  assert.equal(day(-321, 0), 'Tue 29 Dec · −3.21 · No trades');
  assert.equal(day(100, 1, '2025-12-29'), 'Mon 29 Dec 2025 · +1.00 · 1 trade');
  assert.equal(day(-53510, 31, '2026-12-01', 'month'), 'Dec 2026 · −535.10 · 31 trades');
  assert.equal(day(0, 0, '2026-02-01', 'month'), 'Feb 2026 · No trades');
});

test('a bar covers its day, or the part of its month inside the range and up to today', () => {
  assert.deepEqual(barSpan('day', '2026-12-29', '2026-12-01', '2026-12-31', TODAY), { from: '2026-12-29', to: '2026-12-29' });
  assert.deepEqual(barSpan('month', '2026-12-01', '2026-01-01', '2026-12-31', TODAY), { from: '2026-12-01', to: TODAY });
  assert.deepEqual(barSpan('month', '2026-10-01', '2026-10-15', '2026-12-31', TODAY), { from: '2026-10-15', to: '2026-10-31' });
});

test('a day splits into long and short, fees not tied to a side shown apart', () => {
  const data = {
    trades: [trade('a', { profit_loss: 200 }), trade('b', { profit_loss: 40 }), trade('c', { type: 'SHORT', profit_loss: -64.1 })],
    fees: [fee('f1', { trade_id: 'a', amount: -10 }), fee('f2', { amount: -3.21 })],
  };
  const d = daySides(data, '2026-12-29');
  assert.deepEqual(d.sides.map(sideLine), ['Long 2', 'Short 1']);
  assert.deepEqual(d.sides.map((s) => s.cents), [23000, -6410]);
  assert.equal(d.feeCents, -321);
  assert.equal(d.totalCents, 23000 - 6410 - 321);
  assert.equal(d.long, 2);
  assert.equal(d.short, 1);
});

test('a fees-only day has no sides, and an empty day is null', () => {
  const d = daySides({ trades: [], fees: [fee('f', { amount: -3.21 })] }, '2026-12-29');
  assert.deepEqual(d.sides, []);
  assert.equal(d.feeCents, -321);
  assert.equal(daySides({ trades: [], fees: [] }, '2026-12-29'), null);
});

test('period sides carry the same figures as Long against short', () => {
  const data = {
    trades: [trade('a', { profit_loss: 13 }), trade('b', { type: 'SHORT', profit_loss: -644 })],
    fees: [],
  };
  const p = periodSides(data, '2026-12-01', '2026-12-31');
  assert.deepEqual(p.long, { label: 'Long', count: 1, cents: 1300, text: 'Long · 1 trade · +13.00' });
  assert.deepEqual(p.short, { label: 'Short', count: 1, cents: -64400, text: 'Short · 1 trade · −644.00' });
});

test('latest trade details, with dashes for blanks and Held only from one day', () => {
  const t = trade('a', { strategy: 'Scalping', total_size: 1500, entry_price: 100.5, exit_price: 101, grade: 'yellow', date_opened: '2026-12-26' });
  assert.deepEqual(latestTipRows(t, TODAY), [
    ['Strategy', 'Scalping'], ['Size', '1,500'], ['Entry → Exit', '100.50 → 101.00'], ['Grade', 'Medium'], ['', 'Held 3 days'],
  ]);
  assert.deepEqual(latestTipRows(trade('b', { strategy: '', total_size: '', entry_price: '', exit_price: '', grade: '' }), TODAY), [
    ['Strategy', '—'], ['Size', '—'], ['Entry → Exit', '— → —'], ['Grade', '—'],
  ]);
});

test('running P/L pop-up: the date, the total and that day’s change', () => {
  const points = [{ date: '2026-12-28', cents: -376000 }, { date: '2026-12-29', cents: -357759 }];
  assert.deepEqual(runningTip(points, 1), {
    date: '29 Dec 2026', running: 'running −3,577.59', runningSign: 'neg', day: 'day +182.41', daySign: 'pos',
  });
  assert.equal(runningTip(points, 0).day, 'day −3,760.00');
});

test('nearest point along x', () => {
  const xs = [10, 20, 50];
  assert.equal(nearestIndex(xs, -5), 0);
  assert.equal(nearestIndex(xs, 14), 0);
  assert.equal(nearestIndex(xs, 16), 1);
  assert.equal(nearestIndex(xs, 36), 2);
  assert.equal(nearestIndex(xs, 999), 2);
  assert.equal(nearestIndex([], 3), -1);
});

test('the pop-up sits above its target, flips below at the top and stays on screen', () => {
  const vp = { width: 390, top: 60, bottom: 700 };
  const size = { width: 200, height: 40 };
  assert.deepEqual(placeTip({ left: 100, right: 120, top: 300, bottom: 320 }, size, vp), { left: 10, top: 254 });
  assert.deepEqual(placeTip({ left: 370, right: 388, top: 80, bottom: 100 }, size, vp), { left: 182, top: 106 });
  assert.deepEqual(placeTip({ left: 0, right: 10, top: 300, bottom: 320 }, size, vp), { left: 8, top: 254 });
  // No room either side: kept inside the visible band.
  assert.equal(placeTip({ left: 100, right: 120, top: 70, bottom: 690 }, size, vp).top, 652);
});

test('held marker: none for the same day; closed and open wording', () => {
  assert.equal(heldMarker(trade('a'), TODAY), null);
  assert.equal(heldMarker(trade('a', { status: 'open', date_opened: TODAY, date_sold: '' }), TODAY), null);
  assert.equal(heldMarker(trade('a', { date_opened: '' }), TODAY), null);
  assert.deepEqual(heldMarker(trade('a', { date_opened: '2026-12-27', date_sold: TODAY }), TODAY), {
    label: '3d', text: 'Held 3 days · opened 27 Dec, sold 30 Dec',
  });
  assert.equal(heldMarker(trade('a', { date_opened: '2025-12-31', date_sold: '2026-01-01' }), TODAY).text,
    'Held 1 day · opened 31 Dec 2025, sold 1 Jan');
  assert.deepEqual(heldMarker(trade('a', { status: 'open', date_opened: '2026-12-27', date_sold: '' }), TODAY), {
    label: '3d', text: 'Open for 3 days so far · opened 27 Dec',
  });
});

test('sheet rows carry the held marker', () => {
  const data = { trades: [trade('a', { date_opened: '2026-12-28' })], sizes: [], fees: [] };
  assert.equal(sheetRows(data, { year: 2026 }, TODAY)[0].held.label, '1d');
});
