import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodSummary, dayPnl, netResultCents, breakdown, breakdownTotal } from '../../web/js/analytics/pnl.js';

function trade(id, o = {}) {
  return { id, status: 'closed', date_sold: '', profit_loss: '', type: 'long', instrument: 'AAA', size_count: 0, ...o };
}
function fee(id, o = {}) {
  return { id, date: '2026-12-02', trade_id: '', fee_type: 'funding', amount: 0, ...o };
}

test('PRD 15 example: day P/L and net result', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: 40 });
  const fees = [fee('f1', { date: '2026-12-02', trade_id: 't1', amount: -3.2 }), fee('f2', { date: '2026-12-03', trade_id: 't1', amount: -2.8 })];
  const data = { trades: [t], fees };
  assert.equal(dayPnl(data, '2026-12-02').plCents, -320);
  assert.equal(dayPnl(data, '2026-12-03').plCents, -280);
  assert.equal(dayPnl(data, '2026-12-04').plCents, 4000);
  assert.equal(dayPnl(data, '2026-12-04').tradeCount, 1);
  assert.equal(dayPnl(data, '2026-12-02').feeCents, -320);
  assert.equal(netResultCents(t, fees), 3400);
  assert.equal(periodSummary(data, '2026-12-01', '2026-12-31').plCents, 3400);
});

test('shared fee counts in day and month P/L and sharedCents, not in a trade net', () => {
  const t = trade('t1', { date_sold: '2026-12-04', profit_loss: 10 });
  const fees = [fee('s1', { date: '2026-12-04', amount: -4.1 })];
  const data = { trades: [t], fees };
  assert.equal(dayPnl(data, '2026-12-04').plCents, 590);
  const s = periodSummary(data, '2026-12-01', '2026-12-31');
  assert.equal(s.plCents, 590);
  assert.equal(s.carryCents, -410);
  const b = breakdown(data, '2026-12-01', '2026-12-31', (x) => x.type);
  assert.equal(b.sharedCents, -410);
  assert.equal(netResultCents(t, fees), 1000);
});

test('fee in the period for a trade closed last month counts under its key with count 0', () => {
  const t = trade('t1', { date_sold: '2026-11-20', profit_loss: 50, instrument: 'XYZ' });
  const data = { trades: [t], fees: [fee('f1', { date: '2026-12-08', trade_id: 't1', amount: -1.5 })] };
  const b = breakdown(data, '2026-12-06', '2026-12-12', (x) => x.instrument);
  assert.deepEqual(b.rows, [{ key: 'XYZ', plCents: -150, count: 0 }]);
  assert.equal(b.sharedCents, 0);
});

test('open trades give no P/L or count, but their fees count', () => {
  const t = trade('t1', { status: 'open', instrument: 'OPN' });
  const data = { trades: [t], fees: [fee('f1', { date: '2026-12-05', trade_id: 't1', amount: -2 })] };
  const s = periodSummary(data, '2026-12-01', '2026-12-31');
  assert.equal(s.plCents, -200);
  assert.equal(s.trades.length, 0);
  assert.equal(s.tradingDays, 0);
  const b = breakdown(data, '2026-12-01', '2026-12-31', (x) => x.instrument);
  assert.deepEqual(b.rows, [{ key: 'OPN', plCents: -200, count: 0 }]);
});

test('tradingDays counts distinct date_sold; missing P/L counts but adds 0', () => {
  const data = {
    trades: [
      trade('a', { date_sold: '2026-12-01', profit_loss: 1 }),
      trade('b', { date_sold: '2026-12-01', profit_loss: '' }),
      trade('c', { date_sold: '2026-12-02', profit_loss: null }),
    ],
    fees: [],
  };
  const s = periodSummary(data, '2026-12-01', '2026-12-31');
  assert.equal(s.tradingDays, 2);
  assert.equal(s.trades.length, 3);
  assert.equal(s.plCents, 100);
  const b = breakdown(data, null, null, () => 'k');
  assert.deepEqual(b.rows, [{ key: 'k', plCents: 100, count: 3 }]);
});

test('amounts like 0.1 + 0.2 are exact in cents', () => {
  const data = { trades: [trade('a', { date_sold: '2026-12-01', profit_loss: 0.1 })], fees: [fee('f', { date: '2026-12-01', amount: 0.2 })] };
  assert.equal(dayPnl(data, '2026-12-01').plCents, 30);
});

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('breakdowns add up to the period P/L for name, type and adds keys', () => {
  const rnd = mulberry32(20261210);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const day = (n) => `2026-12-${String(n).padStart(2, '0')}`;
  const trades = [];
  for (let i = 0; i < 40; i++) {
    const open = rnd() < 0.2;
    trades.push(trade(`t${i}`, {
      status: open ? 'open' : 'closed',
      date_sold: open ? '' : day(1 + Math.floor(rnd() * 28)),
      profit_loss: open || rnd() < 0.05 ? '' : Math.round((rnd() - 0.45) * 200000) / 100,
      instrument: pick(['AAA', 'BBB', 'CCC', 'DDD']),
      type: pick(['long', 'short']),
      size_count: Math.floor(rnd() * 4),
    }));
  }
  const fees = [];
  for (let i = 0; i < 30; i++) {
    const r = rnd();
    const trade_id = r < 0.2 ? '' : r < 0.3 ? 'ghost' : pick(trades).id;
    fees.push(fee(`f${i}`, { date: day(1 + Math.floor(rnd() * 28)), trade_id, amount: Math.round((rnd() - 0.8) * 2000) / 100 }));
  }
  const data = { trades, fees };
  const keys = [(t) => t.instrument, (t) => t.type, (t) => t.size_count];
  for (const [from, to] of [['2026-12-01', '2026-12-31'], ['2026-12-06', '2026-12-12'], ['2026-12-10', '2026-12-10']]) {
    const s = periodSummary(data, from, to);
    for (const keyOf of keys) {
      const b = breakdown(data, from, to, keyOf);
      assert.equal(breakdownTotal(b), s.plCents, `${from}..${to}`);
      assert.equal(b.rows.reduce((n, r) => n + r.count, 0), s.trades.length);
    }
  }
  const all = periodSummary(data, null, null);
  assert.equal(breakdownTotal(breakdown(data, null, null, (t) => t.type)), all.plCents);
});

test('breakdown: a fee whose linked trade has a null key is shared', () => {
  const data = {
    trades: [
      { id: 'a', status: 'closed', date_sold: '2026-12-10', profit_loss: 10 },
      { id: 'b', status: 'open', date_sold: '', profit_loss: '' },
    ],
    fees: [{ id: 'f', date: '2026-12-10', trade_id: 'b', amount: -3 }],
  };
  const b = breakdown(data, null, null, (t) => (t.date_sold ? 'sold' : null));
  assert.deepEqual(b, { rows: [{ key: 'sold', plCents: 1000, count: 1 }], sharedCents: -300 });
});
