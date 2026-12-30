// The sums and buckets of the phone Dashboard (views/dashboard-phone.js). Amounts are whole cents.
import { periodSummary, breakdown, centsOf } from './pnl.js';
import { winLossStats, oldestFirst, WEEKDAYS, weekdayKey, HELD, heldKey } from './insights.js';
import { weekday, monthRange } from './periods.js';
import { sizeKeyOf, sizeRows, fixedRows, breakdownRows, byCountThenLabel, addsOf, addsLabel } from '../views/dashboard-cards.js';
import { addDays, daysBetween, MONTHS } from '../dates.js';
import { fromCents, formatSigned } from '../format.js';
import { signed, signOf } from '../ui/pnl.js';
import { nameKey } from '../trades/model.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_BY_DAY = 14;
const MAX_BY_WEEK = 62;

const dayOf = (ymd) => Number(ymd.slice(8));
const monthOf = (ymd) => MONTHS[Number(ymd.slice(5, 7)) - 1];
const dayMonth = (ymd, today) => `${dayOf(ymd)} ${monthOf(ymd)}${ymd.slice(0, 4) === today.slice(0, 4) ? '' : ` ${ymd.slice(0, 4)}`}`;
const bucket = (from, to, label, tip, today) => ({ from, to, label, tip, now: from <= today && today <= to });

function dayBuckets(from, to, today) {
  const n = daysBetween(from, to) + 1;
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(from, i);
    const name = DAY_NAMES[weekday(d)];
    // Weekday names repeat past one week, so longer ranges are labelled by date.
    return bucket(d, d, n > 7 ? String(dayOf(d)) : name, `${name} ${dayMonth(d, today)}`, today);
  });
}

// Weeks run Monday to Sunday, cut to the range.
function weekBuckets(from, to, today) {
  const out = [];
  for (let a = from; a <= to;) {
    const sunday = addDays(a, (7 - weekday(a)) % 7);
    const b = sunday < to ? sunday : to;
    const label = a === b ? String(dayOf(a)) : `${dayOf(a)}–${dayOf(b)}`;
    const oneMonth = a.slice(0, 7) === b.slice(0, 7);
    let tip = `${oneMonth ? dayOf(a) : dayMonth(a, today)} – ${dayMonth(b, today)}`;
    if (a === b) tip = dayMonth(a, today);
    out.push(bucket(a, b, label, tip, today));
    a = addDays(b, 1);
  }
  return out;
}

function monthBuckets(from, to, today) {
  const out = [];
  const years = from.slice(0, 4) !== to.slice(0, 4);
  for (let a = from; a <= to;) {
    const end = monthRange(a.slice(0, 7)).to;
    const b = end < to ? end : to;
    const label = years ? `${monthOf(a)} ${a.slice(2, 4)}` : monthOf(a);
    out.push(bucket(a, b, label, `${monthOf(a)} ${a.slice(0, 4)}`, today));
    a = addDays(end, 1);
  }
  return out;
}

// The bars of a period: days (week, and custom up to 14 days), weeks (month, custom up to 62) or
// months (year, longer custom). null for Today, which has no bars.
export function phoneBuckets(period, { from, to }, today) {
  if (period === 'today') return null;
  let by = { week: 'day', month: 'week', year: 'month' }[period];
  if (!by) {
    const days = daysBetween(from, to) + 1;
    by = days <= MAX_BY_DAY ? 'day' : days <= MAX_BY_WEEK ? 'week' : 'month';
  }
  const make = { day: dayBuckets, week: weekBuckets, month: monthBuckets }[by];
  return { by, buckets: make(from, to, today) };
}

// Each bucket with its P/L after fees (v, null when nothing happened) and trade count (n).
export function bucketTotals(data, buckets) {
  return buckets.map((b) => {
    const s = periodSummary(data, b.from, b.to);
    return { ...b, v: s.trades.length || s.fees.length ? s.plCents : null, n: s.trades.length };
  });
}

// The running total after each trade of the range, from 0. Fees join at the first trade closed on
// or after their date (later ones at the last trade), so the line ends at the period's total.
export function periodRunning(data, range) {
  const s = periodSummary(data, range.from, range.to);
  const trades = [...s.trades].sort(oldestFirst);
  const fees = [...s.fees].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const points = [{ y: 0, tip: 'Start' }];
  let run = 0;
  let next = 0;
  trades.forEach((t, i) => {
    while (next < fees.length && (i === trades.length - 1 || fees[next].date <= t.date_sold)) run += centsOf(fees[next++].amount);
    const own = centsOf(t.profit_loss);
    run += own;
    const tip = `${dayOf(t.date_sold)} ${monthOf(t.date_sold)} · ${nameKey(t)} ${formatSigned(fromCents(own))}`;
    points.push({ y: run, tip });
  });
  return points;
}

// [label, text, sign] for the swipeable tiles.
export function statTiles(data, range) {
  const { trades, tradingDays } = periodSummary(data, range.from, range.to);
  const s = winLossStats(data, range.from, range.to);
  const money = (label, c) => [label, c === null ? '—' : signed(c), c === null ? '' : signOf(c)];
  return [
    ['Trades', String(trades.length), ''],
    ['Days traded', String(tradingDays), ''],
    money('Biggest win', s.bestWinCents),
    money('Biggest loss', s.worstLossCents),
    money('Average win', s.avgWinCents),
    money('Average loss', s.avgLossCents),
  ];
}

// The rows of "Where it came from": the same breakdowns as the laptop's cards. null for Size while
// there are not enough trades for groups.
export function whereRows(data, range, by, groups) {
  const of = (keyOf) => breakdown(data, range.from, range.to, keyOf);
  if (by === 'Held') return fixedRows(of(heldKey), HELD);
  if (by === 'Name') return breakdownRows(of(nameKey), (k) => k, byCountThenLabel);
  if (by === 'Adds') return breakdownRows(of(addsOf), addsLabel, (a, b) => a.key - b.key);
  if (by === 'Size') return groups?.status === 'ok' ? sizeRows(of(sizeKeyOf(groups.boundaries)), groups.labels) : null;
  return fixedRows(of(weekdayKey), WEEKDAYS);
}

// The short figure over a bar: +123, +1.2k.
export function shortAmount(cents) {
  const v = Math.abs(cents) / 100;
  const sign = cents > 0 ? '+' : cents < 0 ? formatSigned(-1)[0] : '';
  return `${sign}${v >= 999.5 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)}`;
}
