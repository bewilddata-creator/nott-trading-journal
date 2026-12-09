// Sync engine: sends queued writes in order, exactly once, and refreshes data.

const REJECTED = new Set(['invalid', 'conflict', 'has_fees']);
const noop = () => {};

export function createSync({ api, store, source, onData = noop, onStatus = noop, onRejected = noop, isActive = () => true }) {
  let state = 'saved';
  let flushing = null;
  let running = false;
  let refreshing = null;
  let lastEmitted = null;
  let confirmedWrites = 0;

  // The cache belongs to one backend; a cache stamped by another is no cache.
  function readCache() {
    const cached = store.loadCache();
    if (!cached) return null;
    if (source !== undefined && cached.source !== source) return null;
    return cached;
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
        // Only a write confirmed since this refresh began can make the result stale;
        // otherwise a lower version means the counter was reset, so accept it.
        if (cached && result && result.version < cached.version && confirmedWrites !== writesAtStart) return;
        store.saveCache({ ...result, source });
        showData(result);
      } catch {
        // Keep showing the cache; an unauthorized error is handled by the api hook.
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
        const [item] = store.queue();
        if (!item) {
          setState('saved');
          // A refresh already in flight may have started before the last write
          // reached the server, so wait for it and then ask again.
          if (refreshing) await refreshing;
          await refresh();
          // A save may have landed during the refresh; send it before finishing.
          if (store.queue().length) continue;
          return;
        }
        setState('saving');
        try {
          await api.call(item.action, item.payload);
          store.dequeue(item.id);
          confirmedWrites++;
          if (!isActive()) return settleInactive();
        } catch (err) {
          if (REJECTED.has(err?.code)) {
            store.dequeue(item.id);
            onRejected(item, err.code);
            showData(readCache());
            continue;
          }
          // network, server, unauthorized and anything unexpected: keep the item.
          setState('pending');
          return;
        }
      }
    } finally {
      running = false;
    }
  }

  function flush() {
    if (running) return flushing;
    running = true;
    flushing = run();
    return flushing;
  }

  async function save(action, payload) {
    store.enqueue({ action, payload });
    showData(readCache());
    setState(state === 'saving' ? 'saving' : 'pending');
    return flush();
  }

  return { save, flush, refresh, status, cached: readCache };
}
