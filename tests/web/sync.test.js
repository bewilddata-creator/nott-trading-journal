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

function setup(handlers = {}, opts = {}) {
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
    setTimer: () => 0,
    clearTimer: () => {},
    ...opts,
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
  let release, fail;
  const promise = new Promise((r, j) => { release = r; fail = j; });
  return { promise, release, fail };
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
  const savedAt = data.length;
  assert.ok(data[savedAt - 1].trades.some((t) => t.id === 'a'));
  await new Promise((x) => setImmediate(x));
  stale.release(baseData({ version: 4 }));
  await Promise.all([r, s]);
  // No flicker: every view shown after the save includes trade a.
  for (const d of data.slice(savedAt)) assert.ok(d.trades.some((t) => t.id === 'a'));
  assert.ok(data[data.length - 1].trades.some((t) => t.id === 'a'));
  assert.equal(store.loadCache().version, 5);
});

test('a refresh begun before a confirmed write is dropped even with a higher version', async () => {
  const stale = gate();
  const { sync, data, store } = setup({
    bootstrap: (_p, n) => (n === 1 ? stale.promise : baseData({ version: 10, trades: [{ id: 'a', pair: 'EURUSD', total_size: 1000, size_count: 1 }] })),
  });
  const r = sync.refresh();
  const s = sync.save('trade.save', trade('a'));
  const savedAt = data.length;
  await new Promise((x) => setImmediate(x));
  stale.release(baseData({ version: 9 }));
  await r;
  // The stale result was not cached or shown.
  assert.equal(store.loadCache().version === 9, false);
  for (const d of data.slice(savedAt)) assert.ok(d.trades.some((t) => t.id === 'a'));
  await s;
  assert.ok(data[data.length - 1].trades.some((t) => t.id === 'a'));
  assert.equal(store.loadCache().version, 10);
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

test('Review Focus 1: a chained edit of a new trade is rebased onto the first save result', async () => {
  const { sync, store, calls } = setup({
    'trade.save': (p, n) => (n === 1 ? { id: p.id, updated_at: 'T1', sizes: [] } : { id: p.id, updated_at: 'T2', sizes: [] }),
  });
  store.enqueue({ action: 'trade.save', payload: { ...trade('n1'), base_updated_at: '' } });
  store.enqueue({ action: 'trade.save', payload: { ...trade('n1'), pair: 'GBPUSD', base_updated_at: '' } });
  await sync.flush();
  const sent = saves(calls);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].payload.base_updated_at, '');
  assert.equal(sent[1].payload.base_updated_at, 'T1');
  assert.equal(sent[1].payload.pair, 'GBPUSD');
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('a list.add result (no id) does not rebase anything', async () => {
  const { sync, store, calls } = setup({ 'list.add': () => ({ lists: [] }) });
  store.enqueue({ action: 'list.add', payload: { list: 'market', value: 'FX' } });
  store.enqueue({ action: 'trade.save', payload: { ...trade('n1'), base_updated_at: 'B0' } });
  await sync.flush();
  assert.equal(saves(calls)[0].payload.base_updated_at, 'B0');
});

test('save stamps the queue item with the source', async () => {
  const g = gate();
  const { sync, store } = setup({ 'trade.save': () => g.promise }, { source: 'https://a.example/exec' });
  const p = sync.save('trade.save', trade('t1'));
  assert.equal(store.queue()[0].source, 'https://a.example/exec');
  g.release({});
  await p;
});

test('a foreign-source item is not sent, stays pending, and same-source items behind it still go', async () => {
  const { sync, store, calls } = setup({}, { source: 'https://a.example/exec' });
  store.enqueue({ action: 'trade.save', payload: trade('foreign'), source: 'https://b.example/exec' });
  store.enqueue({ action: 'trade.save', payload: trade('legacy') });
  store.enqueue({ action: 'trade.save', payload: trade('mine'), source: 'https://a.example/exec' });
  await sync.flush();
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['legacy', 'mine']);
  assert.deepEqual(store.queue().map((i) => i.payload.id), ['foreign']);
  assert.deepEqual(sync.status(), { state: 'pending', pending: 1 });
  assert.ok(calls.some((c) => c.action === 'bootstrap'));
});

test('a save while only foreign items are queued finishes and reports pending', async () => {
  const { sync, store, calls } = setup({}, { source: 'https://a.example/exec' });
  store.enqueue({ action: 'trade.save', payload: trade('foreign'), source: 'https://b.example/exec' });
  await sync.save('trade.save', trade('mine'));
  assert.deepEqual(saves(calls).map((c) => c.payload.id), ['mine']);
  assert.deepEqual(sync.status(), { state: 'pending', pending: 1 });
});

test('onRefreshError is called for network and server errors only', async () => {
  for (const [err, expected] of [
    [new ApiError('network'), ['network']],
    [new ApiError('server'), ['server']],
    [new ApiError('unauthorized'), []],
    [new Error('boom'), []],
  ]) {
    const errors = [];
    const { sync, data } = setup({ bootstrap: () => { throw err; } }, { onRefreshError: (code) => errors.push(code) });
    await sync.refresh();
    assert.deepEqual(errors, expected);
    assert.equal(data.length, 0);
  }
});

test('a throwing onRejected does not leave the status at saving', async () => {
  const { sync, store } = setup(
    { 'trade.save': (p) => { if (p.id === 'a') throw new ApiError('conflict'); return {}; } },
    { onRejected: () => { throw new Error('ui bug'); } },
  );
  store.enqueue({ action: 'trade.save', payload: trade('a') });
  store.enqueue({ action: 'trade.save', payload: trade('b') });
  await sync.flush();
  assert.equal(store.queue().length, 0);
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('throwing onData, onStatus and onRefreshError never break save, flush or refresh', async () => {
  const boom = () => { throw new Error('ui bug'); };
  const { sync, store, calls } = setup(
    { bootstrap: (_p, n) => { if (n === 1) throw new ApiError('network'); return baseData({ version: 4 }); } },
    { onData: boom, onStatus: boom, onRefreshError: boom },
  );
  await sync.refresh();
  await sync.save('trade.save', trade('t1'));
  assert.equal(saves(calls).length, 1);
  assert.equal(store.queue().length, 0);
  assert.equal(store.loadCache().version, 4);
  assert.deepEqual(sync.status(), { state: 'saved', pending: 0 });
});

test('invalid rejections pass the field to onRejected', async () => {
  const got = [];
  const { sync } = setup(
    { 'trade.save': () => { throw new ApiError('invalid', 'entry_price'); } },
    { onRejected: (item, code, field) => got.push({ id: item.payload.id, code, field }) },
  );
  await sync.save('trade.save', trade('a'));
  assert.deepEqual(got, [{ id: 'a', code: 'invalid', field: 'entry_price' }]);
});

test('Important 2: a confirmed save reaches the cache, so a quick re-edit carries the new base', async () => {
  const tail = gate();
  const { sync, store, calls, data } = setup({
    'trade.save': (p, n) => ({ id: p.id, pair: p.pair, updated_at: n === 1 ? 'U1' : 'U2', sizes: [{ trade_id: p.id, seq: 1, date: '2026-12-01', size: 1000 }] }),
    // The first tail refresh stays in flight while the user edits again, then fails.
    bootstrap: (_p, n) => (n === 1 ? tail.promise : { unchanged: true }),
  });
  store.saveCache(baseData({ trades: [{ id: 'x', pair: 'EURUSD', updated_at: 'U0' }], sizes: [] }));
  sync.save('trade.save', { ...trade('x'), base_updated_at: 'U0' });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.equal(saves(calls).length, 1);
  const shown = data[data.length - 1].trades.find((t) => t.id === 'x');
  assert.equal(shown.updated_at, 'U1');
  assert.equal(store.loadCache().version, 3, 'cache keeps its version so the next refresh is full');
  assert.equal(store.loadCache().trades[0].updated_at, 'U1');
  assert.deepEqual(store.loadCache().sizes, [{ trade_id: 'x', seq: 1, date: '2026-12-01', size: 1000 }]);
  // The form takes its base from what onData delivered.
  const second = sync.save('trade.save', { ...trade('x'), pair: 'GBPUSD', base_updated_at: shown.updated_at });
  assert.equal(store.queue()[0].payload.base_updated_at, 'U1');
  tail.fail(new ApiError('network'));
  await second;
  const sent = saves(calls);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.base_updated_at, 'U1');
});

test('a confirmed delete and list.add reach the cache', async () => {
  const lists = [{ list: 'market', value: 'FX', parent: '', active: true, sort: 1 }];
  const { sync, store } = setup({ 'trade.delete': (p) => ({ id: p.id }), 'list.add': () => ({ lists }) });
  store.saveCache(baseData({ trades: [{ id: 'x', updated_at: 'U0' }], sizes: [{ trade_id: 'x', seq: 1, date: 'd', size: 1 }] }));
  await sync.save('trade.delete', { id: 'x', base_updated_at: 'U0' });
  await sync.save('list.add', { list: 'market', value: 'FX' });
  const c = store.loadCache();
  assert.deepEqual(c.trades, []);
  assert.deepEqual(c.sizes, []);
  assert.deepEqual(c.lists, lists);
});

test('without a cache a confirmed write creates none', async () => {
  const { sync, store } = setup({ 'trade.save': (p) => ({ id: p.id, updated_at: 'U1', sizes: [] }) });
  store.clearCache();
  await sync.save('trade.save', trade('x'));
  assert.equal(store.loadCache(), null);
});

test('a refresh begun before a write is still dropped when storage throws after the write', async () => {
  const stale = gate();
  const storage = fakeStorage();
  const store = createStore(storage);
  store.saveCache(baseData());
  let failRebase = false;
  const realRebase = store.rebaseQueue;
  store.rebaseQueue = (...a) => { if (failRebase) throw new Error('quota'); return realRebase(...a); };
  const api = {
    async call(action, p) {
      if (action === 'bootstrap') return stale.promise;
      failRebase = true;
      return { id: p.id, updated_at: 'U1', sizes: [] };
    },
  };
  const sync = createSync({ api, store });
  const r = sync.refresh();
  await sync.save('trade.save', trade('x'));
  stale.release(baseData({ version: 9 }));
  await r;
  assert.notEqual(store.loadCache().version, 9);
});

// ---- automatic retry with backoff ----

function fakeTimers() {
  const timers = [];
  return {
    timers,
    setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false, fired: false }); return timers.length - 1; },
    clearTimer: (id) => { if (timers[id]) timers[id].cleared = true; },
    pending: () => timers.filter((t) => !t.cleared && !t.fired),
    async fire() {
      const t = this.pending()[0];
      t.fired = true;
      await t.fn();
      await new Promise((r) => setImmediate(r));
    },
  };
}

