import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetYears, matchesSearch, sheetRows, periodInvalid, QUICK_CHIPS, chipPatch, activeChip, tradeRow, tradeDetails } from '../../web/js/sheet/model.js';

const T = (o) => ({
  id: 'x', status: 'closed', date_opened: '2026-12-01', date_sold: '2026-12-05', market: 'Gold', instrument: 'XAU',
  type: 'LONG', total_size: 20000, total_vol: 0.5, strategy: 'Breakout', rule_break: 'No', entry_price: 100,
  exit_price: 110, profit_loss: 40, feeling_before: '', feeling_during: '', feeling_after: '', grade: 'green',
  grade_note: '', created_at: '2026-12-05T01:00:00Z', ...o,
});

test('open trades first, even from a past year; closed by date_sold then created_at', () => {
  const data = { trades: [
    T({ id: 'c1', date_sold: '2026-12-05', created_at: '2026-12-05T01:00:00Z' }),
    T({ id: 'c2', date_sold: '2026-12-05', created_at: '2026-12-05T02:00:00Z' }),
    T({ id: 'c3', date_sold: '2026-12-07' }),
    T({ id: 'o1', status: 'open', date_opened: '2025-01-01', date_sold: '', exit_price: '', profit_loss: '' }),
    T({ id: 'o2', status: 'open', date_opened: '2025-06-01', date_sold: '', exit_price: '', profit_loss: '' }),
  ] };
  const rows = sheetRows(data, { year: 2026 });
  assert.deepEqual(rows.map((r) => r.id), ['o2', 'o1', 'c3', 'c2', 'c1']);
  assert.equal(rows[0].dateSold, 'Open');
  assert.equal(rows[0].pl, '');
  assert.equal(rows[0].status, 'open');
  assert.equal(rows[2].dateSold, '7 Dec 2026');
});

test('queued rows without created_at sort first within a date', () => {
  const data = { trades: [T({ id: 'a' }), T({ id: 'q', created_at: undefined })] };
  assert.deepEqual(sheetRows(data, { year: '2026' }).map((r) => r.id), ['q', 'a']);
});

const PD = { trades: [
  T({ id: 'dec', date_sold: '2026-12-05' }), T({ id: 'nov', date_sold: '2026-11-05' }), T({ id: 'old', date_sold: '2025-12-05' }),
] };
const ids = (data, f, today) => sheetRows(data, f, today).map((r) => r.id);

test('period year (default)', () => {
  assert.deepEqual(ids(PD, { year: 2026 }), ['dec', 'nov']);
  assert.deepEqual(ids(PD, { period: 'year', year: 2026, month: 12 }), ['dec', 'nov']);
});
test('period month', () => {
  assert.deepEqual(ids(PD, { period: 'month', year: 2026, month: 11 }), ['nov']);
  assert.deepEqual(ids(PD, { period: 'month', year: 2026, month: '12' }), ['dec']);
});
test('period all', () => {
  assert.deepEqual(ids(PD, { period: 'all', year: 2026 }), ['dec', 'nov', 'old']);
});
test('period range inclusive', () => {
  assert.deepEqual(ids(PD, { period: 'range', from: '2026-11-05', to: '2026-12-05' }), ['dec', 'nov']);
});
test('range with a blank or invalid date_sold excludes the trade when a bound is set', () => {
  const D = { trades: [...PD.trades, T({ id: 'blank', date_sold: '' }), T({ id: 'junk', date_sold: 'junk' })] };
  assert.deepEqual(ids(D, { period: 'range', from: '2026-11-06' }), ['dec']);
  assert.deepEqual(ids(D, { period: 'range', to: '2026-11-05' }), ['nov', 'old']);
});
test('range with only from / only to / neither', () => {
  assert.deepEqual(ids(PD, { period: 'range', from: '2026-11-06' }), ['dec']);
  assert.deepEqual(ids(PD, { period: 'range', to: '2026-11-05' }), ['nov', 'old']);
  assert.deepEqual(ids(PD, { period: 'range' }), ['dec', 'nov', 'old']);
});
test('from after to shows no closed trades but keeps open ones', () => {
  const data = { trades: [...PD.trades, T({ id: 'o', status: 'open', date_sold: '' })] };
  const f = { period: 'range', from: '2026-12-06', to: '2026-11-01' };
  assert.deepEqual(ids(data, f), ['o']);
  assert.equal(periodInvalid(f), true);
  assert.equal(periodInvalid({ period: 'range', from: '2026-12-06' }), false);
  assert.equal(periodInvalid({ period: 'range', to: '2026-12-06' }), false);
  assert.equal(periodInvalid({ period: 'range' }), false);
  assert.equal(periodInvalid({ period: 'year', from: '2026-12-06', to: '2026-11-01' }), false);
});
test('open trades ignore the period', () => {
  const data = { trades: [T({ id: 'o', status: 'open', date_opened: '2024-01-01', date_sold: '' }), ...PD.trades] };
  assert.deepEqual(ids(data, { period: 'range', from: '2026-12-01', to: '2026-12-31' }), ['o', 'dec']);
});

