import { formatNumber, parseNumber } from '../format.js';
import { daysBetween } from '../dates.js';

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
function isDateString(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function emptyForm(today, keep = {}) {
  const day = keep.date_opened || today;
  return {
    id: crypto.randomUUID(), isNew: true, base_updated_at: '',
    market: keep.market || 'Crypto', instrument: keep.instrument || '',
    date_opened: day, type: 'LONG', status: 'closed',
    sizes: [{ date: day, size: '' }],
    total_vol: '', entry_price: '', date_sold: day, exit_price: '', profit_loss: '',
    strategy: '', rule_break: 'No', feeling_before: '', feeling_during: '', feeling_after: '',
    grade: '', grade_note: ''
  };
}

const str = (v) => (v == null ? '' : String(v));
// Format with at least d decimals, or the value's own decimals if more (cap 10), so editing never rounds a stored number.
function fmt(v, d) {
  if (v === '' || v == null) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  const frac = Math.abs(n).toFixed(10).split('.')[1].replace(/0+$/, '');
  return formatNumber(n, Math.min(10, Math.max(d, frac.length)));
}

export function fromTrade(trade, sizes = []) {
  const rows = [...(sizes || [])].sort((a, b) => a.seq - b.seq);
  return {
    id: trade.id, isNew: false, base_updated_at: trade.updated_at || '',
    market: str(trade.market), instrument: str(trade.instrument),
    date_opened: str(trade.date_opened), type: str(trade.type), status: trade.status,
    sizes: rows.map((s) => ({ date: str(s.date), size: fmt(s.size, 0) })),
    total_vol: fmt(trade.total_vol, 4), entry_price: fmt(trade.entry_price, 2),
    date_sold: str(trade.date_sold), exit_price: fmt(trade.exit_price, 2), profit_loss: fmt(trade.profit_loss, 2),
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
