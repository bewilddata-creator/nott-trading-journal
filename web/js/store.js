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

// Server-owned stamps an unsent edit must not wipe from the row on screen.
const KEPT_FIELDS = ['updated_at', 'created_at', 'source'];

function addListValue(data, { list, value, parent }) {
  const rows = Array.isArray(data.lists) ? data.lists : [];
  const trimmed = String(value ?? '').trim();
  const key = trimmed.toLowerCase();
  let max = 0;
  for (const r of rows) {
    if (!r || r.list !== list) continue;
    if (String(r.value ?? '').trim().toLowerCase() === key) {
      // Like the backend: an existing value is kept, and shown again if it was hidden.
      const shown = r.active === true || String(r.active).toUpperCase() === 'TRUE';
      if (shown) return { ...data, lists: rows };
      return { ...data, lists: rows.map((x) => (x === r ? { ...r, active: true } : x)) };
    }
    const sort = Number(r.sort);
    if (Number.isFinite(sort) && sort > max) max = sort;
  }
  return { ...data, lists: [...rows, { list, value: trimmed, parent: parent || '', active: true, sort: max + 1 }] };
}

const LIST_NAMES = ['strategy', 'instrument', 'market'];
const TEXT_MAX = 60; // backend TRADE_RULES.textMax
const norm = (v) => String(v ?? '').trim().toLowerCase();

// Mirrors the backend's list.update (listUpdate_). Never throws; anything the
// backend would reject leaves the lists unchanged.
export function updateListValues(lists, payload) {
  const rows = Array.isArray(lists) ? lists : [];
  const p = payload || {};
  if (!LIST_NAMES.includes(p.list)) return rows;
  if (typeof p.value !== 'string' || p.value.trim() === '') return rows;
  const has = (k) => p[k] !== undefined && p[k] !== null;
  let newValue = null;
  if (has('new_value')) {
    if (typeof p.new_value !== 'string') return rows;
    newValue = p.new_value.trim();
    if (newValue === '' || newValue.length > TEXT_MAX) return rows;
  }
  if (has('active') && typeof p.active !== 'boolean') return rows;
  if (has('sort') && !(Number.isInteger(p.sort) && p.sort >= 1)) return rows;
  if (newValue === null && !has('active') && !has('sort')) return rows;

  const out = rows.map((r) => (r && typeof r === 'object' ? { ...r } : r));
  const inList = out.filter((r) => r && r.list === p.list);
  const key = norm(p.value);
  const target = inList.find((r) => norm(r.value) === key);
  if (!target) return rows;
  if (newValue !== null) {
    const newKey = newValue.toLowerCase();
    if (inList.some((r) => r !== target && norm(r.value) === newKey)) return rows;
    const oldName = String(target.value ?? '').trim();
    if (p.list === 'market' && oldName !== newValue) {
      for (const r of out) {
        if (r && r.list === 'instrument' && norm(r.parent) === oldName.toLowerCase()) r.parent = newValue;
      }
    }
    target.value = newValue;
  }
  if (has('active')) target.active = p.active;
  if (has('sort')) {
    const ordered = inList
      .map((r, i) => ({ r, i }))
      .sort((a, b) => {
        const sa = typeof a.r.sort === 'number' ? a.r.sort : Infinity;
        const sb = typeof b.r.sort === 'number' ? b.r.sort : Infinity;
        return sa === sb ? a.i - b.i : sa < sb ? -1 : 1;
      })
      .map((o) => o.r)
      .filter((r) => r !== target);
    ordered.splice(Math.min(p.sort, ordered.length + 1) - 1, 0, target);
    ordered.forEach((r, i) => { r.sort = i + 1; });
  }
  return out;
}

// Mirrors the backend's configValue_: the normalised value, or null when invalid.
function configValue(key, raw) {
  if (typeof raw === 'number') raw = String(raw);
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (key === 'size_groups_mode') return v === 'auto' || v === 'manual' ? v : null;
  if (key !== 'size_groups_manual') return null;
  const parts = v.split(',');
  if (parts.length > 5) return null;
  let prev = 0;
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i].trim();
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    if (!(Number(t) > prev)) return null;
    prev = Number(t);
    parts[i] = t;
  }
  return parts.join(',');
}

