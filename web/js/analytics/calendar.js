// Calendar month model. Day and month P/L come from pnl.js (dayPnl / periodSummary), so the
// Calendar always agrees with the Dashboard to the cent.
import { dayPnl, periodSummary } from './pnl.js';
import { monthRange } from './periods.js';
import { addDays } from '../dates.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function weekday(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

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

function validYmd(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

// The date a #/calendar/<id> route selects: the id when it is a real date, otherwise today.
export function calendarDate(id, today) {
  return validYmd(id) ? id : today;
}
