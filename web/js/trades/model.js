import { formatNumber, formatMin, parseNumber } from '../format.js';
import { daysBetween, formatDateLong } from '../dates.js';

// Same values as TRADE_RULES in backend/00_Config.gs.
export const TRADE_RULES = {
  status: ['open', 'closed'],
  type: ['LONG', 'SHORT'],
  rule_break: ['No', 'Yes', 'Yes and No'],
  grade: ['', 'green', 'yellow', 'red'],
  textMax: 60,
  noteMax: 500,
  feelingMax: 5000,
  sizesMax: 50,
  idMax: 64
};

// A real yyyy-MM-dd calendar date.
// Which colour the Profit/loss box shows while typing: 'pos', 'neg' or '' (empty, zero or not a number).
export function pnlInputSign(text) {
  const n = parseNumber(text);
  if (typeof n !== 'number' || !Number.isFinite(n) || n === 0) return '';
  return n > 0 ? 'pos' : 'neg';
}

export function isDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function emptyForm(today, keep = {}) {
  const day = keep.date_opened || today;
  return {
    id: crypto.randomUUID(), isNew: true, base_updated_at: '', datesPicked: !!keep.datesPicked,
    market: keep.market || 'Crypto', instrument: keep.instrument || '',
    date_opened: day, type: 'LONG', status: 'closed',
    sizes: [{ date: day, size: '' }],
    total_vol: '', entry_price: '', date_sold: day, exit_price: '', profit_loss: '',
    strategy: '', rule_break: 'No', feeling_before: '', feeling_during: '', feeling_after: '',
    grade: '', grade_note: ''
  };
}

const str = (v) => (v == null ? '' : String(v));

// Grade colours as words (Dashboard dots, Review "By grade").
export const GRADE_NAMES = { green: 'Good', yellow: 'Medium', red: 'Bad' };

// The name a trade is shown under (as the Sheet's Name column); its market when it has none.
export function nameKey(t) {
  return str(t.instrument) || str(t.market);
}

export function typeLabel(type) {
  const t = str(type).toUpperCase();
  return t === 'LONG' ? 'Long' : t === 'SHORT' ? 'Short' : str(type);
}

export function fromTrade(trade, sizes = []) {
  const rows = [...(sizes || [])].sort((a, b) => a.seq - b.seq);
  return {
    id: trade.id, isNew: false, base_updated_at: trade.updated_at || '',
    market: str(trade.market), instrument: str(trade.instrument),
    date_opened: str(trade.date_opened), type: str(trade.type), status: trade.status,
    sizes: rows.map((s) => ({ date: str(s.date), size: formatMin(s.size, 0) })),
    total_vol: formatMin(trade.total_vol, 4), entry_price: formatMin(trade.entry_price, 2),
    date_sold: str(trade.date_sold), exit_price: formatMin(trade.exit_price, 2), profit_loss: formatMin(trade.profit_loss, 2),
    strategy: str(trade.strategy), rule_break: str(trade.rule_break),
    feeling_before: str(trade.feeling_before), feeling_during: str(trade.feeling_during), feeling_after: str(trade.feeling_after),
    grade: str(trade.grade), grade_note: str(trade.grade_note)
  };
}

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

// Returns { field: message }; empty means valid. Field order and keys match backend normalizeTrade_.
// Sizes: key `sizes` for any bad size row or count, plus `sizes.<index>` for the exact row.
export function validateTrade(form) {
  const R = TRADE_RULES;
  const e = {};
  const set = (k, m) => { if (!(k in e)) e[k] = m; };
  const text = (k, max, allowEmpty) => {
    const t = str(form[k]).trim();
    if (!allowEmpty && t === '') set(k, 'Required');
    else if (t.length > max) set(k, `Max ${max} characters`);
  };

  if (typeof form.id !== 'string' || form.id === '' || form.id.length > R.idMax) set('id', 'Invalid id');
  if (!R.status.includes(form.status)) set('status', 'Pick open or closed');
  const openedOk = isDateString(form.date_opened);
  if (!openedOk) set('date_opened', 'Enter a valid date');
  if (!R.type.includes(form.type)) set('type', 'Pick Long or Short');
  text('market', R.textMax);
  text('instrument', R.textMax);
  text('strategy', R.textMax);
  if (!R.rule_break.includes(form.rule_break)) set('rule_break', 'Pick No, Yes or Yes and No');

  const entry = parseNumber(form.entry_price);
  if (!finite(entry) || entry <= 0) set('entry_price', 'Enter a price above 0');
  const vol = parseNumber(form.total_vol);
  if (vol !== null && (!finite(vol) || vol < 0)) set('total_vol', 'Enter 0 or more, or leave empty');

  const sizes = form.sizes;
  if (!Array.isArray(sizes) || sizes.length < 1 || sizes.length > R.sizesMax) {
    set('sizes', `Add 1 to ${R.sizesMax} sizes`);
  } else {
    sizes.forEach((s, i) => {
      const n = parseNumber(s && s.size);
      let msg = '';
      if (!finite(n) || n <= 0) msg = 'Enter a size above 0';
      else if (!isDateString(s.date)) msg = 'Enter a valid date';
      else if (openedOk && s.date < form.date_opened) msg = 'Size date is before the position opened';
      if (msg) { set(`sizes.${i}`, msg); set('sizes', msg); }
    });
  }

  if (form.status === 'closed') {
    if (!isDateString(form.date_sold)) set('date_sold', 'Enter a valid date');
    else if (openedOk && form.date_sold < form.date_opened) set('date_sold', 'Close date is before the position opened');
    const exit = parseNumber(form.exit_price);
    if (!finite(exit) || exit <= 0) set('exit_price', 'Enter a price above 0');
    const pl = parseNumber(form.profit_loss);
    if (!finite(pl)) set('profit_loss', 'Enter a number');
  }

  if (!R.grade.includes(form.grade)) set('grade', 'Pick a grade');
  text('grade_note', R.noteMax, true);
  text('feeling_before', R.feelingMax, true);
  text('feeling_during', R.feelingMax, true);
  text('feeling_after', R.feelingMax, true);
  return e;
}