// Queue items applied to data in order, as applyQueue does, without touching the queue
// (Settings previews its unsaved changes with this).
export function applyItems(data, items) {
  let out = data;
  for (const item of items) out = applyItem(out, item);
  return out;
}

function applyItem(data, { action, payload }) {
  switch (action) {
    case 'trade.save': {
      const { sizes: payloadSizes, ...trade } = payload;
      const list = Array.isArray(payloadSizes) ? payloadSizes : [];
      trade.total_size = list.reduce((sum, s) => sum + Number(s.size), 0);
      trade.size_count = list.length;
      const existing = data.trades.find((t) => t.id === trade.id);
      if (existing) for (const k of KEPT_FIELDS) if (k in existing) trade[k] = existing[k];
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
    case 'fee.save': {
      const { base_updated_at, ...fee } = payload;
      const existing = data.fees.find((f) => f.id === fee.id);
      if (existing) for (const k of ['created_at', 'updated_at']) if (k in existing) fee[k] = existing[k];
      return { ...data, fees: upsert(data.fees, fee) };
    }
    case 'fee.delete':
      return { ...data, fees: data.fees.filter((f) => f.id !== payload.id) };
    case 'list.add':
      return addListValue(data, payload);
    case 'list.update':
      return { ...data, lists: updateListValues(data.lists, payload) };
    case 'config.set': {
      const value = configValue(payload.key, payload.value);
      if (value === null) return data;
      return { ...data, config: { ...(data.config || {}), [payload.key]: value } };
    }
    default:
      return data;
  }
}

// Folds a confirmed write's server result into cached data, so the screen and
// later edits see the row as the server now has it (its new updated_at above all)
// without waiting for a refresh. Everything else, version included, is kept, so
// the next refresh still asks for everything since the old version.
export function mergeConfirmed(data, action, payload, result) {
  if (!data || !result || typeof result !== 'object') return data;
  switch (action) {
    case 'trade.save': {
      if (typeof result.id !== 'string' || !result.updated_at) return data;
      const { sizes, ...row } = result;
      return {
        ...data,
        trades: upsert(data.trades || [], row),
        sizes: [
          ...(data.sizes || []).filter((s) => s.trade_id !== row.id),
          ...(Array.isArray(sizes) ? sizes : []),
        ],
      };
    }
    case 'trade.delete': {
      const id = typeof result.id === 'string' ? result.id : payload?.id;
      if (typeof id !== 'string') return data;
      return {
        ...data,
        trades: (data.trades || []).filter((t) => t.id !== id),
        sizes: (data.sizes || []).filter((s) => s.trade_id !== id),
      };
    }
    case 'fee.save':
      if (typeof result.id !== 'string' || !result.updated_at) return data;
      return { ...data, fees: upsert(data.fees || [], result) };
    case 'fee.delete': {
      const id = typeof result.id === 'string' ? result.id : payload?.id;
      if (typeof id !== 'string') return data;
      return { ...data, fees: (data.fees || []).filter((f) => f.id !== id) };
    }
    case 'list.add':
    case 'list.update':
      return Array.isArray(result.lists) ? { ...data, lists: result.lists } : data;
    case 'config.set':
      return result.config && typeof result.config === 'object' ? { ...data, config: result.config } : data;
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
    enqueue({ action, payload, source }) {
      const item = { id: crypto.randomUUID(), action, payload, queuedAt: Date.now() };
      // The backend this write was meant for; Plan 1 items have none and go anywhere.
      if (source !== undefined) item.source = source;
      // Let a storage failure throw: silently losing a write is worse.
      storage.setItem(QUEUE_KEY, JSON.stringify([...readQueue(), item]));
      return item;
    },
    // A confirmed save or delete gave the row a new updated_at; later queued
    // writes to the same row must carry it as their base or they would conflict.
    rebaseQueue(id, updatedAt) {
      const q = readQueue();
      let changed = false;
      for (const item of q) {
        if (item.payload.id !== id) continue;
        if (!/\.(save|delete)$/.test(item.action)) continue;
        item.payload = { ...item.payload, base_updated_at: updatedAt };
        changed = true;
      }
      if (changed) storage.setItem(QUEUE_KEY, JSON.stringify(q));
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
