// Sync engine: sends queued writes in order, exactly once, and refreshes data.

const REJECTED = new Set(['invalid', 'conflict', 'has_fees']);
const noop = () => {};

export function createSync({ api, store, onData = noop, onStatus = noop, onRejected = noop }) {
  let state = 'saved';
  let flushing = null;
  let refreshing = null;
  let lastEmitted = null;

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

  function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const cached = store.loadCache();
        const result = await api.call('bootstrap', cached ? { since: cached.version } : {});
        if (result && result.unchanged) return;
        if (cached && result && result.version < cached.version) return;
        store.saveCache(result);
        showData(result);
      } catch {
        // Keep showing the cache; an unauthorized error is handled by the api hook.
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function run() {
    for (;;) {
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
      } catch (err) {
        if (REJECTED.has(err?.code)) {
          store.dequeue(item.id);
          onRejected(item, err.code);
          showData(store.loadCache());
          continue;
        }
        // network, server, unauthorized and anything unexpected: keep the item.
        setState('pending');
        return;
      }
    }
  }

  function flush() {
    if (flushing) return flushing;
    flushing = run().finally(() => { flushing = null; });
    return flushing;
  }

  async function save(action, payload) {
    store.enqueue({ action, payload });
    showData(store.loadCache());
    setState(state === 'saving' ? 'saving' : 'pending');
    return flush();
  }

  return { save, flush, refresh, status };
}
