import { addDays, daysBetween, formatDateLong, MONTHS } from '../dates.js';

function parts(ymd) {
  return ymd.split('-').map(Number);
}

// Day of the week of 'yyyy-MM-dd', 0 = Sunday.
export function weekday(ymd) {
  const [y, m, d] = parts(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// '2026-12' -> { from: '2026-12-01', to: '2026-12-31' }
export function monthRange(ym) {
  const from = `${ym}-01`;
  const [y, m] = parts(from);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from, to: addDays(next, -1) };
}

export const QUICK_PICKS = [['last30', 'Last 30 days'], ['lastMonth', 'Last month'], ['lastYear', 'Last year'], ['all', 'All time']];

// Earliest trade or fee date in the data, or today when there is none earlier.
function earliestDate(data, today) {
  const dates = [
    ...((data && data.trades) || []).flatMap((t) => [t.date_opened, t.date_sold]),
    ...((data && data.fees) || []).map((f) => f.date),
  ];
  return dates.reduce((min, d) => (d && d < min ? d : min), today);
}

// The From / To dates of a quick pick, relative to today's trading date.
export function quickRange(id, today, data) {
  if (id === 'lastMonth') return monthRange(addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7));
  if (id === 'lastYear') {
    const y = Number(today.slice(0, 4)) - 1;
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  if (id === 'all') return { from: earliestDate(data, today), to: today };
  return { from: addDays(today, -29), to: today };
}

// { from, to } with one end changed. A blank date, or a year still being typed (0002, 0020, ...),
// returns `custom` itself, so the previous value stays.
export function withCustomDate(custom, field, value) {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(value || '');
  if (!m || Number(m[1]) < 1900 || Number(m[1]) > 2100) return custom;
  return { ...custom, [field]: value };
}

// The selected Custom button's text: years only when a date is outside today's year.
export function customLabel({ from, to }, today) {
  const year = today.slice(0, 4);
  const short = from.startsWith(year) && to.startsWith(year);
  const text = (d) => (short ? `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}` : formatDateLong(d));
  return from === to ? text(from) : `${text(from)} – ${text(to)}`;
}

// Dashboard period ranges from today's trading date. Week runs Sunday to Saturday.
// `custom` is { from, to } for the 'custom' period, in either order.
export function periodRange(period, today, custom) {
  let from = today;
  let to = today;
  if (period === 'week') {
    from = addDays(today, -weekday(today));
    to = addDays(from, 6);
  } else if (period === 'month') {
    ({ from, to } = monthRange(today.slice(0, 7)));
  } else if (period === 'year') {
    from = `${today.slice(0, 4)}-01-01`;
    to = `${today.slice(0, 4)}-12-31`;
  } else if (period === 'custom') {
    ({ from, to } = custom || quickRange('last30', today));
    if (from > to) [from, to] = [to, from];
  }
  const label = daysBetween(from, to) === 0 ? formatDateLong(from) : `${formatDateLong(from)} – ${formatDateLong(to)}`;
  return { from, to, label };
}

// Inclusive string comparison of 'yyyy-MM-dd' dates.
export function inRange(date, from, to) {
  return date >= from && date <= to;
}