const fail = (code) => () => { throw new ApiError(code, code); };

test('network failure schedules a retry that sends the item once', async () => {
  const ft = fakeTimers();
  const { sync, store, calls } = setup(
    { 'trade.save': (p, n) => { if (n === 1) throw new ApiError('network', 'x'); return {}; } },
    { setTimer: ft.setTimer, clearTimer: ft.clearTimer },
  );
  await sync.save('trade.save', trade('t1'));
  assert.deepEqual(ft.pending().map((t) => t.ms), [2000]);
  await ft.fire();
  assert.equal(saves(calls).length, 2);
  assert.equal(store.queue().length, 0);
});

test('retry delays grow and cap at 60 s', async () => {
  const ft = fakeTimers();
  const { sync } = setup({ 'trade.save': fail('server') }, { setTimer: ft.setTimer, clearTimer: ft.clearTimer });
  await sync.save('trade.save', trade('t1'));
  for (let i = 0; i < 5; i++) await ft.fire();
  assert.deepEqual(ft.timers.map((t) => t.ms), [2000, 5000, 10000, 30000, 60000, 60000]);
});

test('unauthorized schedules no retry', async () => {
  const ft = fakeTimers();
  const { sync } = setup({ 'trade.save': fail('unauthorized') }, { setTimer: ft.setTimer, clearTimer: ft.clearTimer });
  await sync.save('trade.save', trade('t1'));
  assert.equal(ft.pending().length, 0);
});

