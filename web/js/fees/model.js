import { formatNumber, formatSigned, formatMin, parseNumber, toCents } from '../format.js';
import { daysBetween, formatDateLong } from '../dates.js';
import { isDateString, positionName } from '../trades/model.js';

export const FEE_TYPES = [['funding', 'Funding'], ['trading', 'Trading'], ['both', 'Both / not sure']];
export const SHARED = 'shared';
const NOTE_MAX = 500;
const RECENT_DAYS = 14;

const str = (v) => (v == null ? '' : String(v));
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const trades = (data) => (data && data.trades) || [];

export function emptyFee(today, keep = {}) {
  return {
    id: crypto.randomUUID(), isNew: true,
    position: keep.position || '', date: keep.date || today, fee_type: keep.fee_type || '',
    amount: '', note: '', base_updated_at: '', datePicked: !!keep.datePicked
  };
}

// A new fee whose date was defaulted on an earlier trading day moves to today. True if moved.
export function rollFeeToToday(form, today) {
  if (!form.isNew || form.datePicked || form.date === today) return false;
  form.date = today;
  return true;
}

export function fromFee(fee) {
  return {
    id: fee.id, isNew: false,
    position: fee.trade_id || SHARED, date: str(fee.date), fee_type: str(fee.fee_type),
    amount: formatMin(fee.amount, 2), note: str(fee.note), base_updated_at: str(fee.updated_at)
  };
}

const byOpened = (a, b) => (a.date_opened < b.date_opened ? -1 : a.date_opened > b.date_opened ? 1 : 0);

// Open positions, then those closed in the last 14 days (each by date_opened), then the
// fee's current position if it is neither, then the shared option.
export function positionOptions(data, today, keepTradeId = '') {
  const all = trades(data);
  const open = all.filter((t) => t.status === 'open').sort(byOpened);
  const recent = all.filter((t) => {
    if (t.status !== 'closed' || !isDateString(t.date_sold)) return false;
    const d = daysBetween(t.date_sold, today);
    return d >= 0 && d <= RECENT_DAYS;
  }).sort(byOpened);
  const list = [...open, ...recent];
  if (keepTradeId && !list.some((t) => t.id === keepTradeId)) {
    const kept = all.find((t) => t.id === keepTradeId);
    if (kept) list.push(kept);
  }
  return [
    ...list.map((t) => ({ value: t.id, label: positionName(t, today) })),
    { value: SHARED, label: "All open positions (can't tell which)" }
  ];
}

// Amount in whole cents, or null when it is not a number or rounds to 0.00.
function cents(text) {
  const n = parseNumber(text);
  if (!finite(n)) return null;
  const c = toCents(n);
  return c === 0 ? null : c;
}

export function validateFee(form, data) {
  const e = {};
  if (!form.position) e.position = 'Pick a position';
  else if (data && form.position !== SHARED && !trades(data).some((t) => t.id === form.position)) e.position = 'Pick a position';
  if (!isDateString(form.date)) e.date = 'Enter a valid date';
  if (!FEE_TYPES.some(([v]) => v === form.fee_type)) e.fee_type = 'Pick a fee type';
  if (cents(form.amount) === null) e.amount = 'Enter an amount that is not 0';
  if (str(form.note).trim().length > NOTE_MAX) e.note = `Max ${NOTE_MAX} characters`;
  return e;
}

// The part of the closing-day warning that is shown as an alert (red).
export const COUNTED_TWICE = 'This fee may be counted twice.';

export function feeWarning(form, data) {
  if (!form.position || form.position === SHARED || !isDateString(form.date)) return '';
  const t = trades(data).find((x) => x.id === form.position);
  if (!t) return '';
  if (form.date < t.date_opened) return 'This is before the position was opened';
  if (t.status === 'closed' && isDateString(t.date_sold) && form.date >= t.date_sold) {
    return `The closing day's fees are already in the trade's profit/loss. ${COUNTED_TWICE}`;
  }
  return '';
}

export function amountEcho(text) {
  const c = cents(text);
  if (c === null) return '';
  const shown = formatNumber(Math.abs(c) / 100, 2);
  return c < 0 ? `Paid ${shown} USDT` : `Received ${shown} USDT`;
}

export function toFeePayload(form) {
  return {
    id: form.id, date: form.date,
    trade_id: form.position === SHARED ? '' : form.position,
    fee_type: form.fee_type, amount: parseNumber(form.amount),
    note: str(form.note).trim(), base_updated_at: form.base_updated_at
  };
}

export function feeRows(data, today) {
  const byId = new Map(trades(data).map((t) => [t.id, t]));
  const key = (f) => f.created_at || '￿'; // queued rows (no created_at) first when descending
  const fees = [...((data && data.fees) || [])].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0;
  });
  const typeLabel = new Map(FEE_TYPES);
  return fees.map((f) => {
    let position = 'All open positions';
    if (f.trade_id) {
      const t = byId.get(f.trade_id);
      position = t ? positionName(t, today) : '(deleted position)';
    }
    const n = Number(f.amount);
    return {
      id: f.id, date: formatDateLong(f.date), position, feeType: str(f.fee_type),
      type: typeLabel.get(f.fee_type) || str(f.fee_type),
      amount: formatSigned(n), amountSign: n < 0 ? 'neg' : n > 0 ? 'pos' : '',
      note: str(f.note)
    };
  });
}

// This month's fees, by fee type; 'both' (and anything unknown) is "not sure", so the three add up.
export function feeTotals(data, today) {
  const month = str(today).slice(0, 7);
  const zero = () => ({ cents: 0, count: 0 });
  const totals = { month: zero(), funding: zero(), trading: zero(), notSure: zero() };
  for (const f of (data && data.fees) || []) {
    if (str(f.date).slice(0, 7) !== month) continue;
    const n = Number(f.amount);
    if (!Number.isFinite(n)) continue;
    const type = f.fee_type === 'funding' || f.fee_type === 'trading' ? f.fee_type : 'notSure';
    for (const t of [totals.month, totals[type]]) {
      t.cents += toCents(n);
      t.count += 1;
    }
  }
  return totals;
}
