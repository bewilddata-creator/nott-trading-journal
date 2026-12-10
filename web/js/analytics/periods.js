import { addDays, daysBetween, formatDateLong } from '../dates.js';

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

// Dashboard period ranges from today's trading date. Week runs Sunday to Saturday.
export function periodRange(period, today) {
  let from = today;
  let to = today;
  if (period === 'week') {
    from = addDays(today, -weekday(today));
    to = addDays(from, 6);
  } else if (period === 'month') {
    ({ from, to } = monthRange(today.slice(0, 7)));
  }
  const label = daysBetween(from, to) === 0 ? formatDateLong(from) : `${formatDateLong(from)} – ${formatDateLong(to)}`;
  return { from, to, label };
}

// Inclusive string comparison of 'yyyy-MM-dd' dates.
export function inRange(date, from, to) {
  return date >= from && date <= to;
}