function num(v) {
  const n = parseNumber(v);
  return n === null ? '' : n;
}

export function toPayload(form) {
  const closed = form.status === 'closed';
  return {
    id: form.id, base_updated_at: form.base_updated_at,
    status: form.status, date_opened: form.date_opened, date_sold: closed ? form.date_sold : '',
    market: str(form.market).trim(), instrument: str(form.instrument).trim(), type: form.type,
    total_vol: num(form.total_vol), strategy: str(form.strategy).trim(), rule_break: form.rule_break,
    entry_price: num(form.entry_price),
    exit_price: closed ? num(form.exit_price) : '',
    profit_loss: closed ? num(form.profit_loss) : '',
    feeling_before: form.feeling_before, feeling_during: form.feeling_during, feeling_after: form.feeling_after,
    grade: form.grade, grade_note: form.grade_note,
    sizes: form.sizes.map((s, i) => ({ seq: i + 1, date: s.date, size: num(s.size) }))
  };
}

export function openPositions(data, today) {
  return ((data && data.trades) || [])
    .filter((t) => t.status === 'open')
    .sort((a, b) => (a.date_opened < b.date_opened ? -1 : a.date_opened > b.date_opened ? 1 : 0))
    .map((trade) => ({ trade, daysHeld: daysBetween(trade.date_opened, today) + 1 }));
}

export function closedOn(data, date) {
  const rows = ((data && data.trades) || []).filter((t) => t.status === 'closed' && t.date_sold === date);
  const key = (t) => t.created_at || '￿'; // queued rows (no created_at) sort first when descending
  return rows.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}

// Size row labels: 'First entry', 'Add 1', 'Add 2', …
export function sizeLabel(i) {
  return i === 0 ? 'First entry' : `Add ${i}`;
}

// Rows that are not valid numbers yet are left out of the total.
export function sizeTotal(sizes) {
  let total = 0;
  for (const s of Array.isArray(sizes) ? sizes : []) {
    const n = parseNumber(s && s.size);
    if (finite(n)) total += n;
  }
  return Math.round(total * 100) / 100;
}

// Live summary under the size rows.
export function sizeSummary(sizes) {
  const rows = Array.isArray(sizes) ? sizes : [];
  const total = sizeTotal(rows);
  const adds = Math.max(0, rows.length - 1);
  const shown = formatNumber(total, Number.isInteger(total) ? 0 : 2);
  return `Total ${shown} · ${adds} ${adds === 1 ? 'add' : 'adds'}`;
}

const same = (a, b) => str(a).trim().toLowerCase() === str(b).trim().toLowerCase();
// Lists.active arrives as a boolean; tolerate a text TRUE from a hand-edited sheet.
export function isActiveRow(r) {
  return !!r && (r.active === true || String(r.active).toUpperCase() === 'TRUE');
}

// Values for a list-backed select: active rows of `list` sorted by sort (instruments filtered
// to `parent`), plus `keep` (the form's current value) when it is not among them, so editing
// a trade never silently changes an inactive or unknown value.
// Fee rows linked to this trade (shared fees have no trade_id). Use overlaid data.
export function linkedFeeCount(data, tradeId) {
  return ((data && data.fees) || []).filter((f) => f && f.trade_id === tradeId).length;
}

