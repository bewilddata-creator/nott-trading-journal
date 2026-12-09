import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../web/js/store.js';
import { createSync } from '../../web/js/sync.js';
import { ApiError } from '../../web/js/api.js';

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

const baseData = (extra = {}) => ({ version: 3, lists: {}, config: {}, trades: [], sizes: [], fees: [], ...extra });
const trade = (id) => ({ id, pair: 'EURUSD', sizes: [{ seq: 1, date: '2026-12-01', size: 1000 }] });

function setup(handlers = {}) {
  const store = createStore(fakeStorage());
  store.saveCache(baseData());
  const calls = [];
  const api = {
    async call(action, payload) {
      calls.push({ action, payload });
      const h = handlers[action];
      if (!h) return action === 'bootstrap' ? { unchanged: true, version: 3 } : {};
      return h(payload, calls.filter((c) => c.action === action).length);
    },
  };
  const data = [];
  const statuses = [];
  const rejected = [];
  const sync = createSync({
    api, store,
    onData: (d) => data.push(d),
    onStatus: (s) => statuses.push(s),
    onRejected: (item, code) => rejected.push({ item, code }),
  });
  return { store, calls, sync, data, statuses, rejected };
}

const saves = (calls) => calls.filter((c) => c.action === 'trade.save');

test('save shows data before the network answers', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { sync, data } = setup({ 'trade.save': () => gate });
  const p = sync.save('trade.save', trade('t1'));
  assert.equal(data.length, 1);
  assert.equal(data[0].trades[0].id, 't1');
  release({});
  await p;
});

test('success dequeues and refreshes', async () => {
  const { sync, store, calls } = setup();
  await sync.save('trade.save', trade('t1'));
  assert.equal(store.queue().length, 0);
  const boot = calls.find((c) => c.action === 'bootstrap');
  assert.deepEqual(boot.payload, { since: 3 });
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('network failure keeps the item and a later flush sends it once', async () => {
  const { sync, calls } = setup({
    'trade.save': (_p, n) => { if (n === 1) throw new ApiError('network'); return {}; },
  });
  await sync.save('trade.save', trade('t1'));
  assert.deepEqual(sync.status(), { state: 'pending', pending: 1 });
  await sync.flush();
  await sync.flush();
  assert.equal(saves(calls).length, 2);
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('unauthorized and unexpected errors keep the item', async () => {
  for (const err of [new ApiError('unauthorized'), new Error('boom')]) {
    const { sync } = setup({ 'trade.save': () => { throw err; } });
    await sync.save('trade.save', trade('t1'));
    assert.deepEqual(sync.status(), { state: 'pending', pending: 1 });
  }
});

test('conflict is dropped and reported, and the rest still flushes', async () => {
  const { sync, store, rejected, calls } = setup({
    'trade.save': (p) => { if (p.id === 'a') throw new ApiError('conflict'); return {}; },
  });
  store.enqueue({ action: 'trade.save', payload: trade('a') });
  store.enqueue({ action: 'trade.save', payload: trade('b') });
  await sync.flush();
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].code, 'conflict');
  assert.equal(rejected[0].item.payload.id, 'a');
  assert.equal(store.queue().length, 0);
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['a', 'b']);
});

test('items are sent in order', async () => {
  const { sync, store, calls } = setup();
  store.enqueue({ action: 'trade.save', payload: trade('A') });
  store.enqueue({ action: 'trade.save', payload: trade('B') });
  await sync.flush();
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['A', 'B']);
});

test('concurrent flush calls send the item once', async () => {
  const { sync, store, calls } = setup();
  store.enqueue({ action: 'trade.save', payload: trade('t1') });
  await Promise.all([sync.flush(), sync.flush()]);
  assert.equal(saves(calls).length, 1);
});

test('concurrent refresh calls share one request', async () => {
  const { sync, calls } = setup();
  await Promise.all([sync.refresh(), sync.refresh()]);
  assert.equal(calls.filter((c) => c.action === 'bootstrap').length, 1);
});

test('refresh with unchanged does not call onData', async () => {
  const { sync, data } = setup();
  await sync.refresh();
  assert.equal(data.length, 0);
});

test('refresh sends {} without a cache and swallows network errors', async () => {
  const { sync, store, calls, data } = setup({ bootstrap: () => { throw new ApiError('network'); } });
  store.clearCache();
  await sync.refresh();
  assert.deepEqual(calls[0].payload, {});
  assert.equal(data.length, 0);
});

test('refresh keeps an unsent trade on screen', async () => {
  const { sync, store, data } = setup({
    'trade.save': () => { throw new ApiError('network'); },
    bootstrap: () => baseData({ version: 4 }),
  });
  await sync.save('trade.save', trade('t1'));
  assert.equal(store.queue().length, 1);
  await sync.refresh();
  const last = data[data.length - 1];
  assert.ok(last.trades.some((t) => t.id === 't1'));
  assert.equal(store.loadCache().version, 4);
});

test('save without a cache still enqueues and flushes, onData only if data exists', async () => {
  const { sync, store, data, calls } = setup();
  store.clearCache();
  await sync.save('trade.save', trade('t1'));
  assert.equal(saves(calls).length, 1);
  assert.equal(data.length, 0);
});

test('onStatus fires on changes without consecutive duplicates', async () => {
  const { sync, statuses } = setup();
  await sync.save('trade.save', trade('t1'));
  assert.deepEqual(statuses.map((s) => s.state), ['pending', 'saving', 'saved']);
});

function gate() {
  let release;
  const promise = new Promise((r) => { release = r; });
  return { promise, release };
}

