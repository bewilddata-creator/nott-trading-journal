import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };
const TRADE_H = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'];
const SIZE_H = ['trade_id', 'seq', 'date', 'size'];

function setup(sheets) {
  const b = loadBackend({
    sheets: sheets || { Trades: [TRADE_H], Sizes: [SIZE_H] },
    props: PROPS,
    now: T
  });
  const token = b.ctx.createSessionToken_('a@x.com', T);
  const save = (payload) => b.call({ token, action: 'trade.save', payload });
  const trades = () => JSON.parse(JSON.stringify(b.ctx.readTable_('Trades')));
  const sizes = () => JSON.parse(JSON.stringify(b.ctx.readTable_('Sizes')));
  const version = () => b.ctx.getVersion_();
  return { ...b, save, trades, sizes, version };
}

function closed(over = {}) {
  return {
    id: 'tr1', status: 'closed', date_opened: '2026-12-01', date_sold: '2026-12-03', type: 'LONG',
    market: 'US', instrument: 'AAPL', strategy: 'Breakout', rule_break: 'No', entry_price: 100, exit_price: 110,
    profit_loss: 50.5, total_vol: 1.2345, grade: 'green', grade_note: 'ok', feeling_before: 'a', feeling_during: 'b', feeling_after: 'c',
    sizes: [{ seq: 1, date: '2026-12-01', size: 10000 }, { seq: 2, date: '2026-12-02', size: 10000 }],
    base_updated_at: '',
    ...over
  };
}

