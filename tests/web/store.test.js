import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../web/js/store.js';

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

function serverData() {
  return {
    version: 3,
    lists: {},
    config: {},
    trades: [{ id: 't1', pair: 'EURUSD', total_size: 5000, size_count: 1 }],
    sizes: [{ trade_id: 't1', seq: 1, date: '2026-12-01', size: 5000 }],
    fees: [{ id: 'f1', amount: 10 }],
  };
}

test('queue survives a new store instance', () => {
  const storage = fakeStorage();
  const a = createStore(storage);
  const item = a.enqueue({ action: 'fee.save', payload: { id: 'f2' } });
  assert.ok(item.id);
  assert.ok(item.queuedAt);
  const b = createStore(storage);
  assert.deepEqual(b.queue(), [item]);
});

test('dequeue removes only that item and keeps order', () => {
  const s = createStore(fakeStorage());
  const x = s.enqueue({ action: 'fee.save', payload: { id: 'a' } });
  const y = s.enqueue({ action: 'fee.save', payload: { id: 'b' } });
  const z = s.enqueue({ action: 'fee.save', payload: { id: 'c' } });
  s.dequeue(y.id);
  assert.deepEqual(s.queue().map((i) => i.id), [x.id, z.id]);
});

test('applyQueue overlays an unsent new trade', () => {
  const s = createStore(fakeStorage());
  s.enqueue({
    action: 'trade.save',
    payload: { id: 't2', pair: 'GBPUSD', sizes: [
      { seq: 1, date: '2026-12-02', size: 12000 },
      { seq: 2, date: '2026-12-03', size: '8000' },
    ] },
  });
  const out = s.applyQueue(serverData());
  assert.equal(out.trades.length, 2);
  const t = out.trades[1];
  assert.equal(t.total_size, 20000);
  assert.equal(t.size_count, 2);
  assert.equal('sizes' in t, false);
  assert.deepEqual(out.sizes.filter((r) => r.trade_id === 't2'), [
    { trade_id: 't2', seq: 1, date: '2026-12-02', size: 12000 },
    { trade_id: 't2', seq: 2, date: '2026-12-03', size: '8000' },
  ]);
});

test('applyQueue replaces an edited trade in place', () => {
  const s = createStore(fakeStorage());
  const data = serverData();
  data.trades.push({ id: 't9', total_size: 1, size_count: 1 });
  data.sizes.push({ trade_id: 't9', seq: 1, date: 'd', size: 1 });
  s.enqueue({ action: 'trade.save', payload: { id: 't1', pair: 'USDJPY', sizes: [{ seq: 1, date: '2026-12-01', size: 7000 }] } });
  const out = s.applyQueue(data);
  assert.equal(out.trades.length, 2);
  assert.equal(out.trades[0].id, 't1');
  assert.equal(out.trades[0].pair, 'USDJPY');
  assert.equal(out.trades[0].total_size, 7000);
  assert.deepEqual(out.sizes.filter((r) => r.trade_id === 't1').map((r) => r.size), [7000]);
  assert.equal(out.sizes.filter((r) => r.trade_id === 't9').length, 1);
});

test('applyQueue removes a deleted trade and its sizes', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'trade.delete', payload: { id: 't1' } });
  const out = s.applyQueue(serverData());
  assert.equal(out.trades.length, 0);
  assert.equal(out.sizes.length, 0);
});

test('applyQueue upserts and deletes fees, ignores unknown actions', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'fee.save', payload: { id: 'f1', amount: 99 } });
  s.enqueue({ action: 'fee.save', payload: { id: 'f2', amount: 5 } });
  s.enqueue({ action: 'config.save', payload: {} });
  let out = s.applyQueue(serverData());
  assert.deepEqual(out.fees, [{ id: 'f1', amount: 99 }, { id: 'f2', amount: 5 }]);
  s.enqueue({ action: 'fee.delete', payload: { id: 'f1' } });
  out = s.applyQueue(serverData());
  assert.deepEqual(out.fees, [{ id: 'f2', amount: 5 }]);
});

test('applyQueue returns null without data and tolerates missing arrays', () => {
  const s = createStore(fakeStorage());
  assert.equal(s.applyQueue(null), null);
  s.enqueue({ action: 'fee.save', payload: { id: 'f1' } });
  const out = s.applyQueue({ version: 1 });
  assert.deepEqual(out.fees, [{ id: 'f1' }]);
  assert.deepEqual(out.trades, []);
});

test('applyQueue does not mutate its input', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'trade.save', payload: { id: 't1', sizes: [{ seq: 1, date: 'd', size: 1 }] } });
  s.enqueue({ action: 'fee.delete', payload: { id: 'f1' } });
  const data = serverData();
  const before = JSON.stringify(data);
  s.applyQueue(data);
  assert.equal(JSON.stringify(data), before);
});

test('corrupt cache and queue are treated as absent', () => {
  const storage = fakeStorage();
  storage.setItem('tj.cache', '{bad');
  storage.setItem('tj.queue', '{bad');
  const s = createStore(storage);
  assert.equal(s.loadCache(), null);
  assert.deepEqual(s.queue(), []);
});

test('cache round trip, clear, and quota failure is swallowed', () => {
  const storage = fakeStorage();
  const s = createStore(storage);
  s.saveCache(serverData());
  assert.equal(s.loadCache().version, 3);
  s.clearCache();
  assert.equal(s.loadCache(), null);
  const full = { ...storage, setItem() { throw new Error('quota'); } };
  assert.doesNotThrow(() => createStore(full).saveCache(serverData()));
  assert.throws(() => createStore(full).enqueue({ action: 'fee.save', payload: { id: 'x' } }));
});

test('drafts round trip and clear', () => {
  const s = createStore(fakeStorage());
  assert.equal(s.loadDraft('trade'), null);
  s.saveDraft('trade', { pair: 'EURUSD', note: 'x' });
  assert.deepEqual(s.loadDraft('trade'), { pair: 'EURUSD', note: 'x' });
  s.clearDraft('trade');
  assert.equal(s.loadDraft('trade'), null);
});

test('malformed queue entries are dropped and applyQueue does not throw', () => {
  const storage = fakeStorage();
  const valid = { id: 'q1', action: 'fee.save', payload: { id: 'f1', amount: 5 } };
  storage.setItem('tj.queue', JSON.stringify([null, {}, valid]));
  const s = createStore(storage);
  assert.deepEqual(s.queue(), [valid]);
  const out = s.applyQueue({ trades: [], sizes: [], fees: [] });
  assert.deepEqual(out.fees, [{ id: 'f1', amount: 5 }]);
});
