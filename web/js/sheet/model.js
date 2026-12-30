import { formatSigned, formatMin, formatNumber } from '../format.js';
import { formatDateLong, daysBetween, MONTHS } from '../dates.js';
import { isDateString } from '../trades/model.js';

const SEARCH_FIELDS = ['instrument', 'market', 'strategy', 'rule_break', 'type', 'feeling_before', 'feeling_during', 'feeling_after', 'grade_note'];

const str = (v) => (v == null ? '' : String(v));
const sign = (n) => (typeof n === 'number' && n > 0 ? 'pos' : typeof n === 'number' && n < 0 ? 'neg' : '');
const r2 = (n) => Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;
const yearOf = (ymd) => Number(str(ymd).slice(0, 4));

export function sheetYears(data, currentYear) {
  const years = new Set([Number(currentYear)]);
  for (const t of (data && data.trades) || []) {
    if (t.status === 'closed' && /^\d{4}-/.test(str(t.date_sold))) years.add(yearOf(t.date_sold));
  }
  return [...years].sort((a, b) => b - a);
}

export function matchesSearch(trade, query) {
  const q = str(query).trim().toLocaleLowerCase();
  if (q === '') return true;
  return SEARCH_FIELDS.some((f) => str(trade[f]).toLocaleLowerCase().includes(q));
}

// Descending by primary date, then created_at descending; rows without created_at (queued) first.
export function compare(dateKey) {
  return (a, b) => {
    const da = str(a[dateKey]);
    const db = str(b[dateKey]);
    if (da !== db) return da < db ? 1 : -1;
    const ca = str(a.created_at);
    const cb = str(b.created_at);
    if (ca === cb) return 0;
    if (ca === '') return -1;
    if (cb === '') return 1;
    return ca < cb ? 1 : -1;
  };
}

const validYmd = (v) => isDateString(str(v));

function heldDays(trade, today) {
  const end = trade.status === 'open' ? today : trade.date_sold;
  if (!validYmd(trade.date_opened) || !validYmd(end)) return '';
  return formatNumber(daysBetween(trade.date_opened, end), 0);
}

// '27 Dec', with the year when it is not today's.
function shortDate(ymd, today) {
  const year = ymd.slice(0, 4);
  return `${Number(ymd.slice(8))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}${year === str(today).slice(0, 4) ? '' : ` ${year}`}`;
}

// The Sheet's marker on trades held at least one night: its short label and the pop-up's text.
// null for a same-day trade, or without usable dates.
export function heldMarker(trade, today) {
  const open = trade.status === 'open';
  const end = open ? today : trade.date_sold;
  if (!validYmd(trade.date_opened) || !validYmd(end)) return null;
  const n = daysBetween(trade.date_opened, end);
  if (n < 1) return null;
  const days = `${formatNumber(n, 0)} ${n === 1 ? 'day' : 'days'}`;
  const opened = `opened ${shortDate(trade.date_opened, today)}`;
  return {
    label: `${formatNumber(n, 0)}d`,
    text: open ? `Open for ${days} so far · ${opened}` : `Held ${days} · ${opened}, sold ${shortDate(end, today)}`,
  };
}

export function periodInvalid({ period, from = '', to = '' } = {}) {
  return period === 'range' && !!from && !!to && from > to;
}

function toRow(trade, sizes, fees, today) {
  const open = trade.status === 'open';
  const mine = sizes.filter((s) => s.trade_id === trade.id).sort((a, b) => a.seq - b.seq);
  const linked = fees.filter((f) => f.trade_id === trade.id);
  const hasFees = linked.length > 0;
  let carry = hasFees ? linked.reduce((sum, f) => sum + Number(f.amount || 0), 0) : null;
  if (carry !== null) carry = r2(carry);
  const pl = open || trade.profit_loss === '' || trade.profit_loss == null ? null : r2(Number(trade.profit_loss));
  // Every closed trade has a Net: its P/L plus any linked fees (just the P/L when there are none).
  const net = pl !== null ? r2(pl + (carry ?? 0)) : null;
  return {
    id: trade.id,
    status: open ? 'open' : 'closed',
    trade,
    name: trade.instrument,
    dateSold: open ? 'Open' : formatDateLong(trade.date_sold),
    type: trade.type,
    qty: mine.length,
    daysHeld: heldDays(trade, today),
    held: heldMarker(trade, today),
    sizeLines: mine.map((s) => ({ date: formatDateLong(s.date), size: formatMin(s.size, 0) })),
    totalSize: formatMin(trade.total_size, 0),
    totalVol: formatMin(trade.total_vol, 4),
    strategy: trade.strategy,
    ruleBreak: trade.rule_break,
    entry: formatMin(trade.entry_price, 2),
    exit: formatMin(trade.exit_price, 2),
    pl: pl === null ? '' : formatSigned(pl),
    plSign: pl === null ? '' : sign(pl),
    carryFees: hasFees ? formatSigned(carry) : '',
    carrySign: hasFees ? sign(carry) : '',
    net: net === null ? '' : formatSigned(net),
    netSign: net === null ? '' : sign(net),
    before: trade.feeling_before,
    during: trade.feeling_during,
    after: trade.feeling_after,
    grade: trade.grade,
    gradeNote: trade.grade_note,
  };
}

export function sheetRows(data, { period = 'year', year, month = '', from = '', to = '', search = '', market = '', instrument = '', grade = '', type = '' } = {}, today = '') {
  const trades = (data && data.trades) || [];
  const sizes = (data && data.sizes) || [];
  const fees = (data && data.fees) || [];
  const y = Number(year);
  const m = Number(month) || 0;

  const passes = (t) =>
    (!market || t.market === market) &&
    (!instrument || t.instrument === instrument) &&
    (!type || t.type === type) &&
    (!grade || (grade === 'none' ? str(t.grade) === '' : t.grade === grade)) &&
    matchesSearch(t, search);

  const open = trades.filter((t) => t.status === 'open' && passes(t)).sort(compare('date_opened'));
  const inPeriod = (d) => {
    if (period === 'all') return true;
    if (period === 'range') {
      if (periodInvalid({ period, from, to })) return false;
      if (!from && !to) return true;
      return validYmd(d) && (!from || d >= from) && (!to || d <= to);
    }
    if (yearOf(d) !== y) return false;
    return period !== 'month' || Number(d.slice(5, 7)) === m;
  };
  const closed = trades
    .filter((t) => t.status === 'closed' && passes(t) && inPeriod(str(t.date_sold)))
    .sort(compare('date_sold'));
  return [...open, ...closed].map((t) => toRow(t, sizes, fees, today));
}
