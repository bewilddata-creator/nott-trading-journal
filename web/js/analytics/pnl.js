import { toCents } from '../format.js';

// All amounts are whole cents. null from/to means no limit.
function within(date, from, to) {
  if (!date) return false;
  if (from != null && date < from) return false;
  if (to != null && date > to) return false;
  return true;
}

// A stored amount in cents: blank ('', null, undefined) counts as 0, as does anything unreadable.
export function centsOf(v) {
  if (v === '' || v === null || v === undefined) return 0;
  return toCents(v) ?? 0;
}

const plOf = (trade) => centsOf(trade.profit_loss);
const feeCents = (fee) => centsOf(fee.amount);

export function closedInRange(data, from, to) {
  return (data.trades || []).filter((t) => t.status === 'closed' && within(t.date_sold, from, to));
}

function feesInRange(data, from, to) {
  return (data.fees || []).filter((f) => within(f.date, from, to));
}

function sumFees(fees) {
  return fees.reduce((n, f) => n + feeCents(f), 0);
}

export function periodSummary(data, from, to) {
  const trades = closedInRange(data, from, to);
  const fees = feesInRange(data, from, to);
  const carryCents = sumFees(fees);
  const plCents = trades.reduce((n, t) => n + plOf(t), 0) + carryCents;
  const tradingDays = new Set(trades.map((t) => t.date_sold)).size;
  return { plCents, carryCents, trades, fees, tradingDays };
}

export function dayPnl(data, date) {
  const trades = closedInRange(data, date, date);
  const fees = feesInRange(data, date, date);
  const feeTotal = sumFees(fees);
  return {
    plCents: trades.reduce((n, t) => n + plOf(t), 0) + feeTotal,
    tradeCount: trades.length,
    feeCents: feeTotal,
    trades,
    fees,
  };
}

// A trade's P/L plus every fee linked to it, whatever the fee dates.
export function netResultCents(trade, fees) {
  return plOf(trade) + (fees || []).filter((f) => f.trade_id === trade.id).reduce((n, f) => n + feeCents(f), 0);
}

export function breakdown(data, from, to, keyOf) {
  const rows = new Map();
  const row = (key) => {
    if (!rows.has(key)) rows.set(key, { key, plCents: 0, count: 0 });
    return rows.get(key);
  };
  for (const t of closedInRange(data, from, to)) {
    const r = row(keyOf(t));
    r.plCents += plOf(t);
    r.count += 1;
  }
  const byId = new Map((data.trades || []).map((t) => [t.id, t]));
  let sharedCents = 0;
  for (const f of feesInRange(data, from, to)) {
    const linked = f.trade_id === '' || f.trade_id == null ? undefined : byId.get(f.trade_id);
    // A null key means the linked trade has no row (e.g. unsold), so its fee is shared.
    const key = linked ? keyOf(linked) : null;
    if (key === null) sharedCents += feeCents(f);
    else row(key).plCents += feeCents(f);
  }
  return { rows: [...rows.values()], sharedCents };
}

export function breakdownTotal(b) {
  return b.rows.reduce((n, r) => n + r.plCents, 0) + b.sharedCents;
}
