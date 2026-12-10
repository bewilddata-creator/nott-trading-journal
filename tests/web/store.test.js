import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, mergeConfirmed, updateListValues } from '../../web/js/store.js';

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

test('enqueue stores the source on the item, and omits it when not given', () => {
  const s = createStore(fakeStorage());
  const a = s.enqueue({ action: 'fee.save', payload: { id: 'a' }, source: 'https://a.example/exec' });
  const b = s.enqueue({ action: 'fee.save', payload: { id: 'b' } });
  assert.equal(a.source, 'https://a.example/exec');
  assert.equal('source' in b, false);
  assert.deepEqual(s.queue().map((i) => i.source), ['https://a.example/exec', undefined]);
});

test('rebaseQueue sets base_updated_at on saves and deletes for that id only', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'trade.save', payload: { id: 'n1', base_updated_at: '' } });
  s.enqueue({ action: 'trade.save', payload: { id: 'other', base_updated_at: 'X' } });
  s.enqueue({ action: 'trade.delete', payload: { id: 'n1', base_updated_at: '' } });
  s.enqueue({ action: 'fee.save', payload: { id: 'other', base_updated_at: 'Y' } });
  s.enqueue({ action: 'trade.archive', payload: { id: 'n1', base_updated_at: 'Z' } });
  s.rebaseQueue('n1', 'T1');
  assert.deepEqual(s.queue().map((i) => [i.action, i.payload.id, i.payload.base_updated_at]), [
    ['trade.save', 'n1', 'T1'],
    ['trade.save', 'other', 'X'],
    ['trade.delete', 'n1', 'T1'],
    ['fee.save', 'other', 'Y'],
    ['trade.archive', 'n1', 'Z'],
  ]);
});

test('applyQueue appends a list.add value with the next sort, trimmed, active', () => {
  const s = createStore(fakeStorage());
  const data = {
    ...serverData(),
    lists: [
      { list: 'strategy', value: 'Breakout', parent: '', active: true, sort: 1 },
      { list: 'strategy', value: 'Range', parent: '', active: true, sort: 4 },
      { list: 'market', value: 'Crypto', parent: '', active: true, sort: 9 },
    ],
  };
  s.enqueue({ action: 'list.add', payload: { list: 'strategy', value: '  Scalp  ' } });
  s.enqueue({ action: 'list.add', payload: { list: 'instrument', value: 'BTC', parent: 'Crypto' } });
  const out = s.applyQueue(data);
  assert.deepEqual(out.lists.slice(3), [
    { list: 'strategy', value: 'Scalp', parent: '', active: true, sort: 5 },
    { list: 'instrument', value: 'BTC', parent: 'Crypto', active: true, sort: 1 },
  ]);
  assert.equal(data.lists.length, 3);
});

test('applyQueue does not add a list value that exists in another case', () => {
  const s = createStore(fakeStorage());
  const data = { ...serverData(), lists: [{ list: 'strategy', value: 'Breakout', parent: '', active: true, sort: 1 }] };
  s.enqueue({ action: 'list.add', payload: { list: 'strategy', value: ' breakout ' } });
  assert.equal(s.applyQueue(data).lists.length, 1);
});

test('applyQueue list.add re-shows a hidden value that exists in another case', () => {
  const s = createStore(fakeStorage());
  const hidden = { list: 'strategy', value: 'Breakout', parent: '', active: false, sort: 1 };
  const data = { ...serverData(), lists: [hidden] };
  s.enqueue({ action: 'list.add', payload: { list: 'strategy', value: 'breakout' } });
  assert.deepEqual(s.applyQueue(data).lists, [{ ...hidden, active: true }]);
  assert.equal(hidden.active, false);
});

test('applyQueue list.add works when lists is absent', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'list.add', payload: { list: 'market', value: 'FX' } });
  assert.deepEqual(s.applyQueue({ trades: [] }).lists, [
    { list: 'market', value: 'FX', parent: '', active: true, sort: 1 },
  ]);
});

test('applyQueue keeps updated_at, created_at and source of an edited trade', () => {
  const s = createStore(fakeStorage());
  const data = serverData();
  data.trades[0] = { ...data.trades[0], updated_at: 'U1', created_at: 'C1', source: 'app' };
  s.enqueue({ action: 'trade.save', payload: { id: 't1', pair: 'USDJPY', base_updated_at: 'U1', sizes: [{ seq: 1, date: 'd', size: 1 }] } });
  const t = s.applyQueue(data).trades[0];
  assert.equal(t.pair, 'USDJPY');
  assert.equal(t.updated_at, 'U1');
  assert.equal(t.created_at, 'C1');
  assert.equal(t.source, 'app');
});

