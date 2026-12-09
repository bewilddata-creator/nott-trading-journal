const TZ = 'Asia/Bangkok';
const TRADING_DAY_START_HOUR = 7;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
});

// Trading day runs 07:00 to 06:59 Bangkok time.
export function tradingDate(date = new Date()) {
  return dayFormat.format(new Date(date.getTime() - TRADING_DAY_START_HOUR * 3600 * 1000));
}

// '2026-12-05' -> '5 Dec 2026', parsed from the string parts (no Date time zone conversion).
export function formatDateLong(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