test('create closed day trade', () => {
  const s = setup();
  const r = s.save(closed());
  assert.equal(r.ok, true);
  assert.equal(r.data.id, 'tr1');
  assert.equal(r.data.updated_at, new Date(T).toISOString());
  assert.equal(r.data.sizes.length, 2);
  const t = s.trades();
  assert.equal(t.length, 1);
  assert.equal(t[0].status, 'closed');
  assert.equal(t[0].total_size, 20000);
  assert.equal(t[0].size_count, 2);
  assert.equal(t[0].source, 'app');
  assert.equal(t[0].created_at, t[0].updated_at);
  assert.match(t[0].updated_at, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.equal(t[0].date_opened, '2026-12-01');
  const z = s.sizes();
  assert.equal(z.length, 2);
  assert.deepEqual(z.map((x) => x.seq), [1, 2]);
  assert.equal(s.version(), 2);
});

test('client totals ignored', () => {
  const s = setup();
  s.save(closed({ total_size: 1, size_count: 9 }));
  assert.equal(s.trades()[0].total_size, 20000);
  assert.equal(s.trades()[0].size_count, 2);
});

test('create open position blanks close fields', () => {
  const s = setup();
  const r = s.save(closed({ status: 'open', exit_price: 5, profit_loss: 3 }));
  assert.equal(r.ok, true);
  const t = s.trades()[0];
  assert.equal(t.exit_price, '');
  assert.equal(t.profit_loss, '');
  assert.equal(t.date_sold, '');
});

test('update with matching base keeps created_at and source, replaces sizes', () => {
  const s = setup();
  const first = s.save(closed()).data;
  s.save(closed({ id: 'other', sizes: [{ seq: 1, date: '2026-12-01', size: 7 }] }));
  s.ctx.Date; // no-op
  const later = loadLater(s);
  const r = later.save(closed({
    base_updated_at: first.updated_at, strategy: 'Pullback',
    sizes: [{ seq: 9, date: '2026-12-01', size: 1 }, { seq: 8, date: '2026-12-01', size: 2 }, { seq: 7, date: '2026-12-02', size: 3 }]
  }));
  assert.equal(r.ok, true);
  const t = later.trades().find((x) => x.id === 'tr1');
  assert.equal(t.strategy, 'Pullback');
  assert.equal(t.created_at, first.created_at);
  assert.equal(t.source, 'app');
  assert.equal(t.total_size, 6);
  assert.equal(t.size_count, 3);
  const mine = later.sizes().filter((x) => x.trade_id === 'tr1');
  assert.deepEqual(mine.map((x) => [x.seq, x.size]), [[1, 1], [2, 2], [3, 3]]);
  assert.equal(later.sizes().filter((x) => x.trade_id === 'other').length, 1);
  assert.equal(later.sizes().length, 4);
});

// Same sheets, later clock, so updated_at changes.
function loadLater(s) {
  const b = loadBackend({ sheets: s.ss.tabs, props: { ...PROPS, DATA_VERSION: s.props.getProperty('DATA_VERSION') }, now: T + 60000 });
  const token = b.ctx.createSessionToken_('a@x.com', T + 60000);
  return {
    ...b,
    save: (payload) => b.call({ token, action: 'trade.save', payload }),
    trades: () => JSON.parse(JSON.stringify(b.ctx.readTable_('Trades'))),
    sizes: () => JSON.parse(JSON.stringify(b.ctx.readTable_('Sizes'))),
    version: () => b.ctx.getVersion_()
  };
}

test('close an open position rounds profit_loss', () => {
  const s = setup();
  const first = s.save(closed({ status: 'open' })).data;
  const l = loadLater(s);
  const r = l.save(closed({ base_updated_at: first.updated_at, status: 'closed', date_sold: '2026-12-04', exit_price: 90, profit_loss: -684.075 }));
  assert.equal(r.ok, true);
  const t = l.trades()[0];
  assert.equal(t.status, 'closed');
  assert.equal(t.profit_loss, -684.08);
  assert.equal(t.date_sold, '2026-12-04');
});

test('retry with old base after success is idempotent', () => {
  const s = setup();
  const first = s.save(closed()).data;
  const l = loadLater(s);
  const edit = closed({ base_updated_at: first.updated_at, strategy: 'Pullback' });
  const ok = l.save(edit);
  assert.equal(ok.ok, true);
  const v = l.version();
  const writes = l.ss.writeCount;
  const again = l.save(edit);
  assert.equal(again.ok, true);
  assert.equal(again.data.updated_at, ok.data.updated_at);
  assert.equal(again.data.sizes.length, 2);
  assert.equal(l.version(), v);
  assert.equal(l.ss.writeCount, writes);
  assert.equal(l.sizes().length, 2);
});

test('conflicts', () => {
  const s = setup();
  const first = s.save(closed()).data;
  const l = loadLater(s);
  l.save(closed({ base_updated_at: first.updated_at, strategy: 'X' }));
  const stale = l.save(closed({ base_updated_at: first.updated_at, strategy: 'Y' }));
  assert.deepEqual(stale, { ok: false, error: 'conflict' });
  const dup = l.save(closed({ base_updated_at: '' }));
  assert.equal(dup.error, 'conflict');
  const fresh = setup();
  assert.equal(fresh.save(closed({ id: 'new', base_updated_at: '2026-01-01T00:00:00.000Z' })).error, 'conflict');
});

const BAD = [
  ['id', { id: '' }], ['id', { id: 5 }], ['id', { id: 'x'.repeat(65) }],
  ['status', { status: 'done' }],
  ['date_opened', { date_opened: '2026-02-30' }], ['date_opened', { date_opened: 5 }],
  ['type', { type: 'Long' }],
  ['market', { market: '  ' }], ['market', { market: 'x'.repeat(61) }], ['market', { market: 3 }],
  ['instrument', { instrument: '' }], ['strategy', { strategy: '' }],
  ['rule_break', { rule_break: 'Maybe' }],
  ['entry_price', { entry_price: 0 }], ['entry_price', { entry_price: '100' }], ['entry_price', { entry_price: NaN }],
  ['total_vol', { total_vol: -1 }], ['total_vol', { total_vol: '5' }],
  ['sizes', { sizes: [] }], ['sizes', { sizes: 'x' }],
  ['sizes', { sizes: Array.from({ length: 51 }, () => ({ date: '2026-12-01', size: 1 })) }],
  ['sizes', { sizes: [{ date: '2026-12-01', size: 0 }] }],
  ['sizes', { sizes: [{ date: '2026-12-01', size: '5' }] }],
  ['sizes', { sizes: [{ date: '2026-11-30', size: 5 }] }],
  ['sizes', { sizes: [{ date: '2026-12-32', size: 5 }] }],
  ['date_sold', { date_sold: '2026-11-30' }], ['date_sold', { date_sold: '' }],
  ['exit_price', { exit_price: 0 }], ['exit_price', { exit_price: '' }],
  ['profit_loss', { profit_loss: '' }], ['profit_loss', { profit_loss: Infinity }],
  ['grade', { grade: 'blue' }],
  ['grade_note', { grade_note: 'x'.repeat(501) }],
  ['feeling_before', { feeling_before: 'x'.repeat(5001) }],
  ['feeling_during', { feeling_during: 'x'.repeat(5001) }],
  ['feeling_after', { feeling_after: 7 }]
];

for (const [field, over] of BAD) {
  test(`invalid ${field}: ${JSON.stringify(over).slice(0, 40)}`, () => {
    const s = setup();
    const r = s.save(closed(over));
    assert.deepEqual(r, { ok: false, error: 'invalid', field });
  });
}

test('open position ignores close-field problems', () => {
  const s = setup();
  assert.equal(s.save(closed({ status: 'open', date_sold: 'junk', exit_price: 'x', profit_loss: 'y' })).ok, true);
});

test('grade may be empty, text is trimmed', () => {
  const s = setup();
  assert.equal(s.save(closed({ grade: '', grade_note: '', total_vol: '', market: '  US  ' })).ok, true);
  assert.equal(s.trades()[0].market, 'US');
  assert.strictEqual(s.trades()[0].total_vol, '');
});

test('invalid payload writes nothing', () => {
  const s = setup();
  s.save(closed());
  const writes = s.ss.writeCount;
  const v = s.version();
  const snap = JSON.stringify(s.ss.tabs);
  assert.equal(s.save(closed({ id: 'tr2', strategy: '' })).ok, false);
  assert.equal(s.ss.writeCount, writes);
  assert.equal(s.version(), v);
  assert.equal(JSON.stringify(s.ss.tabs), snap);
});

test('journal text starting with = is stored and read back identical', () => {
  const s = setup();
  s.save(closed({ feeling_before: '-5 lost, felt bad' }));
  assert.equal(s.trades()[0].feeling_before, '-5 lost, felt bad');
});