test('mergeConfirmed upserts a saved trade row and replaces its sizes', () => {
  const data = serverData();
  const result = {
    id: 't1', pair: 'GBPUSD', total_size: 3, size_count: 2, updated_at: 'U1',
    sizes: [{ trade_id: 't1', seq: 1, date: '2026-12-01', size: 1 }, { trade_id: 't1', seq: 2, date: '2026-12-02', size: 2 }],
  };
  const out = mergeConfirmed(data, 'trade.save', { id: 't1' }, result);
  assert.deepEqual(out.trades, [{ id: 't1', pair: 'GBPUSD', total_size: 3, size_count: 2, updated_at: 'U1' }]);
  assert.deepEqual(out.sizes, result.sizes);
  assert.equal(out.version, 3);
  assert.deepEqual(out.fees, data.fees);
  assert.deepEqual(data, serverData(), 'input not mutated');
  const added = mergeConfirmed(data, 'trade.save', { id: 'n' }, { id: 'n', updated_at: 'U1', sizes: [{ trade_id: 'n', seq: 1, date: 'd', size: 1 }] });
  assert.deepEqual(added.trades.map((t) => t.id), ['t1', 'n']);
  assert.equal(added.sizes.length, 2);
});

test('mergeConfirmed removes a deleted trade and its sizes', () => {
  const out = mergeConfirmed(serverData(), 'trade.delete', { id: 't1' }, { id: 't1' });
  assert.deepEqual(out.trades, []);
  assert.deepEqual(out.sizes, []);
  assert.equal(out.fees.length, 1);
});

test('mergeConfirmed replaces lists from a list.add result', () => {
  const lists = [{ list: 'market', value: 'FX', parent: '', active: true, sort: 1 }];
  assert.deepEqual(mergeConfirmed(serverData(), 'list.add', { list: 'market', value: 'FX' }, { lists }).lists, lists);
});

test('mergeConfirmed leaves data alone for unusable results and unknown actions', () => {
  const data = serverData();
  assert.equal(mergeConfirmed(data, 'trade.save', { id: 't1' }, {}), data);
  assert.equal(mergeConfirmed(data, 'trade.save', { id: 't1' }, null), data);
  assert.equal(mergeConfirmed(data, 'list.add', {}, {}), data);
  assert.equal(mergeConfirmed(data, 'fee.save', { id: 'f1' }, { id: 'f1' }), data);
  assert.equal(mergeConfirmed(null, 'trade.save', { id: 't1' }, { id: 't1', updated_at: 'U' }), null);
});

test('mergeConfirmed tolerates missing arrays and a result without sizes', () => {
  const out = mergeConfirmed({ version: 1 }, 'trade.save', { id: 'a' }, { id: 'a', updated_at: 'U' });
  assert.deepEqual(out.trades, [{ id: 'a', updated_at: 'U' }]);
  assert.deepEqual(out.sizes, []);
});

test('applyQueue keeps a queued fee\'s created_at from the cached row and drops base_updated_at', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'fee.save', payload: { id: 'f1', amount: 20, base_updated_at: 'x' } });
  s.enqueue({ action: 'fee.save', payload: { id: 'f9', amount: 5, base_updated_at: 'y' } });
  const data = { ...serverData(), fees: [{ id: 'f1', amount: 10, created_at: 'c1', updated_at: 'u1' }] };
  const out = s.applyQueue(data);
  assert.deepEqual(out.fees[0], { id: 'f1', amount: 20, created_at: 'c1', updated_at: 'u1' });
  assert.deepEqual(out.fees[1], { id: 'f9', amount: 5 });
});

test('rebaseQueue rebases a queued fee.save and fee.delete for the same id', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'fee.save', payload: { id: 'f1', base_updated_at: 'a' } });
  s.enqueue({ action: 'fee.delete', payload: { id: 'f1', base_updated_at: 'a' } });
  s.rebaseQueue('f1', 'b');
  assert.deepEqual(s.queue().map((i) => i.payload.base_updated_at), ['b', 'b']);
});

test('mergeConfirmed upserts a saved fee and removes a deleted one', () => {
  const data = serverData();
  const row = { id: 'f1', amount: 11, updated_at: 'u2' };
  const saved = mergeConfirmed(data, 'fee.save', { id: 'f1' }, row);
  assert.deepEqual(saved.fees, [row]);
  assert.equal(mergeConfirmed(data, 'fee.save', {}, { id: 'f1' }), data);
  assert.deepEqual(mergeConfirmed(data, 'fee.delete', { id: 'f1' }, { id: 'f1' }).fees, []);
  assert.deepEqual(mergeConfirmed(data, 'fee.delete', { id: 'f1' }, {}).fees, []);
});

