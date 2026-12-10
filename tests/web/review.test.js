import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewStats, reviewScopes } from '../../web/js/analytics/review.js';
import { breakdownTotal } from '../../web/js/analytics/pnl.js';

function trade(id, o = {}) {
  return { id, status: 'closed', date_sold: '2026-12-02', profit_loss: 0, type: 'long', instrument: 'AAA', strategy: '', rule_break: 'No', grade: '', market: '', ...o };
}
function fee(id, o = {}) {
  return { id, date: '2026-12-02', trade_id: '', fee_type: 'funding', amount: 0, ...o };
}
const Y = { from: '2026-01-01', to: '2026-12-31' };

test('reviewScopes uses the year of today', () => {
  assert.deepEqual(reviewScopes('2026-12-10'), [
    { title: 'This year (2026)', from: '2026-01-01', to: '2026-12-31' },
    { title: 'All time', from: null, to: null },
  ]);
});

test('net zero is neither win nor loss; win uses net not raw P/L', () => {
  const data = {
    trades: [
      trade('a', { profit_loss: 5 }),
      trade('b', { profit_loss: 1 }),
      trade('c', { profit_loss: 2 }),
      trade('d', { profit_loss: '' }),
    ],
    fees: [fee('f1', { trade_id: 'b', amount: -2 }), fee('f2', { trade_id: 'c', amount: -2 })],
  };
  const s = reviewStats(data, Y);
  assert.equal(s.wins, 1);
  assert.equal(s.losses, 1);
  assert.equal(s.winRate, 0.5);
});

test('averages are rounded integer cents, losses negative; null when none', () => {
  const data = { trades: [trade('a', { profit_loss: 1 }), trade('b', { profit_loss: 2 }), trade('c', { profit_loss: 0.01 }), trade('d', { profit_loss: -3 })], fees: [] };
  const s = reviewStats(data, Y);
  assert.equal(s.avgWinCents, Math.round((100 + 200 + 1) / 3));
  assert.equal(s.avgLossCents, -300);
  const none = reviewStats({ trades: [], fees: [] }, Y);
  assert.equal(none.winRate, null);
  assert.equal(none.avgWinCents, null);
  assert.equal(none.avgLossCents, null);
});

test('carry split by fee type', () => {
  const data = {
    trades: [],
    fees: [
      fee('1', { fee_type: 'funding', amount: -1 }),
      fee('2', { fee_type: 'trading', amount: -2 }),
      fee('3', { fee_type: 'both', amount: -3 }),
      fee('4', { fee_type: 'funding', amount: -0.5 }),
    ],
  };
  const s = reviewStats(data, Y);
  assert.deepEqual(s.carry, { totalCents: -650, fundingCents: -150, tradingCents: -200, notSureCents: -300 });
  assert.equal(s.plCents, -650);
});

test('year scope excludes last year; all time includes it', () => {
  const data = {
    trades: [trade('a', { profit_loss: 10 }), trade('o', { date_sold: '2025-12-30', profit_loss: 50 })],
    fees: [fee('f', { amount: -1 }), fee('g', { date: '2025-06-01', amount: -4 })],
  };
  assert.equal(reviewStats(data, Y).plCents, 900);
  assert.equal(reviewStats(data, Y).carry.totalCents, -100);
  assert.equal(reviewStats(data, { from: null, to: null }).plCents, 5500);
});

test('breakdown labels and totals equal plCents', () => {
  const data = {
    trades: [
      trade('a', { profit_loss: 10, grade: 'green', strategy: 'Break', market: 'US', rule_break: 'Yes' }),
      trade('b', { profit_loss: -4, grade: 'red' }),
      trade('c', { profit_loss: 3, grade: 'yellow', rule_break: '' }),
      trade('d', { profit_loss: 1, grade: 'x' }),
    ],
    fees: [fee('f', { trade_id: 'a', amount: -1 }), fee('g', { amount: -2 })],
  };
  const s = reviewStats(data, Y);
  for (const k of ['byStrategy', 'byRuleBreak', 'byGrade', 'byMarket']) assert.equal(breakdownTotal(s[k]), s.plCents);
  const keys = (b) => b.rows.map((r) => r.key).sort();
  assert.deepEqual(keys(s.byGrade), ['Bad', 'Good', 'Medium', 'No grade']);
  assert.deepEqual(keys(s.byStrategy), ['Break', 'No strategy']);
  assert.deepEqual(keys(s.byRuleBreak), ['No', 'Yes']);
  assert.deepEqual(keys(s.byMarket), ['No market', 'US']);
});
