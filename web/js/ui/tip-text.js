// What the pop-ups say. Pure (tested); the views draw them with ui/tip.js.
import { breakdown, centsOf, closedInRange, dayPnl } from '../analytics/pnl.js';
import { weekday, monthRange } from '../analytics/periods.js';
import { MONTHS, daysBetween, formatDateLong } from '../dates.js';
import { formatMin } from '../format.js';
import { typeLabel } from '../trades/model.js';
import { signed, signOf, plural } from './pnl.js';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const GRADE_WORD = { green: 'Good', yellow: 'Medium', red: 'Bad' };
const blank = (v) => v === '' || v == null;

// ---- Profit / loss bars ----

// The dates one bar stands for: its day, or the part of its month inside the range and not past today.
export function barSpan(unit, date, from, to, today) {
  if (unit === 'day') return { from: date, to: date };
  const month = monthRange(date.slice(0, 7));
  return { from: month.from < from ? from : month.from, to: [month.to, to, today].sort()[0] };
}

export function barTradeCount(data, unit, date, from, to, today) {
  const span = barSpan(unit, date, from, to, today);
  return closedInRange(data, span.from, span.to).length;
}

// The bar pop-up in parts. A day of another year than today's carries its year.
// P/L is left out only when there were no trades and nothing else moved (no fees either).
export function barTipModel({ unit, date, cents, trades }, today) {
  const year = date.slice(0, 4);
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  const when = unit === 'month'
    ? `${month} ${year}`
    : `${DAY_NAMES[weekday(date)]} ${Number(date.slice(8))} ${month}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
  return {
    when,
    pl: trades || cents ? signed(cents) : '',
    sign: signOf(cents),
    count: trades ? plural(trades, 'trade', 'trades') : 'No trades',
  };
}

export function barTipText(bar, today) {
  const m = barTipModel(bar, today);
  return [m.when, m.pl, m.count].filter(Boolean).join(' · ');
}

// ---- Long / short ----

// 'Long' and 'Short' rows of a range, the same figures as the Long against short card.
function sideRows(data, from, to) {
  const rows = breakdown(data, from, to, (t) => typeLabel(t.type)).rows;
  return ['Long', 'Short'].map((label) => {
    const r = rows.find((x) => x.key === label);
    return { label, count: r ? r.count : 0, cents: r ? r.plCents : 0 };
  });
}

export function periodSides(data, from, to) {
  const [long, short] = sideRows(data, from, to).map((s) => ({
    ...s, text: `${s.label} · ${plural(s.count, 'trade', 'trades')} · ${signed(s.cents)}`,
  }));
  return { long, short };
}

export const sideLine = (s) => `${s.label} ${s.count}`;

// One day: the sides that closed a trade, the fees not counted in them, and the total.
// null when nothing happened.
export function daySides(data, date) {
  const d = dayPnl(data, date);
  if (!d.trades.length && !d.fees.length) return null;
  const rows = sideRows(data, date, date);
  const sides = rows.filter((s) => s.count > 0);
  // Fees not already inside a side's net: the total less the sides, and less any trade of neither type.
  const other = d.trades.filter((t) => !sides.some((s) => s.label === typeLabel(t.type)))
    .reduce((n, t) => n + centsOf(t.profit_loss), 0);
  return {
    sides,
    long: rows[0].count,
    short: rows[1].count,
    feeCents: d.plCents - other - sides.reduce((n, s) => n + s.cents, 0),
    hasFees: d.fees.length > 0,
    totalCents: d.plCents,
  };
}

// ---- Latest trades ----

const shown = (v) => (blank(v) ? '—' : v);

// [label, value] lines; the Held line has no label.
export function latestTipRows(trade, today) {
  const rows = [
    ['Strategy', shown(trade.strategy)],
    ['Size', shown(formatMin(trade.total_size, 0))],
    ['Entry → Exit', `${shown(formatMin(trade.entry_price, 2))} → ${shown(formatMin(trade.exit_price, 2))}`],
    ['Grade', GRADE_WORD[trade.grade] || '—'],
  ];
  const end = trade.status === 'open' ? today : trade.date_sold;
  const held = trade.date_opened && end ? daysBetween(trade.date_opened, end) : 0;
  if (held >= 1) rows.push(['', `Held ${plural(held, 'day', 'days')}`]);
  return rows;
}

// ---- Running P/L ----

export function runningTip(points, i) {
  const day = points[i].cents - (i ? points[i - 1].cents : 0);
  return {
    date: formatDateLong(points[i].date),
    running: `running ${signed(points[i].cents)}`,
    runningSign: signOf(points[i].cents),
    day: `day ${signed(day)}`,
    daySign: signOf(day),
  };
}

// Index of the x nearest to `x` in an ascending list; -1 for an empty list.
export function nearestIndex(xs, x) {
  let best = -1;
  for (let i = 0; i < xs.length; i++) {
    if (best < 0 || Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
  }
  return best;
}
