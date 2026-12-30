import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthGrid, calendarMonth, shiftMonth, monthTitle, calendarDate, tintPercent, monthSummary } from '../../web/js/analytics/calendar.js';
import { dayPanelModel, dayCellModel } from '../../web/js/views/calendar.js';
import { periodSummary } from '../../web/js/analytics/pnl.js';

function trade(id, o = {}) {
  return { id, status: 'closed', date_sold: '', profit_loss: '', type: 'long', instrument: 'AAA', size_count: 0, ...o };
}
function fee(id, o = {}) {
  return { id, date: '2026-12-02', trade_id: '', fee_type: 'funding', amount: 0, ...o };
}

const d = (n, ym) => `${ym}-${String(n).padStart(2, '0')}`;

test('monthGrid: a month starting on Sunday (November 2026)', () => {
  const g = monthGrid('2026-11');
  assert.equal(g.length, 5);
  for (const w of g) assert.equal(w.length, 7);
  assert.deepEqual(g[0], [1, 2, 3, 4, 5, 6, 7].map((n) => d(n, '2026-11')));
  assert.deepEqual(g[4], ['2026-11-29', '2026-11-30', null, null, null, null, null]);
});

test('monthGrid: a month starting on Saturday (May 2027) needs six weeks', () => {
  const g = monthGrid('2027-05');
  assert.equal(g.length, 6);
  assert.deepEqual(g[0], [null, null, null, null, null, null, '2027-05-01']);
  assert.deepEqual(g[5], ['2027-05-30', '2027-05-31', null, null, null, null, null]);
});

test('monthGrid: February 2027 (28 days, starts Monday)', () => {
  const g = monthGrid('2027-02');
  assert.equal(g.length, 5);
  assert.deepEqual(g[0], [null, '2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06']);
  assert.deepEqual(g[4], ['2027-02-28', null, null, null, null, null, null]);
  assert.equal(g.flat().filter(Boolean).length, 28);
});

test('calendarMonth: PRD example days and month totals', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: 40 });
  const data = {
    trades: [t],
    fees: [fee('f1', { date: '2026-12-02', trade_id: 't1', amount: -3.2 }), fee('f2', { date: '2026-12-03', trade_id: 't1', amount: -2.8 })],
  };
  const m = calendarMonth(data, '2026-12');
  assert.deepEqual(m.days['2026-12-02'], { plCents: -320, tradeCount: 0, feeOnly: true });
  assert.deepEqual(m.days['2026-12-03'], { plCents: -280, tradeCount: 0, feeOnly: true });
  assert.deepEqual(m.days['2026-12-04'], { plCents: 4000, tradeCount: 1, feeOnly: false });
  assert.equal(m.days['2026-12-05'], undefined);
  assert.equal(m.monthPlCents, 3400);
  assert.equal(m.monthTradeCount, 1);
});

test('calendarMonth: a fee-only day with a shared fee; other months and open trades excluded', () => {
  const data = {
    trades: [
      trade('a', { date_sold: '2026-12-10', profit_loss: 0.1 }),
      trade('b', { date_sold: '2026-12-10', profit_loss: 0.2 }),
      trade('c', { date_sold: '2026-11-30', profit_loss: 99 }),
      trade('o', { status: 'open', date_sold: '' }),
    ],
    fees: [fee('s', { date: '2026-12-15', amount: -1.05 }), fee('x', { date: '2027-01-01', amount: -5 })],
  };
  const m = calendarMonth(data, '2026-12');
  assert.deepEqual(m.days['2026-12-15'], { plCents: -105, tradeCount: 0, feeOnly: true });
  assert.deepEqual(m.days['2026-12-10'], { plCents: 30, tradeCount: 2, feeOnly: false });
  assert.deepEqual(Object.keys(m.days).sort(), ['2026-12-10', '2026-12-15']);
  assert.equal(m.monthPlCents, -75);
  assert.equal(m.monthTradeCount, 2);
  assert.equal(m.monthPlCents, periodSummary(data, '2026-12-01', '2026-12-31').plCents);
});

test('calendarMonth: a closed trade netting 0.00 still has an entry', () => {
  const data = { trades: [trade('z', { date_sold: '2026-12-01', profit_loss: 0 })], fees: [] };
  assert.deepEqual(calendarMonth(data, '2026-12').days['2026-12-01'], { plCents: 0, tradeCount: 1, feeOnly: false });
});

test('shiftMonth keeps the day number, clamped to the month length', () => {
  assert.equal(shiftMonth('2026-01-31', 1), '2026-02-28');
  assert.equal(shiftMonth('2028-01-31', 1), '2028-02-29');
  assert.equal(shiftMonth('2026-03-31', -1), '2026-02-28');
  assert.equal(shiftMonth('2026-12-05', 1), '2027-01-05');
  assert.equal(shiftMonth('2027-01-15', -1), '2026-12-15');
  assert.equal(shiftMonth('2026-05-31', 1), '2026-06-30');
});

test('monthTitle names the month in full', () => {
  assert.equal(monthTitle('2026-12'), 'December 2026');
  assert.equal(monthTitle('2027-02'), 'February 2027');
});

test('calendarDate: a valid id is used, anything else means today', () => {
  assert.equal(calendarDate('2026-12-05', '2026-12-10'), '2026-12-05');
  assert.equal(calendarDate(null, '2026-12-10'), '2026-12-10');
  assert.equal(calendarDate('', '2026-12-10'), '2026-12-10');
  assert.equal(calendarDate('2026-02-30', '2026-12-10'), '2026-12-10');
  assert.equal(calendarDate('2026-13-01', '2026-12-10'), '2026-12-10');
  assert.equal(calendarDate('nonsense', '2026-12-10'), '2026-12-10');
});

