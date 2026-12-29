const TZ = 'Asia/Bangkok';
const TRADING_DAY_START_HOUR = 7;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
});

// Trading day runs 07:00 to 06:59 Bangkok time.
export function tradingDate(date = new Date()) {
  return dayFormat.format(new Date(date.getTime() - TRADING_DAY_START_HOUR * 3600 * 1000));
}

// '2026-12-05' -> '5 Dec 2026', parsed from the string parts (no Date time zone conversion).
// Non-strings and malformed strings are returned as text instead of throwing.
export function formatDateLong(ymd) {
  if (typeof ymd !== 'string') return String(ymd ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return ymd;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${Number(m[1])}`;
}

function utcMs(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

// 'yyyy-MM-dd' plus n days, computed in UTC so time zones never matter.
export function addDays(ymd, n) {
  return new Date(utcMs(ymd) + n * 86400000).toISOString().slice(0, 10);
}

// Whole days from a to b (negative when b is earlier).
export function daysBetween(a, b) {
  return Math.round((utcMs(b) - utcMs(a)) / 86400000);
}
