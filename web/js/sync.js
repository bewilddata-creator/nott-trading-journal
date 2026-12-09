// Sync engine: sends queued writes in order, exactly once, and refreshes data.

import { mergeConfirmed } from './store.js';

const REJECTED = new Set(['invalid', 'conflict', 'has_fees']);
const REFRESH_ERRORS = new Set(['network', 'server']);
const RETRY_CODES = new Set(['network', 'server']);
const RETRY_DELAYS = [2000, 5000, 10000, 30000, 60000];
const noop = () => {};

// Under Node a pending retry must not keep the process alive; browsers return a number.
function defaultSetTimer(fn, ms) {
  const id = setTimeout(fn, ms);
  if (typeof id === 'object' && id.unref) id.unref();
  return id;
}

// A throwing UI callback must never stall the queue, strand the state at
// 'saving' or reject a flush, so its error is swallowed here.
function safe(fn) {
  return (...args) => {
    try {
      fn(...args);
    } catch {
      // ignored on purpose
    }
  };
}

export function createSync({
  api, store, source,
  onData = noop, onStatus = noop, onRejected = noop, onRefreshError = noop,
  isActive = () => true,
  setTimer = defaultSetTimer, clearTimer = clearTimeout,
}) {
  onData = safe(onData);
  onStatus = safe(onStatus);
  onRejected = safe(onRejected);
  onRefreshError = safe(onRefreshError);
  let state = 'saved';
  let flushing = null;
  let running = false;
  let refreshing = null;
  let lastEmitted = null;
  let confirmedWrites = 0;
  let retryTimer = null;
  let attempt = 0;

  function cancelRetry() {
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
  }

  // At most one timer is pending; its firing is an ordinary flush().
  function scheduleRetry() {
    cancelRetry();
    const delay = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)];
    attempt++;
    retryTimer = setTimer(() => {
      retryTimer = null;
      flush();
    }, delay);
  }

  // The cache belongs to one backend; a cache stamped by another is no cache.
  function readCache() {
    const cached = store.loadCache();
    if (!cached) return null;
    if (source !== undefined && cached.source !== source) return null;
    return cached;
  }

  // Items queued for another backend stay parked; Plan 1 items carry no source.
  function sendable(item) {
    return item.source === undefined || item.source === source;
  }

  function nextItem() {
    return store.queue().find(sendable);
  }

  function status() {
    return { state, pending: store.queue().length };
  }

  function setState(next) {
    state = next;
    const s = status();
    if (lastEmitted && lastEmitted.state === s.state && lastEmitted.pending === s.pending) return;
    lastEmitted = s;
    onStatus(s);
  }

  function showData(data) {
    const view = store.applyQueue(data);
    if (view) onData(view);
  }

  // Leave the state consistent with the queue when we stop because the session ended.
  function settleInactive() {
    setState(store.queue().length ? 'pending' : 'saved');
  }

  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const cached = readCache();
        const writesAtStart = confirmedWrites;
        const result = await api.call('bootstrap', cached ? { since: cached.version } : {});
        // The session may have ended while the request was in flight.
        if (!isActive()) return;
        if (result && result.unchanged) return;
        // A write confirmed since this refresh began may be missing from the
        // result whatever its version, so drop it; the flush tail refreshes again.
        if (confirmedWrites !== writesAtStart) return;
        store.saveCache({ ...result, source });
        showData(result);
      } catch (err) {
        // Keep showing the cache; an unauthorized error is handled by the api hook.
        if (REFRESH_ERRORS.has(err?.code)) onRefreshError(err.code);
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  // running is cleared by the finally in the same tick the loop decides to
  // stop, so a flush() after that point always starts a new run.
  async function run() {
    try {
      for (;;) {
        if (!isActive()) return settleInactive();
        const item = nextItem();
        if (!item) {
          // Only items for another backend may remain: they are not ours to send.
          setState(store.queue().length ? 'pending' : 'saved');
          // A refresh already in flight may have started before the last write
          // reached the server, so wait for it and then ask again.
          if (refreshing) await refreshing;
          await refresh();
          // A save may have landed during the refresh; send it before finishing.
          // Foreign items may remain; they do not keep the loop going.
          if (nextItem()) continue;
          return;
        }
        setState('saving');
        try {
          const result = await api.call(item.action, item.payload);
          store.dequeue(item.id);
          attempt = 0;
          // Counted first: even if storage throws below, an older refresh must be dropped.
          confirmedWrites++;
          // Later writes to the same row must build on the version just written.
          if (result?.id && result?.updated_at) store.rebaseQueue(result.id, result.updated_at);
          if (!isActive()) return settleInactive();
          // The cache and the screen take the confirmed row now, not at the next refresh,
          // so an edit made before that refresh lands starts from the new updated_at.
          const cached = readCache();
          if (cached) {
            const merged = mergeConfirmed(cached, item.action, item.payload, result);
            if (merged !== cached) {
              store.saveCache(merged);
              showData(merged);
            }
          }
        } catch (err) {
          if (REJECTED.has(err?.code)) {
            store.dequeue(item.id);
            onRejected(item, err.code, err.field);
            showData(readCache());
            continue;
          }
          // network, server, unauthorized and anything unexpected: keep the item.
          setState('pending');
          if (RETRY_CODES.has(err?.code) && isActive()) scheduleRetry();
          return;
        }
      }
    } finally {
      running = false;
    }
  }

  function flush() {
    cancelRetry();
    if (running) return flushing;
    running = true;
    flushing = run();
    return flushing;
  }

  async function save(action, payload) {
    store.enqueue({ action, payload, source });
    showData(readCache());
    setState(state === 'saving' ? 'saving' : 'pending');
    return flush();
  }

  return { save, flush, refresh, status, cached: readCache };
}
