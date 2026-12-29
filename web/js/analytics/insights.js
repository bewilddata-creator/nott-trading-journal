// Maths behind the dashboard and Review charts. Amounts are whole cents; null from/to means no limit.
// A trade's result is its P/L plus linked fees; a 0 result or a blank P/L is neither win nor loss.
import { centsOf, netResultCents } from './pnl.js';
import { weekday } from './periods.js';
import { daysBetween } from '../dates.js';

const closed = (data) => (data.trades || []).filter((t) => t.status === 'closed' && t.date_sold);

// Closed trades that won or lost, each with its result.
function decided(data, trades) {
  return trades
    .filter((t) => t.profit_loss !== '' && t.profit_loss != null)
    .map((t) => ({ trade: t, cents: netResultCents(t, data.fees) }))
    .filter((r) => r.cents !== 0);
}

export function winLossStats(data, from, to) {
  const trades = closed(data).filter((t) => (from == null || t.date_sold >= from) && (to == null || t.date_sold <= to));
  const results = decided(data, trades).map((r) => r.cents);
  const wins = results.filter((c) => c > 0);
  const losses = results.filter((c) => c < 0);
  const mean = (a) => (a.length ? Math.round(a.reduce((n, x) => n + x, 0) / a.length) : null);
  return {
    wins: wins.length,
    losses: losses.length,
    winRate: results.length ? wins.length / results.length : null,
    avgWinCents: mean(wins),
    avgLossCents: mean(losses),
    bestWinCents: wins.length ? Math.max(...wins) : null,
    worstLossCents: losses.length ? Math.min(...losses) : null,
  };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Queued rows have no created_at yet, so they are the newest (as in the latest-trades list).
const createdKey = (t) => t.created_at || '\uffff';
const oldestFirst = (a, b) =>
  compare(a.date_sold, b.date_sold) || compare(createdKey(a), createdKey(b)) || compare(a.id, b.id);

// Over all trades: the run still going, and the longest winning and losing runs.
export function streaks(data) {
  let current = null;
  const longest = { W: 0, L: 0 };
  for (const { cents } of decided(data, closed(data).sort(oldestFirst))) {
    const kind = cents > 0 ? 'W' : 'L';
    current = { kind, n: current?.kind === kind ? current.n + 1 : 1 };
    longest[kind] = Math.max(longest[kind], current.n);
  }
  return { current, bestWin: longest.W, worstLoss: longest.L };
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// The day sold. breakdown() also asks about open positions that have fees: those use the day opened.
export function weekdayKey(trade) {
  return WEEKDAYS[(weekday(trade.date_sold || trade.date_opened) + 6) % 7];
}

export const HELD = ['Same day', '1 day', '2–3 days', '4+ days'];

// Missing or back-to-front dates count as the same day.
export function heldKey(trade) {
  const days = trade.date_opened && trade.date_sold ? daysBetween(trade.date_opened, trade.date_sold) : 0;
  if (days >= 4) return HELD[3];
  if (days >= 2) return HELD[2];
  return days === 1 ? HELD[1] : HELD[0];
}

// Total P/L per key: closed trades under date_sold, fees under their own date.
function totalsBy(data, keyOf) {
  const totals = new Map();
  const add = (date, cents) => totals.set(keyOf(date), (totals.get(keyOf(date)) || 0) + cents);
  for (const t of closed(data)) add(t.date_sold, centsOf(t.profit_loss));
  for (const f of data.fees || []) if (f.date) add(f.date, centsOf(f.amount));
  return totals;
}

// The total after each date that has a closed trade or a fee, oldest first.
export function runningPnl(data) {
  let cents = 0;
  return [...totalsBy(data, (date) => date)]
    .sort(([a], [b]) => compare(a, b))
    .map(([date, day]) => ({ date, cents: (cents += day) }));
}

function nextMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

// One entry per month from the first with a trade or fee through today's month.
export function monthlyPnl(data, today) {
  const totals = totalsBy(data, (date) => date.slice(0, 7));
  const rows = [];
  if (!totals.size) return rows;
  const last = today.slice(0, 7);
  for (let ym = [...totals.keys()].sort()[0]; ym <= last; ym = nextMonth(ym)) {
    rows.push({ ym, cents: totals.get(ym) || 0 });
  }
  return rows;
}