test('days held', () => {
  const d = (o, today) => sheetRows({ trades: [T(o)] }, { period: 'all' }, today)[0].daysHeld;
  assert.equal(d({ date_opened: '2026-12-01', date_sold: '2026-12-05' }), '4');
  assert.equal(d({ date_opened: '2026-12-05', date_sold: '2026-12-05' }), '0');
  assert.equal(d({ status: 'open', date_opened: '2026-12-01', date_sold: '' }, '2026-12-09'), '8');
  assert.equal(d({ date_opened: '' }), '');
  assert.equal(d({ date_opened: 'junk' }), '');
  assert.equal(d({ date_sold: 'junk' }), '');
  assert.equal(d({ status: 'open', date_opened: '2026-12-01', date_sold: '' }), '');
});

test('qty and size lines', () => {
  const data = {
    trades: [T({ id: 't' }), T({ id: 'e', date_sold: '2026-12-06' })],
    sizes: [
      { trade_id: 't', seq: 2, date: '2026-12-02', size: 8000 },
      { trade_id: 't', seq: 1, date: '2026-12-01', size: 12000 },
      { trade_id: 't', seq: 3, date: '2026-12-03', size: 500 },
    ],
  };
  const rows = Object.fromEntries(sheetRows(data, { year: 2026 }).map((r) => [r.id, r]));
  assert.equal(rows.t.qty, 3);
  assert.deepEqual(rows.t.sizeLines, [
    { date: '1 Dec 2026', size: '12,000' }, { date: '2 Dec 2026', size: '8,000' }, { date: '3 Dec 2026', size: '500' },
  ]);
  assert.equal(rows.e.qty, 0);
  assert.deepEqual(rows.e.sizeLines, []);
  assert.equal('sizes' in rows.t, false);
});

test('grade none, and other filters apply to open rows too', () => {
  const data = { trades: [
    T({ id: 'g', grade: 'green' }), T({ id: 'n', grade: '' }),
    T({ id: 'o', status: 'open', date_sold: '', grade: '', market: 'FX' }),
  ] };
  assert.deepEqual(sheetRows(data, { year: 2026, grade: 'none' }).map((r) => r.id), ['o', 'n']);
  assert.deepEqual(sheetRows(data, { year: 2026, market: 'FX' }).map((r) => r.id), ['o']);
  assert.deepEqual(sheetRows(data, { year: 2026, grade: 'green' }).map((r) => r.id), ['g']);
  assert.deepEqual(sheetRows(data, { year: 2026, type: 'SHORT' }), []);
  assert.deepEqual(sheetRows(data, { year: 2026, instrument: 'XAU' }).map((r) => r.id), ['o', 'g', 'n']);
});

test('search: Thai substring, mixed case, trimmed, empty matches all', () => {
  assert.ok(matchesSearch(T({ feeling_after: 'รู้สึกดีมาก' }), ' ดีมาก '));
  assert.ok(matchesSearch(T({ strategy: 'Breakout' }), 'bReAk'));
  assert.ok(!matchesSearch(T({}), 'zzz'));
  assert.ok(matchesSearch(T({}), '   '));
  assert.ok(matchesSearch(T({ grade_note: 'Too EARLY' }), 'early'));
  const data = { trades: [T({ id: 'a', strategy: 'Pullback' }), T({ id: 'b' })] };
  assert.deepEqual(sheetRows(data, { year: 2026, search: 'PULL' }).map((r) => r.id), ['a']);
});