export function listOptions(lists, list, { parent, keep = '' } = {}) {
  const rows = (Array.isArray(lists) ? lists : [])
    .filter((r) => r && r.list === list && isActiveRow(r) && str(r.value).trim() !== '')
    .filter((r) => parent === undefined || str(r.parent) === parent)
    .map((r, i) => ({ r, i, n: typeof r.sort === 'number' ? r.sort : (str(r.sort).trim() !== '' ? Number(r.sort) : NaN) }))
    .sort((a, b) => {
      const fa = Number.isFinite(a.n), fb = Number.isFinite(b.n);
      if (fa && fb && a.n !== b.n) return a.n - b.n;
      if (fa !== fb) return fa ? -1 : 1;
      return a.i - b.i;
    })
    .map((x) => x.r);
  const values = [];
  for (const r of rows) if (!values.includes(str(r.value))) values.push(str(r.value));
  if (str(keep) !== '' && !values.includes(str(keep))) values.push(str(keep));
  return values;
}

// The existing row of `list` whose value matches case-insensitively (the backend dedupes that way).
export function findListValue(lists, list, value) {
  return (Array.isArray(lists) ? lists : []).find((r) => r && r.list === list && same(r.value, value)) || null;
}

// Whether an instrument is listed under the market (active or not); '' never needs clearing.
export function instrumentBelongs(lists, instrument, market) {
  if (str(instrument) === '') return true;
  return (Array.isArray(lists) ? lists : [])
    .some((r) => r && r.list === 'instrument' && str(r.value) === str(instrument) && str(r.parent) === str(market));
}

// 'SOL Short · opened 1 Dec'. The year is shown only when it is not today's year.
export function positionName(trade, today) {
  const type = str(trade.type) === 'SHORT' ? 'Short' : str(trade.type) === 'LONG' ? 'Long' : str(trade.type);
  return `${str(trade.instrument)} ${type} · opened ${openedDate(trade, today)}`;
}

function openedDate(trade, today) {
  const long = formatDateLong(trade.date_opened);
  const sameYear = str(trade.date_opened).slice(0, 4) === str(today).slice(0, 4);
  return sameYear ? long.replace(/ \d{4}$/, '') : long;
}

// Under a name in Trade logging's Open positions: '3,000.00 · opened 27 Dec · 3d'.
export function positionFacts(trade, daysHeld, today) {
  const size = parseNumber(trade.total_size);
  const parts = finite(size) ? [formatNumber(size, 2)] : [];
  parts.push(`opened ${openedDate(trade, today)}`, `${daysHeld}d`);
  return parts.join(' · ');
}

// 'SOL Short · opened 1 Dec · 9 days'.
export function openLabel(trade, daysHeld, today) {
  return `${positionName(trade, today)} · ${daysHeld} ${daysHeld === 1 ? 'day' : 'days'}`;
}

// What the edit view does when new data arrives for the trade it is editing.
//   queued: trade.* writes for this id are still in the queue (our own, not yet confirmed)
//   exists: the trade is in the data; stored / base: its updated_at and the form's base
//   awaitingOwn: our queued write drained since the form was opened (confirmed, unless rejected)
//   rejectedConflict: the server rejected our write to this trade as a conflict
// Returns 'keep' | 'adopt' | 'reload' | 'conflict' | 'notFound'. Only a confirmed own write
// may be adopted silently; anything else that moved the trade underneath edits is a conflict.
// The open date changed from prevOpen. The first size date, and on a new form the date sold,
// follow it while they still equal prevOpen (the user has not picked their own). Mutates form.
export function followOpenDate(form, prevOpen) {
  const out = { sizes: false, date_sold: false };
  const first = form.sizes && form.sizes[0];
  if (first && first.date === prevOpen) {
    first.date = form.date_opened;
    out.sizes = true;
  }
  if (form.isNew && form.date_sold === prevOpen) {
    form.date_sold = form.date_opened;
    out.date_sold = true;
  }
  return out;
}

// A new trade whose dates were defaulted on an earlier trading day (the app was left open,
// or a draft came back) moves to today. Dates the user picked, and edits, stay. True if moved.
export function rollToToday(form, today) {
  if (!form.isNew || form.datesPicked || form.date_opened === today) return false;
  const prev = form.date_opened;
  form.date_opened = today;
  for (const s of form.sizes || []) if (s && s.date === prev) s.date = today;
  if (form.date_sold === prev) form.date_sold = today;
  return true;
}

export function editSyncAction({ queued, exists, stored, base, dirty, awaitingOwn, rejectedConflict }) {
  if (!exists) return queued ? 'keep' : 'notFound';
  if (queued) return 'keep';
  if (rejectedConflict) return 'conflict';
  if (stored === base) return 'keep';
  if (!dirty) return 'reload';
  if (awaitingOwn) return 'adopt';
  return 'conflict';
}