test('dayCellModel: P/L and count, fee-only and empty days', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: 40, created_at: '1' });
  const t2 = trade('t2', { date_sold: '2026-12-04', profit_loss: -27.6, created_at: '2' });
  const data = { trades: [t, t2], fees: [fee('f1', { date: '2026-12-02', trade_id: 't1', amount: -3.2 })] };
  const m = calendarMonth(data, '2026-12');
  assert.deepEqual(dayCellModel(m, '2026-12-04'), { day: '4', pl: '+12.40', whole: '+12', short: '+12', plSign: 'pos', count: '2 trades', label: '4 Dec 2026, +12.40, 2 trades' });
  assert.deepEqual(dayCellModel(m, '2026-12-02'), { day: '2', pl: '−3.20', whole: '−3', short: '−3', plSign: 'neg', count: '', label: '2 Dec 2026, −3.20' });
  assert.deepEqual(dayCellModel(m, '2026-12-05'), { day: '5', pl: '', whole: '', short: '', plSign: '', count: '', label: '5 Dec 2026' });
});

test('dayPanelModel: trades closed that day and fees dated that day, with edit links', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: 40, instrument: 'SOL', type: 'SHORT', date_opened: '2026-12-01', created_at: '1' });
  const data = {
    trades: [t, trade('t9', { date_sold: '2026-12-05', profit_loss: 1 })],
    fees: [fee('f1', { date: '2026-12-04', trade_id: 't1', amount: -3.2 }), fee('s1', { date: '2026-12-04', amount: -1 }), fee('f2', { date: '2026-12-03', trade_id: 't1', amount: -2.8 })],
  };
  const p = dayPanelModel(data, '2026-12-04', '2026-12-10');
  assert.equal(p.date, '4 Dec 2026');
  assert.equal(p.pl, '+35.80');
  assert.equal(p.plSign, 'pos');
  assert.equal(p.empty, false);
  assert.equal(p.title, 'Fri 4 Dec 2026');
  assert.equal(p.count, '1 trade');
  assert.deepEqual(p.trades, [{ id: 't1', name: 'SOL', side: 'SHORT', sub: '', grade: '', pl: '+40.00', plSign: 'pos', href: '#/trades/t1' }]);
  assert.deepEqual(p.fees.map((f) => [f.id, f.text, f.amount, f.href]), [
    ['f1', 'SOL Short · opened 1 Dec · Funding', '−3.20', '#/fees/f1'],
    ['s1', 'All open positions · Funding', '−1.00', '#/fees/s1'],
  ]);
});

test('dayPanelModel: nothing logged', () => {
  const p = dayPanelModel({ trades: [], fees: [] }, '2026-12-06', '2026-12-10');
  assert.equal(p.empty, true);
  assert.equal(p.pl, '');
  assert.deepEqual(p.trades, []);
  assert.deepEqual(p.fees, []);
});

test('dayPanelModel: a trade row carries strategy, size and grade', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: -5, strategy: 'Scalping', total_size: 1500, grade: 'yellow' });
  const [row] = dayPanelModel({ trades: [t], fees: [] }, '2026-12-04', '2026-12-10').trades;
  assert.equal(row.sub, 'Scalping · size 1,500');
  assert.equal(row.grade, 'yellow');
  assert.equal(row.side, 'LONG');
  assert.equal(row.pl, '−5.00');
});

test('dayPanelModel: a fees-only day counts no trades', () => {
  const p = dayPanelModel({ trades: [], fees: [fee('f', { date: '2026-12-02', amount: -1 })] }, '2026-12-02', '2026-12-10');
  assert.equal(p.count, '');
  assert.equal(p.empty, false);
});

test('dayCellModel: whole and short figures for the narrow cells', () => {
  const data = { trades: [trade('t', { date_sold: '2026-12-04', profit_loss: 1234.56 })], fees: [] };
  const m = dayCellModel(calendarMonth(data, '2026-12'), '2026-12-04');
  assert.equal(m.whole, '+1,235');
  assert.equal(m.short, '+1.2k');
  assert.equal(dayCellModel(calendarMonth(data, '2026-12'), '2026-12-05').whole, '');
});

test('tintPercent: stronger with the size of the day, a little more on the phone', () => {
  assert.equal(tintPercent(0, 100, false), 0);
  assert.equal(tintPercent(undefined, 100, true), 0);
  assert.equal(tintPercent(100, 100, false), 46);
  assert.equal(tintPercent(-50, 100, true), 31);
  assert.equal(tintPercent(0.5, 0, false), 29);
});

test('monthSummary: only days with trades count; best and worst day', () => {
  const data = {
    trades: [
      trade('a', { date_sold: '2026-12-10', profit_loss: 20 }),
      trade('b', { date_sold: '2026-12-11', profit_loss: -5 }),
    ],
    fees: [fee('f', { date: '2026-12-15', amount: -50 })],
  };
  assert.deepEqual(monthSummary(data, '2026-12'), {
    daysTraded: 2,
    best: { date: '2026-12-10', v: 2000 },
    worst: { date: '2026-12-11', v: -500 },
  });
});

test('monthSummary: an empty month', () => {
  assert.deepEqual(monthSummary({ trades: [], fees: [] }, '2026-12'), { daysTraded: 0, best: null, worst: null });
});