test('formats', () => {
  const data = {
    trades: [T({ id: 't', total_size: 20000, entry_price: 0.0000123, exit_price: 2000, total_vol: 0.00001 })],
    sizes: [{ trade_id: 't', seq: 2, date: '', size: 8000 }, { trade_id: 't', seq: 1, date: '', size: 12000 }, { trade_id: 'z', seq: 1, size: 5 }],
  };
  const [r] = sheetRows(data, { year: 2026 });
  assert.equal(r.totalSize, '20,000');
  assert.equal(r.entry, '0.0000123');
  assert.equal(r.exit, '2,000.00');
  assert.equal(r.totalVol, '0.00001');
  assert.equal(r.pl, '+40.00');
  assert.equal(r.plSign, 'pos');
  assert.equal(r.name, 'XAU');
  assert.equal(r.trade, data.trades[0]);
});

test('fees: carry and net; no fees gives blank carry and net = P/L; open shows carry only', () => {
  const data = {
    trades: [T({ id: 't' }), T({ id: 'n', date_sold: '2026-12-06' }), T({ id: 'o', status: 'open', date_sold: '', profit_loss: '' })],
    fees: [
      { id: 'f1', trade_id: 't', amount: -3.2 }, { id: 'f2', trade_id: 't', amount: -2.8 },
      { id: 'f3', trade_id: '', amount: -9 }, { id: 'f4', trade_id: 'o', amount: -1.5 },
    ],
  };
  const rows = Object.fromEntries(sheetRows(data, { year: 2026 }).map((r) => [r.id, r]));
  assert.equal(rows.t.carryFees, '−6.00');
  assert.equal(rows.t.net, '+34.00');
  assert.equal(rows.t.carrySign, 'neg');
  assert.equal(rows.t.netSign, 'pos');
  assert.equal(rows.n.carryFees, '');
  assert.equal(rows.n.net, '+40.00');
  assert.equal(rows.n.netSign, 'pos');
  assert.equal(rows.o.carryFees, '−1.50');
  assert.equal(rows.o.net, '');
  assert.equal(rows.o.netSign, '');
});

test('negative pl sign, missing arrays tolerated', () => {
  const [r] = sheetRows({ trades: [T({ profit_loss: -684.07 })] }, { year: 2026 });
  assert.equal(r.pl, '−684.07');
  assert.equal(r.plSign, 'neg');
  assert.deepEqual(sheetRows({}, { year: 2026 }), []);
});

test('sheetYears', () => {
  assert.deepEqual(sheetYears({}, 2026), [2026]);
  const data = { trades: [T({ date_sold: '2024-03-01' }), T({ date_sold: '2025-03-01' }), T({ date_sold: '2025-04-01' }), T({ status: 'open', date_sold: '' })] };
  assert.deepEqual(sheetYears(data, 2026), [2026, 2025, 2024]);
  assert.deepEqual(sheetYears(data, 2024), [2025, 2024]);
});

test('signs come from the 2-decimal rounded value', () => {
  const data = {
    trades: [T({ id: 'z', profit_loss: 10 })],
    fees: [{ id: 'a', trade_id: 'z', amount: 0.1 }, { id: 'b', trade_id: 'z', amount: 0.2 }, { id: 'c', trade_id: 'z', amount: -0.3 }],
  };
  const [r] = sheetRows(data, { year: 2026 });
  assert.equal(r.carryFees, '0.00');
  assert.equal(r.carrySign, '');
  assert.equal(r.net, '+10.00');
  assert.equal(r.netSign, 'pos');
});

const RESULTS = {
  trades: [
    T({ id: 'win', profit_loss: 40 }), T({ id: 'loss', profit_loss: -40 }), T({ id: 'flat', profit_loss: 0 }),
    T({ id: 'eaten', profit_loss: 5 }), T({ id: 'open', status: 'open', date_sold: '', profit_loss: '' }),
  ],
  fees: [{ trade_id: 'eaten', amount: -10 }],
};

