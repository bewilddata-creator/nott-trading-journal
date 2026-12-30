// Settings page model (pure): the Lists groups, reorder targets and rename checks.

const TEXT_MAX = 60; // backend TRADE_RULES.textMax
const str = (v) => String(v ?? '').trim();
const norm = (v) => str(v).toLowerCase();
// Same rule as the store and backend: a non-number sort goes last.
const sortKey = (r) => (typeof r.sort === 'number' && Number.isFinite(r.sort) ? r.sort : Infinity);

const inList = (r, list) => !!r && typeof r === 'object' && r.list === list;
const shown = (r) => str(r.value) !== '';

// Every row of `list` in the backend's order: sort ascending (a non-number sort last), then
// row order. Blank-value rows are included, because the backend counts them in positions.
function ordered(lists, list) {
  return (Array.isArray(lists) ? lists : [])
    .filter((r) => inList(r, list))
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const sa = sortKey(a.r);
      const sb = sortKey(b.r);
      return sa === sb ? a.i - b.i : sa < sb ? -1 : 1;
    })
    .map((o) => o.r);
}

const display = (lists, list) => ordered(lists, list)
  .filter(shown)
  .map((r) => ({ list: r.list, value: str(r.value), parent: str(r.parent), active: r.active, sort: r.sort }));

// { markets, namesByMarket: [{ market, rows }], strategies }, hidden rows included.
export function listGroups(lists) {
  const of = (list) => display(lists, list);
  const markets = of('market');
  const names = of('instrument');
  const namesByMarket = markets.map((m) => ({
    market: m.value,
    rows: names.filter((n) => norm(n.parent) === norm(m.value)),
  }));
  const known = new Set(markets.map((m) => norm(m.value)));
  // Names whose parent is not a listed market go last, grouped under their parent.
  const orphans = new Map();
  for (const n of names) {
    const key = norm(n.parent);
    if (known.has(key)) continue;
    if (!orphans.has(key)) orphans.set(key, { market: n.parent, rows: [] });
    orphans.get(key).rows.push(n);
  }
  return { markets, namesByMarket: [...namesByMarket, ...orphans.values()], strategies: of('strategy') };
}

// The 1-based list.update `sort` that moves `value` past its neighbour (same list, and for
// names the same market) in direction dir (-1 up, +1 down); null when there is none.
// Positions count the whole list in the backend's order: sort, then row order.
export function moveTarget(lists, list, value, dir) {
  if (dir !== -1 && dir !== 1 || str(value) === '') return null;
  const rows = ordered(lists, list);
  // Like the backend, the first matching row in sheet order is the one that moves.
  const target = (Array.isArray(lists) ? lists : []).find((r) => inList(r, list) && norm(r.value) === norm(value));
  const at = rows.indexOf(target);
  if (at < 0) return null;
  // The neighbour is the next row on screen: a shown value in the same group.
  const sameGroup = (r) => shown(r) && (list !== 'instrument' || norm(r.parent) === norm(target.parent));
  for (let j = at + dir; j >= 0 && j < rows.length; j += dir) {
    // Taking the value out and putting it at the neighbour's index lands it just past the
    // neighbour in either direction.
    if (sameGroup(rows[j])) return j + 1;
  }
  return null;
}

// '' when newValue is fine (or unchanged), else the message to show.
export function validateRename(lists, list, value, newValue) {
  const next = str(newValue);
  if (next === '') return 'Required';
  if (next.length > TEXT_MAX) return `Max ${TEXT_MAX} characters`;
  if (next === str(value)) return '';
  const clash = (Array.isArray(lists) ? lists : []).some(
    (r) => inList(r, list) && shown(r) && norm(r.value) !== norm(value) && norm(r.value) === next.toLowerCase());
  return clash ? 'That name is already in the list' : '';
}

// Unsaved Settings changes, as queue items in order: the `list:value` keys of the rows they
// touch, under each row's latest name (a later rename carries the mark to the new name).
export function changedKeys(items) {
  const keys = new Set();
  for (const { action, payload: p } of items || []) {
    if (!p) continue;
    const old = changedKey(p.list, p.value);
    if (action === 'list.add') keys.add(old);
    else if (action === 'list.update') {
      if (p.new_value !== undefined) {
        keys.delete(old);
        keys.add(changedKey(p.list, p.new_value));
      } else keys.add(old);
    }
  }
  return keys;
}

// Case-blind, like the lists: adding "BTC" shows a hidden "btc" again, and marks it.
export const changedKey = (list, value) => `${list}:${norm(value)}`;

export const pendingLabel = (n) => `${n} unsaved ${n === 1 ? 'change' : 'changes'}`;

// Which Move buttons of `value` work, in its group as shown (`list`: the group's values in order).
export function moveTargets(list, value) {
  const at = list.indexOf(value);
  return { earlier: at > 0, later: at >= 0 && at < list.length - 1 };
}
