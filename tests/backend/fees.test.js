import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };
const TRADE_H = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'];
const SIZE_H = ['trade_id', 'seq', 'date', 'size'];
const FEE_H = ['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at'];
const T1 = ['t1', 'open', '2026-12-01', '', 'US', 'AAPL', 'LONG', 1, 1, '', 'S', 'No', 100, '', '', '', '', '', '', '', 'app', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'];

function wire(b, at) {
  const token = b.ctx.createSessionToken_('a@x.com', at);
  return {
    ...b,
    save: (payload) => b.call({ token, action: 'fee.save', payload }),
    del: (payload) => b.call({ token, action: 'fee.delete', payload }),
    fees: () => JSON.parse(JSON.stringify(b.ctx.readTable_('Fees'))),
    trades: () => JSON.parse(JSON.stringify(b.ctx.readTable_('Trades'))),
    version: () => b.ctx.getVersion_()
  };
}

function setup() {
  return wire(loadBackend({ sheets: { Trades: [TRADE_H, T1], Sizes: [SIZE_H], Fees: [FEE_H] }, props: PROPS, now: T }), T);
}

function loadLater(s) {
  return wire(loadBackend({ sheets: s.ss.tabs, props: { ...PROPS, DATA_VERSION: s.props.getProperty('DATA_VERSION') }, now: T + 60000 }), T + 60000);
}

function fee(over = {}) {
  return { id: 'f1', date: '2026-12-02', trade_id: 't1', fee_type: 'trading', amount: -3.205, note: 'broker', base_updated_at: '', ...over };
}

test('new fee is stored and returned', () => {
  const s = setup();
  const v = s.version();
  const r = s.save(fee());
  assert.equal(r.ok, true);
  assert.equal(r.data.id, 'f1');
  assert.equal(r.data.date, '2026-12-02');
  assert.equal(r.data.trade_id, 't1');
  assert.equal(r.data.fee_type, 'trading');
  assert.equal(r.data.amount, -3.21);
  assert.equal(r.data.note, 'broker');
  assert.equal(r.data.created_at, r.data.updated_at);
  assert.match(r.data.updated_at, /\.000Z$/);
  assert.equal(s.fees().length, 1);
  assert.equal(s.version(), v + 1);
});

test('shared fee with blank trade_id is accepted', () => {
  const s = setup();
  const r = s.save(fee({ trade_id: '', fee_type: 'funding' }));
  assert.equal(r.ok, true);
  assert.equal(r.data.trade_id, '');
});

test('validation, in order', () => {
  const cases = [
    [{ id: undefined }, 'id'], [{ id: '' }, 'id'], [{ id: 'x'.repeat(65) }, 'id'], [{ id: 5 }, 'id'],
    [{ date: '2026-13-01' }, 'date'],
    [{ trade_id: 'nope' }, 'trade_id'], [{ trade_id: 7 }, 'trade_id'],
    [{ fee_type: 'other' }, 'fee_type'],
    [{ amount: 0 }, 'amount'], [{ amount: 0.004 }, 'amount'], [{ amount: '5' }, 'amount'], [{ amount: NaN }, 'amount'],
    [{ note: 'n'.repeat(501) }, 'note']
  ];
  for (const [over, field] of cases) {
    const s = setup();
    const v = s.version();
    const w = s.ss.writeCount;
    const r = s.save(fee(over));
    assert.deepEqual(r, { ok: false, error: 'invalid', field }, JSON.stringify(over));
    assert.equal(s.fees().length, 0);
    assert.equal(s.ss.writeCount, w);
    assert.equal(s.version(), v);
  }
  const s = setup();
  assert.equal(s.save(fee({ id: 'x'.repeat(64), note: 'n'.repeat(500) })).ok, true);
});

test('retry of the same save is unchanged', () => {
  const s = setup();
  const first = s.save(fee()).data;
  const v = s.version();
  const again = s.save(fee());
  assert.equal(again.ok, true);
  assert.deepEqual(again.data, first);
  assert.equal(s.version(), v);
  const l = loadLater(s);
  const edit = fee({ base_updated_at: first.updated_at, amount: -9 });
  assert.equal(l.save(edit).ok, true);
  const v2 = l.version();
  const retry = l.save(edit);
  assert.equal(retry.ok, true);
  assert.equal(retry.data.amount, -9);
  assert.equal(l.version(), v2);
  assert.equal(v2, v + 1);
});

test('edit with the current base updates', () => {
  const s = setup();
  const first = s.save(fee()).data;
  const l = loadLater(s);
  const r = l.save(fee({ base_updated_at: first.updated_at, note: 'changed' }));
  assert.equal(r.ok, true);
  assert.notEqual(r.data.updated_at, first.updated_at);
  assert.equal(r.data.created_at, first.created_at);
  assert.equal(l.fees()[0].note, 'changed');
});

test('stale base with different fields is a conflict', () => {
  const s = setup();
  const first = s.save(fee()).data;
  const l = loadLater(s);
  l.save(fee({ base_updated_at: first.updated_at, note: 'second' }));
  const v = l.version();
  const r = l.save(fee({ base_updated_at: first.updated_at, note: 'third' }));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'conflict');
  assert.equal(l.fees()[0].note, 'second');
  assert.equal(l.version(), v);
});

test('new id with a base set is a conflict', () => {
  const s = setup();
  const r = s.save(fee({ base_updated_at: '2026-12-01T00:00:00.000Z' }));
  assert.equal(r.ok, false);
  assert.equal(r.error, 'conflict');
  assert.equal(s.fees().length, 0);
});

test('delete removes the row', () => {
  const s = setup();
  const first = s.save(fee()).data;
  const v = s.version();
  const r = s.del({ id: 'f1', base_updated_at: first.updated_at });
  assert.equal(r.ok, true);
  assert.equal(s.fees().length, 0);
  assert.equal(s.version(), v + 1);
});

test('delete of a missing id succeeds without a version bump', () => {
  const s = setup();
  const v = s.version();
  const r = s.del({ id: 'zzz' });
  assert.deepEqual(r, { ok: true, data: { id: 'zzz' } });
  assert.equal(s.version(), v);
});

test('delete with a stale base is a conflict', () => {
  const s = setup();
  s.save(fee());
  const v = s.version();
  const r = s.del({ id: 'f1', base_updated_at: '2020-01-01T00:00:00.000Z' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'conflict');
  assert.equal(s.fees().length, 1);
  assert.equal(s.version(), v);
});

test("string notes like '=1+1' and '8/10' read back as text, and Trades is not written", () => {
  for (const note of ['=1+1', '8/10']) {
    const s = setup();
    const w = s.ss.writeCount;
    assert.equal(s.save(fee({ id: note, note })).ok, true);
    assert.strictEqual(s.fees()[0].note, note);
    assert.strictEqual(s.fees()[0].id, note);
    assert.equal(s.ss.writeCount, w + 1);
  }
});