test('result filters on net P/L: wins above zero, losses below, open and flat in neither', () => {
  assert.deepEqual(ids(RESULTS, { year: 2026, result: 'wins' }), ['win']);
  assert.deepEqual(ids(RESULTS, { year: 2026, result: 'losses' }).sort(), ['eaten', 'loss']);
  assert.equal(ids(RESULTS, { year: 2026, result: '' }).length, 5);
});

test('rows carry net in cents for the total', () => {
  const byId = Object.fromEntries(sheetRows(RESULTS, { year: 2026 }).map((r) => [r.id, r.netCents]));
  assert.deepEqual(byId, { win: 4000, loss: -4000, flat: 0, eaten: -500, open: null });
});

test('quick chips are single-select: each sets its own filter and clears the other two', () => {
  assert.deepEqual(QUICK_CHIPS, ['All', 'Long', 'Short', 'Wins', 'Losses', 'Good', 'Medium', 'Bad']);
  const none = { type: '', result: '', grade: '' };
  assert.deepEqual(chipPatch('All'), none);
  assert.deepEqual(chipPatch('Long'), { ...none, type: 'LONG' });
  assert.deepEqual(chipPatch('Short'), { ...none, type: 'SHORT' });
  assert.deepEqual(chipPatch('Wins'), { ...none, result: 'wins' });
  assert.deepEqual(chipPatch('Losses'), { ...none, result: 'losses' });
  assert.deepEqual(chipPatch('Good'), { ...none, grade: 'green' });
  assert.deepEqual(chipPatch('Medium'), { ...none, grade: 'yellow' });
  assert.deepEqual(chipPatch('Bad'), { ...none, grade: 'red' });
});

test('active chip is the one that matches the filters exactly', () => {
  assert.equal(activeChip({}), 'All');
  assert.equal(activeChip({ type: '', result: '', grade: '' }), 'All');
  assert.equal(activeChip({ type: 'SHORT' }), 'Short');
  assert.equal(activeChip({ result: 'losses' }), 'Losses');
  assert.equal(activeChip({ type: 'LONG', grade: 'green' }), null);
  assert.equal(activeChip({ grade: 'none' }), null);
});

test('trade details lists what the trade has and skips what it lacks', () => {
  const data = {
    trades: [], fees: [],
    sizes: [{ trade_id: 'x', seq: 2, date: '2026-12-03', size: 500 }, { trade_id: 'x', seq: 1, date: '2026-12-01', size: 1000 }],
  };
  const row = tradeRow(T({ feeling_before: 'Calm', grade_note: 'Patient' }), data, '2026-12-30');
  const list = tradeDetails(row);
  const byLabel = Object.fromEntries(list.map(([label, text, sign]) => [label, [text, sign]]));
  assert.deepEqual(byLabel['Net P&L'], ['+40.00', 'pos']);
  assert.equal(byLabel.Sizes[0], '1 Dec 2026 · 1,000\n3 Dec 2026 · 500');
  assert.equal(byLabel['Days held'][0], 'Held 4 days · opened 1 Dec, sold 5 Dec');
  assert.equal(byLabel['Before going in'][0], 'Calm');
  assert.equal(byLabel.Grade[0], 'Good');
  assert.equal(byLabel['Grade note'][0], 'Patient');
  assert.ok(!('During the position' in byLabel));
  assert.ok(!('After closing' in byLabel));
  assert.ok(!('Carry fees' in byLabel));
});

test('trade details of an open trade without sizes or grade', () => {
  const row = tradeRow(T({ status: 'open', date_opened: '2026-12-30', date_sold: '', exit_price: '', profit_loss: '', grade: '' }), {}, '2026-12-30');
  const labels = tradeDetails(row).map(([l]) => l);
  for (const l of ['Sizes', 'Qty', 'Exit', 'Profit / loss', 'Net P&L', 'Grade']) assert.ok(!labels.includes(l), l);
  assert.equal(tradeDetails(row).find(([l]) => l === 'Days held')[1], '0');
});
