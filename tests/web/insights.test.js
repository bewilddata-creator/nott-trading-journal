import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  winLossStats, streaks, WEEKDAYS, weekdayKey, HELD, heldKey, runningPnl, monthlyPnl,
} from '../../web/js/analytics/insights.js';
import { dayPnl, periodSummary } from '../../web/js/analytics/pnl.js';

function trade(id, o = {}) {
  return {
    id, status: 'closed', date_opened: '2026-12-01', date_sold: '2026-12-10', profit_loss: 0,
    created_at: '2026-12-10T01:00:00Z', ...o,
  };
}
function fee(id, o = {}) {
  return { id, date: '2026-12-10', trade_id: '', fee_type: 'funding', amount: 0, ...o };
}
const mixed = () => [
  trade('a', { profit_loss: 10 }), trade('b', { profit_loss: 20 }), trade('c', { profit_loss: -90 }),
  trade('d', { profit_loss: 0 }), trade('e', { profit_loss: '' }),
];

test('win/loss stats: zero and blank P/L are neither', () => {
  assert.deepEqual(winLossStats({ trades: mixed(), fees: [] }, null, null), {
    wins: 2, losses: 1, winRate: 2 / 3, avgWinCents: 1500, avgLossCents: -9000,
    bestWinCents: 2000, worstLossCents: -9000,
  });
});

test('win/loss stats: linked fees count towards the result', () => {
  const s = winLossStats({ trades: mixed(), fees: [fee('f', { trade_id: 'a', amount: -15 })] }, null, null);
  assert.equal(s.wins, 1);
  assert.equal(s.losses, 2);
});

test('win/loss stats: nulls when a side or everything is missing', () => {
  const s = winLossStats({ trades: [trade('a', { profit_loss: 10 })], fees: [] }, null, null);
  assert.equal(s.avgLossCents, null);
  assert.equal(s.worstLossCents, null);
  assert.deepEqual(winLossStats({ trades: [], fees: [] }, null, null), {
    wins: 0, losses: 0, winRate: null, avgWinCents: null, avgLossCents: null,
    bestWinCents: null, worstLossCents: null,
  });
});

test('win/loss stats: only losses', () => {
  const s = winLossStats({ trades: [trade('a', { profit_loss: -10 })], fees: [] }, null, null);
  assert.equal(s.avgWinCents, null);
  assert.equal(s.bestWinCents, null);
  assert.equal(s.winRate, 0);
});

test('win/loss stats: only closed trades sold inside the range', () => {
  const data = {
    trades: [
      trade('a', { profit_loss: 10 }), trade('b', { profit_loss: -5, date_sold: '2026-11-30' }),
      trade('c', { profit_loss: -5, date_sold: '2027-01-01' }), trade('d', { profit_loss: -5, status: 'open' }),
    ],
    fees: [],
  };
  const s = winLossStats(data, '2026-12-01', '2026-12-31');
  assert.equal(s.wins, 1);
  assert.equal(s.losses, 0);
});

// One trade per day, oldest first, from a string like 'WWL0'.
const run = (s) => [...s].map((c, i) => trade(`t${i}`, {
  date_sold: `2026-12-${String(i + 1).padStart(2, '0')}`, profit_loss: c === 'W' ? 1 : c === 'L' ? -1 : 0,
}));

test('streaks: runs are read in date order, not array order', () => {
  const t = run('WWLWWW');
  const data = { trades: [t[4], t[2], t[0], t[5], t[1], t[3]], fees: [] };
  assert.deepEqual(streaks(data), { current: { kind: 'W', n: 3 }, bestWin: 3, worstLoss: 1 });
});

test('streaks: same day is ordered by created_at, then id', () => {
  const byCreated = [
    trade('a', { profit_loss: -1, created_at: '2026-12-10T02:00:00Z' }),
    trade('b', { profit_loss: 1, created_at: '2026-12-10T01:00:00Z' }),
  ];
  assert.deepEqual(streaks({ trades: byCreated, fees: [] }).current, { kind: 'L', n: 1 });
  const byId = [trade('b', { profit_loss: -1 }), trade('a', { profit_loss: 1 })];
  assert.deepEqual(streaks({ trades: byId, fees: [] }).current, { kind: 'L', n: 1 });
});

test('streaks: a queued row with no created_at counts as the newest of its day', () => {
  const trades = [trade('a', { profit_loss: -1, created_at: '' }), trade('b', { profit_loss: 1 })];
  assert.deepEqual(streaks({ trades, fees: [] }).current, { kind: 'L', n: 1 });
});

