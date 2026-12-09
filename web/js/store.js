// Browser-side store: cached bootstrap data, unsent write queue, form drafts.

const CACHE_KEY = 'tj.cache';
const QUEUE_KEY = 'tj.queue';
const DRAFT_PREFIX = 'tj.draft.';

function readJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    const value = JSON.parse(raw);
    return value === null || value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

function upsert(rows, row) {
  const i = rows.findIndex((r) => r.id === row.id);
  if (i === -1) return [...rows, row];
  const next = rows.slice();
  next[i] = row;
  return next;
}

function applyItem(data, { action, payload }) {
  switch (action) {
    case 'trade.save': {
      const { sizes: payloadSizes, ...trade } = payload;
      const list = Array.isArray(payloadSizes) ? payloadSizes : [];
      trade.total_size = list.reduce((sum, s) => sum + Number(s.size), 0);
      trade.size_count = list.length;
      return {
        ...data,
        trades: upsert(data.trades, trade),
        sizes: [
          ...data.sizes.filter((s) => s.trade_id !== payload.id),
          ...list.map((s) => ({ trade_id: payload.id, seq: s.seq, date: s.date, size: s.size })),
        ],
      };
    }
    case 'trade.delete':
      return {
        ...data,
        trades: data.trades.filter((t) => t.id !== payload.id),
        sizes: data.sizes.filter((s) => s.trade_id !== payload.id),
      };
    case 'fee.save':
      return { ...data, fees: upsert(data.fees, { ...payload }) };
    case 'fee.delete':
      return { ...data, fees: data.fees.filter((f) => f.id !== payload.id) };
    default:
      return data;
  }
}

export function createStore(storage = globalThis.localStorage) {
  const readQueue = () => {
    const q = readJson(storage, QUEUE_KEY, []);
    if (!Array.isArray(q)) return [];
    return q.filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.action === 'string' &&
        item.payload &&
        typeof item.payload === 'object',
    );
  };

  return {
    loadCache() {
      return readJson(storage, CACHE_KEY, null);
    },
    saveCache(data) {
      try {
        storage.setItem(CACHE_KEY, JSON.stringify(data));
      } catch {
        // The cache is a convenience copy; a full quota must not break the app.
      }
    },
    clearCache() {
      storage.removeItem(CACHE_KEY);
    },
    queue: readQueue,
    enqueue({ action, payload }) {
      const item = { id: crypto.randomUUID(), action, payload, queuedAt: Date.now() };
      // Let a storage failure throw: silently losing a write is worse.
      storage.setItem(QUEUE_KEY, JSON.stringify([...readQueue(), item]));
      return item;
    },
    dequeue(itemId) {
      storage.setItem(QUEUE_KEY, JSON.stringify(readQueue().filter((i) => i.id !== itemId)));
    },
    applyQueue(data) {
      if (!data) return null;
      let out = {
        ...data,
        trades: [...(data.trades || [])],
        sizes: [...(data.sizes || [])],
        fees: [...(data.fees || [])],
      };
      for (const item of readQueue()) out = applyItem(out, item);
      return out;
    },
    loadDraft(form) {
      return readJson(storage, DRAFT_PREFIX + form, null);
    },
    saveDraft(form, values) {
      storage.setItem(DRAFT_PREFIX + form, JSON.stringify(values));
    },
    clearDraft(form) {
      storage.removeItem(DRAFT_PREFIX + form);
    },
  };
}