test('manual flush cancels the pending timer', async () => {
  const ft = fakeTimers();
  const { sync, calls, store } = setup(
    { 'trade.save': (p, n) => { if (n === 1) throw new ApiError('network', 'x'); return {}; } },
    { setTimer: ft.setTimer, clearTimer: ft.clearTimer },
  );
  await sync.save('trade.save', trade('t1'));
  assert.equal(ft.pending().length, 1);
  await sync.flush();
  assert.equal(ft.pending().length, 0);
  assert.equal(ft.timers[0].cleared, true);
  assert.equal(saves(calls).length, 2);
  assert.equal(store.queue().length, 0);
});

test('no retry is scheduled once the session is inactive', async () => {
  const ft = fakeTimers();
  let active = true;
  const { sync } = setup(
    { 'trade.save': () => { active = false; throw new ApiError('network', 'x'); } },
    { setTimer: ft.setTimer, clearTimer: ft.clearTimer, isActive: () => active },
  );
  await sync.save('trade.save', trade('t1'));
  assert.equal(ft.pending().length, 0);
});

test('a pending retry does nothing once the session goes inactive', async () => {
  const ft = fakeTimers();
  let active = true;
  const { sync, calls, store } = setup(
    { 'trade.save': fail('network') },
    { setTimer: ft.setTimer, clearTimer: ft.clearTimer, isActive: () => active },
  );
  await sync.save('trade.save', trade('t1'));
  assert.equal(ft.pending().length, 1);
  assert.equal(saves(calls).length, 1);
  active = false;
  await ft.fire();
  assert.equal(saves(calls).length, 1);
  assert.equal(store.queue().length, 1);
});

test('a success resets the backoff', async () => {
  const ft = fakeTimers();
  const { sync } = setup(
    { 'trade.save': (p, n) => { if (n === 1 || n === 3) throw new ApiError('network', 'x'); return {}; } },
    { setTimer: ft.setTimer, clearTimer: ft.clearTimer },
  );
  await sync.save('trade.save', trade('t1'));
  await ft.fire();
  await sync.save('trade.save', trade('t2'));
  assert.deepEqual(ft.pending().map((t) => t.ms), [2000]);
});