test('a save landing during the post-flush refresh is still sent', async () => {
  const g = gate();
  const { sync, store, calls } = setup({
    bootstrap: (_p, n) => (n === 1 ? g.promise : { unchanged: true, version: 3 }),
  });
  const first = sync.save('trade.save', trade('A'));
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.filter((c) => c.action === 'bootstrap').length, 1);
  const second = sync.save('trade.save', trade('B'));
  g.release({ unchanged: true, version: 3 });
  await Promise.all([first, second]);
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['A', 'B']);
  assert.equal(store.queue().length, 0);
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('a stale in-flight refresh does not hide a just-saved trade', async () => {
  const stale = gate();
  const { sync, data, store } = setup({
    bootstrap: (_p, n) => (n === 1 ? stale.promise : baseData({ version: 5, trades: [{ id: 'a', pair: 'EURUSD', total_size: 1000, size_count: 1 }] })),
  });
  const r = sync.refresh();
  const s = sync.save('trade.save', trade('a'));
  await new Promise((x) => setImmediate(x));
  stale.release(baseData({ version: 4 }));
  await Promise.all([r, s]);
  assert.ok(data[data.length - 1].trades.some((t) => t.id === 'a'));
  assert.equal(store.loadCache().version, 5);
});

test('a lower version with no write since the refresh started is accepted', async () => {
  const { sync, data, store } = setup({ bootstrap: () => baseData({ version: 2 }) });
  await sync.refresh();
  assert.equal(data.length, 1);
  assert.equal(store.loadCache().version, 2);
});

test('a cache from another backend is ignored: no since, and the result replaces it', async () => {
  const { store, calls, data } = setup({ bootstrap: () => baseData({ version: 1 }) });
  store.saveCache(baseData({ version: 7, source: 'https://a.example/exec' }));
  const sync = createSync({
    api: { async call(action, payload) { calls.push({ action, payload }); return baseData({ version: 1 }); } },
    store,
    source: 'https://b.example/exec',
    onData: (d) => data.push(d),
  });
  await sync.refresh();
  assert.deepEqual(calls[calls.length - 1], { action: 'bootstrap', payload: {} });
  assert.equal(store.loadCache().version, 1);
  assert.equal(store.loadCache().source, 'https://b.example/exec');
  assert.equal(data.length, 1);
});

test('a cache from the same backend is used for since and unchanged', async () => {
  const { store, calls, data } = setup();
  store.saveCache(baseData({ version: 7, source: 'https://a.example/exec' }));
  const sync = createSync({
    api: { async call(action, payload) { calls.push({ action, payload }); return { unchanged: true, version: 7 }; } },
    store,
    source: 'https://a.example/exec',
    onData: (d) => data.push(d),
  });
  await sync.refresh();
  assert.deepEqual(calls[calls.length - 1], { action: 'bootstrap', payload: { since: 7 } });
  assert.equal(data.length, 0);
});

test('a save made right after awaiting the post-flush refresh is sent', async () => {
  const g = gate();
  const { sync, store, calls } = setup({
    bootstrap: (_p, n) => (n === 1 ? g.promise : { unchanged: true, version: 3 }),
  });
  const first = sync.save('trade.save', trade('A'));
  await new Promise((r) => setImmediate(r));
  const shared = sync.refresh();
  g.release({ unchanged: true, version: 3 });
  await shared;
  const second = sync.save('trade.save', trade('B'));
  await Promise.all([first, second]);
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['A', 'B']);
  assert.equal(store.queue().length, 0);
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('a bootstrap result arriving after the session ended is discarded', async () => {
  const g = gate();
  let active = true;
  const store = createStore(fakeStorage());
  const data = [];
  const sync = createSync({
    api: { call: async () => g.promise },
    store,
    onData: (d) => data.push(d),
    isActive: () => active,
  });
  const p = sync.refresh();
  active = false;
  g.release(baseData({ version: 5 }));
  await p;
  assert.equal(store.loadCache(), null);
  assert.equal(data.length, 0);
});

test('flush stops quietly and keeps queued items once the session ended', async () => {
  let active = true;
  const store = createStore(fakeStorage());
  const calls = [];
  const sync = createSync({
    api: { call: async (action) => { calls.push(action); active = false; return {}; } },
    store,
    isActive: () => active,
  });
  store.enqueue({ action: 'trade.save', payload: trade('A') });
  store.enqueue({ action: 'trade.save', payload: trade('B') });
  await sync.flush();
  assert.deepEqual(calls, ['trade.save']);
  assert.equal(store.queue().length, 1);
});

function inactiveSetup(items, startInactive) {
  let active = !startInactive;
  const store = createStore(fakeStorage());
  const sync = createSync({
    api: { call: async () => { active = false; return {}; } },
    store,
    isActive: () => active,
  });
  for (let i = 0; i < items; i++) store.enqueue({ action: 'trade.save', payload: trade(`T${i}`) });
  return { sync };
}

test('status after an inactive early return at the top of the loop reflects the queue', async () => {
  const { sync } = inactiveSetup(2, true);
  await sync.flush();
  assert.deepEqual(sync.status(), { state: 'pending', pending: 2 });
});

test('status after an inactive early return following a send is saved when the queue is empty', async () => {
  const { sync } = inactiveSetup(1, false);
  await sync.flush();
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('status after an inactive early return following a send is pending when items remain', async () => {
  const { sync } = inactiveSetup(2, false);
  await sync.flush();
  assert.deepEqual(sync.status(), { state: 'pending', pending: 1 });
});

test('an inactive refresh leaves the status alone', async () => {
  const store = createStore(fakeStorage());
  const sync = createSync({ api: { call: async () => baseData() }, store, isActive: () => false });
  await sync.refresh();
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});