test('streaks: zero, blank and open trades do not break a run', () => {
  assert.equal(streaks({ trades: run('L0L'), fees: [] }).worstLoss, 2);
  const t = run('LWL');
  t[1].status = 'open';
  assert.equal(streaks({ trades: t, fees: [] }).worstLoss, 2);
  t[1] = { ...t[1], status: 'closed', profit_loss: '' };
  assert.equal(streaks({ trades: t, fees: [] }).worstLoss, 2);
});

test('streaks: linked fees can turn a win into a loss', () => {
  const data = { trades: run('LW'), fees: [fee('f', { trade_id: 't1', amount: -2 })] };
  assert.deepEqual(streaks(data).current, { kind: 'L', n: 2 });
});

test('streaks: empty data', () => {
  assert.deepEqual(streaks({ trades: [], fees: [] }), { current: null, bestWin: 0, worstLoss: 0 });
});

test('weekday key is the day sold, Monday first', () => {
  assert.deepEqual(WEEKDAYS, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(weekdayKey(trade('a', { date_sold: '2026-12-10' })), 'Thu');
  assert.equal(weekdayKey(trade('a', { date_sold: '2026-12-13' })), 'Sun');
  assert.equal(weekdayKey(trade('a', { date_sold: '2026-12-14' })), 'Mon');
});

test('weekday and held keys are null for an unsold trade', () => {
  const open = trade('a', { status: 'open', date_sold: '' });
  assert.equal(weekdayKey(open), null);
  assert.equal(heldKey(open), null);
});

test('held key buckets days from opened to sold', () => {
  assert.deepEqual(HELD, ['Same day', '1 day', '2–3 days', '4+ days']);
  const held = (date_opened, date_sold = '2026-12-31') => heldKey(trade('a', { date_opened, date_sold }));
  assert.equal(held('2026-12-31'), 'Same day');
  assert.equal(held('2026-12-30'), '1 day');
  assert.equal(held('2026-12-29'), '2–3 days');
  assert.equal(held('2026-12-28'), '2–3 days');
  assert.equal(held('2026-12-27'), '4+ days');
  assert.equal(held('2026-12-01'), '4+ days');
  assert.equal(held(''), 'Same day');
  assert.equal(held('2027-01-02'), 'Same day');
});

test('running P/L: one point per date with a trade or a fee, fees included', () => {
  const data = {
    trades: [
      trade('b', { date_sold: '2026-12-03', profit_loss: -30 }), trade('a', { date_sold: '2026-12-01', profit_loss: 10 }),
      trade('c', { date_sold: '', status: 'open', profit_loss: 99 }),
    ],
    fees: [fee('f', { date: '2026-12-02', amount: -5 })],
  };
  assert.deepEqual(runningPnl(data), [
    { date: '2026-12-01', cents: 1000 }, { date: '2026-12-02', cents: 500 }, { date: '2026-12-03', cents: -2500 },
  ]);
  assert.equal(runningPnl(data).at(-1).cents,
    ['2026-12-01', '2026-12-02', '2026-12-03'].reduce((n, d) => n + dayPnl(data, d).plCents, 0));
  assert.deepEqual(runningPnl({ trades: [], fees: [] }), []);
});

test('monthly P/L: no gaps, matching the period totals', () => {
  const data = {
    trades: [trade('a', { date_sold: '2026-10-05', profit_loss: 10 }), trade('b', { profit_loss: -4 })],
    fees: [fee('f', { date: '2026-10-31', amount: -1 })],
  };
  assert.deepEqual(monthlyPnl(data, '2026-12-29'), [
    { ym: '2026-10', cents: 900 }, { ym: '2026-11', cents: 0 }, { ym: '2026-12', cents: -400 },
  ]);
  assert.equal(monthlyPnl(data, '2026-12-29')[0].cents, periodSummary(data, '2026-10-01', '2026-10-31').plCents);
});

test('monthly P/L: runs to today across a year end; empty data gives nothing', () => {
  const data = { trades: [], fees: [fee('f', { date: '2026-11-15', amount: -2 })] };
  assert.deepEqual(monthlyPnl(data, '2027-01-02'), [
    { ym: '2026-11', cents: -200 }, { ym: '2026-12', cents: 0 }, { ym: '2027-01', cents: 0 },
  ]);
  assert.deepEqual(monthlyPnl({ trades: [], fees: [] }, '2026-12-29'), []);
});
