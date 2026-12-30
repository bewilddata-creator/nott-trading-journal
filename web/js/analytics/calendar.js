// Calendar month model. Day and month P/L come from pnl.js (dayPnl / periodSummary), so the
// Calendar always agrees with the Dashboard to the cent.
import { dayPnl, periodSummary } from './pnl.js';
import { monthRange, weekday } from './periods.js';
import { addDays } from '../dates.js';
import { isDateString } from '../trades/model.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// '2026-12' -> 'December 2026'
export function monthTitle(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// Weeks of 7 entries, Sunday first: 'YYYY-MM-DD' for days in the month, null outside it.
export function monthGrid(ym) {
  const { from, to } = monthRange(ym);
  const weeks = [];
  let week = new Array(weekday(from)).fill(null);
  for (let date = from; date <= to; date = addDays(date, 1)) {
    week.push(date);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length) weeks.push([...week, ...new Array(7 - week.length).fill(null)]);
  return weeks;
}

// Days with any closed trade or fee, plus the month totals.
export function calendarMonth(data, ym) {
  const { from, to } = monthRange(ym);
  const days = {};
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const d = dayPnl(data, date);
    if (d.trades.length === 0 && d.fees.length === 0) continue;
    days[date] = { plCents: d.plCents, tradeCount: d.tradeCount, feeOnly: d.tradeCount === 0 };
  }
  const month = periodSummary(data, from, to);
  return { days, monthPlCents: month.plCents, monthTradeCount: month.trades.length };
}

// The same day number delta months away, clamped to that month's length.
export function shiftMonth(date, delta) {
  const [y, m, d] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  const ym = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  const last = Number(monthRange(ym).to.slice(8));
  return `${ym}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

// The date a #/calendar/<id> route selects: the id when it is a real date, otherwise today.
export function calendarDate(id, today) {
  return isDateString(id) ? id : today;
}

// How strongly a day's cell is tinted (% of green or red on white): by the size of its P/L
// against the month's largest. 0: not tinted.
export function tintPercent(v, peak, phone) {
  if (!v) return 0;
  return Math.round((phone ? 14 : 12) + (34 * Math.abs(v)) / Math.max(peak, 1));
}

// The month's days with trades: how many, and the best and worst of them ({ date, v }, v in cents).
export function monthSummary(data, ym) {
  const traded = Object.entries(calendarMonth(data, ym).days)
    .filter(([, d]) => d.tradeCount > 0)
    .map(([date, d]) => ({ date, v: d.plCents }));
  const pick = (better) => (traded.length ? traded.reduce((a, b) => (better(b.v, a.v) ? b : a)) : null);
  return { daysTraded: traded.length, best: pick((x, y) => x > y), worst: pick((x, y) => x < y) };
}