test('applyQueue removes a deleted fee', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'fee.delete', payload: { id: 'f1' } });
  assert.deepEqual(s.applyQueue(serverData()).fees, []);
});

function sampleLists() {
  return [
    { list: 'market', value: 'FX', parent: '', active: true, sort: 1 },
    { list: 'market', value: 'Gold', parent: '', active: true, sort: 2 },
    { list: 'instrument', value: 'EURUSD', parent: 'FX', active: true, sort: 1 },
    { list: 'instrument', value: 'GBPUSD', parent: 'fx', active: true, sort: 2 },
    { list: 'instrument', value: 'XAUUSD', parent: 'Gold', active: true, sort: 3 },
    { list: 'strategy', value: 'A', parent: '', active: true, sort: 1 },
    { list: 'strategy', value: 'B', parent: '', active: true, sort: 2 },
    { list: 'strategy', value: 'C', parent: '', active: true, sort: 3 },
  ];
}
const strategies = (l) => l.filter((r) => r.list === 'strategy').map((r) => `${r.value}:${r.sort}`);

test('updateListValues renames a value, case-only change allowed, duplicate ignored', () => {
  const l = sampleLists();
  assert.equal(updateListValues(l, { list: 'strategy', value: ' a ', new_value: 'Alpha' })[5].value, 'Alpha');
  assert.equal(updateListValues(l, { list: 'strategy', value: 'A', new_value: 'a' })[5].value, 'a');
  assert.deepEqual(updateListValues(l, { list: 'strategy', value: 'A', new_value: 'b' }), l);
  assert.equal(l[5].value, 'A');
});

test('updateListValues renaming a market renames its instruments parents', () => {
  const out = updateListValues(sampleLists(), { list: 'market', value: 'FX', new_value: 'Forex' });
  assert.equal(out[0].value, 'Forex');
  assert.deepEqual(out.filter((r) => r.list === 'instrument').map((r) => r.parent), ['Forex', 'Forex', 'Gold']);
});

test('updateListValues hides and shows a value', () => {
  const out = updateListValues(sampleLists(), { list: 'strategy', value: 'B', active: false });
  assert.equal(out[6].active, false);
});

test('updateListValues moves to a position and renumbers; clamps', () => {
  assert.deepEqual(strategies(updateListValues(sampleLists(), { list: 'strategy', value: 'C', sort: 1 })), ['A:2', 'B:3', 'C:1']);
  assert.deepEqual(strategies(updateListValues(sampleLists(), { list: 'strategy', value: 'A', sort: 99 })), ['A:3', 'B:1', 'C:2']);
  const messy = sampleLists();
  messy[5].sort = 5; messy[7].sort = 5;
  assert.deepEqual(strategies(updateListValues(messy, { list: 'strategy', value: 'B', sort: 2 })), ['A:1', 'B:2', 'C:3']);
});

test('updateListValues leaves lists unchanged for unknown values and bad input', () => {
  const l = sampleLists();
  assert.deepEqual(updateListValues(l, { list: 'strategy', value: 'Nope', active: false }), l);
  assert.deepEqual(updateListValues(l, { list: 'bogus', value: 'A', active: false }), l);
  assert.deepEqual(updateListValues(undefined, { list: 'strategy', value: 'A', active: false }), []);
});

test('applyQueue applies list.update and config.set', () => {
  const s = createStore(fakeStorage());
  s.enqueue({ action: 'list.update', payload: { list: 'strategy', value: 'A', active: false } });
  s.enqueue({ action: 'config.set', payload: { key: 'size_groups_manual', value: '10, 20 , 30' } });
  s.enqueue({ action: 'config.set', payload: { key: 'size_groups_mode', value: 'manual' } });
  const out = s.applyQueue({ ...serverData(), lists: sampleLists(), config: { size_groups_mode: 'auto' } });
  assert.equal(out.lists[5].active, false);
  assert.deepEqual(out.config, { size_groups_mode: 'manual', size_groups_manual: '10,20,30' });
});

test('mergeConfirmed replaces lists and config from results', () => {
  const lists = [{ list: 'market', value: 'FX' }];
  assert.deepEqual(mergeConfirmed(serverData(), 'list.update', {}, { lists }).lists, lists);
  assert.deepEqual(mergeConfirmed(serverData(), 'config.set', {}, { config: { a: '1' } }).config, { a: '1' });
});
