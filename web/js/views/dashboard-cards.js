// Dashboard cards: pure row builders (tested) and the CARDS list the view renders in order.
// Reordering or removing a card means editing CARDS only.
// Emotional rules: the default stays Today. Year-long P/L shows on the cards when This year or Custom
// is chosen, and as the "Year to date" line on Profit / loss (30 Dec 2026). Win rate and streaks are
// Review only (on the laptop Review is always open); the only exception on the cards is the win-rate
// sentence on Average win vs loss (29 Dec 2026).
import { weekday, monthRange, periodRange } from '../analytics/periods.js';
import { periodSummary, breakdown, dayPnl, closedInRange } from '../analytics/pnl.js';
import { groupIndex, validateBoundaries } from '../analytics/size-groups.js';
import { reviewStats, reviewScopes } from '../analytics/review.js';
import { winLossStats, streaks, runningPnl, monthlyPnl, WEEKDAYS, weekdayKey, HELD, heldKey } from '../analytics/insights.js';
import { toCents, fromCents, formatNumber, parseNumber } from '../format.js';
import { formatDateLong, addDays, daysBetween, MONTHS } from '../dates.js';
import { compare } from '../sheet/model.js';
import { openPositions, openLabel, nameKey, typeLabel } from '../trades/model.js';
import { bindNumberInput } from '../ui/number-input.js';
import { keyed, focusNext, takePendingFocus } from '../ui/focus.js';
import { pnlSpan, signOf, signed, plural } from '../ui/pnl.js';
import { attachTip, tipLine, hoverCapable } from '../ui/tip.js';
import { barTipModel, barTradeCount, periodSides, latestTipRows } from '../ui/tip-text.js';
import { el, button } from '../ui/dom.js';
import { card as kitCard, sideTag, gradePill } from '../ui/kit.js';
import { svgEl, barDelays, runningChart, monthBars } from './charts.js';

const EMPTY = {
  today: 'No trades today', week: 'No trades this week', month: 'No trades this month',
  year: 'No trades this year', custom: 'No trades in this period',
};
export const NEEDS_MORE = 'Needs a few more trades first';
const SHARED = 'Shared fees';
const MAX_BOUNDARIES = 5;
const GRADE_ORDER = ['Good', 'Medium', 'Bad', 'No grade'];

const str = (v) => (v == null ? '' : String(v));
const blank = (v) => v === '' || v == null;

// ---- focus after removing a boundary ----

// newLength: inputs left after removing input i.
export function focusAfterRemove(i, newLength) {
  return `boundary:${Math.min(i, newLength - 1)}`;
}

// ---- pure builders ----

// With a mouse on the laptop the donut's pop-ups show what Long against short did (Nott, 30 Dec
// 2026); phones and touch screens keep the card.
export const showByType = ({ phone, hover }) => phone || !hover;

export function emptyText(period) {
  return EMPTY[period] || EMPTY.today;
}

function hasActivity(summary) {
  return summary.trades.length > 0 || summary.fees.length > 0;
}

export function pnlCardModel(data, range, period, today) {
  const s = periodSummary(data, range.from, range.to);
  const year = periodSummary(data, periodRange('year', today).from, today);
  return {
    empty: hasActivity(s) ? '' : emptyText(period),
    pl: signed(s.plCents),
    plSign: signOf(s.plCents),
    plCents: s.plCents,
    range: range.label,
    carry: `of which carry fees ${signed(s.carryCents)}`,
    ytd: { text: signed(year.plCents), sign: signOf(year.plCents) },
  };
}

const typeOf = (t) => str(t.type).toUpperCase();

export function countsModel(data, from, to) {
  const s = periodSummary(data, from, to);
  const long = s.trades.filter((t) => typeOf(t) === 'LONG').length;
  const short = s.trades.filter((t) => typeOf(t) === 'SHORT').length;
  return {
    empty: !hasActivity(s),
    trades: plural(s.trades.length, 'trade', 'trades'),
    days: plural(s.tradingDays, 'trading day', 'trading days'),
    longShort: `${long} long · ${short} short`,
    long,
    short,
  };
}

// The Long / short donut: one ring, long from 12 o'clock clockwise, then short.
// Lengths are along a circle of radius DONUT_R; a small gap separates two segments.
export const DONUT_R = 50;
export function donutModel(long, short) {
  const total = long + short;
  if (!(total > 0)) return null;
  const c = 2 * Math.PI * DONUT_R;
  const gap = long > 0 && short > 0 ? 2 : 0;
  const longLen = (c * long) / total;
  const pct = (n) => `${Math.round((n / total) * 100)}%`;
  return {
    total,
    circumference: c,
    long: { count: long, pct: pct(long), dash: Math.max(longLen - gap, 0), offset: 0 },
    short: { count: short, pct: pct(short), dash: Math.max(c - longLen - gap, 0), offset: -longLen },
  };
}

export function addsOf(t) {
  const n = Number(t.size_count) - 1;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function addsLabel(n) {
  return n === 0 ? 'No adds' : plural(n, 'add', 'adds');
}

export function byCountThenLabel(a, b) {
  if (a.count !== b.count) return b.count - a.count;
  const x = str(a.key);
  const y = str(b.key);
  return x < y ? -1 : x > y ? 1 : 0;
}

// Rows of { label, pl, plSign, count }, ordered by `order` (raw rows), then Shared fees
// (count null) last when non-zero.
export function breakdownRows(b, labelOf, order) {
  const raw = order ? [...b.rows].sort(order) : b.rows;
  const rows = raw.map((r) => ({ label: labelOf(r.key), pl: signed(r.plCents), plSign: signOf(r.plCents), count: r.count, cents: r.plCents }));
  if (b.sharedCents !== 0) rows.push({ label: SHARED, pl: signed(b.sharedCents), plSign: signOf(b.sharedCents), count: null, cents: b.sharedCents });
  return rows;
}

// One row per key, in that order, with zeros for keys that have no trades; Shared fees last.
export function fixedRows(b, keys) {
  const found = new Map(b.rows.map((r) => [r.key, r]));
  const rows = keys.map((key) => found.get(key) || { key, plCents: 0, count: 0 });
  return breakdownRows({ rows, sharedCents: b.sharedCents }, (k) => k);
}

// Average and biggest win and loss (two lists, each on its own scale), and the sentence, which
// needs at least one of each.
export function winLossModel(data, from, to) {
  const s = winLossStats(data, from, to);
  const list = (pairs) => pairs
    .filter(([, c]) => c !== null)
    .map(([label, c]) => ({ label, pl: signed(c), plSign: signOf(c), cents: c }));
  let sentence = '';
  if (s.wins && s.losses) {
    const won = `You won ${Math.round(s.winRate * 100)}% of trades (${s.wins} of ${s.wins + s.losses})`;
    const loss = Math.abs(s.avgLossCents);
    sentence = loss >= s.avgWinCents
      ? `${won}, but a typical loss was ${(loss / s.avgWinCents).toFixed(1)}× a typical win.`
      : `${won}, and a typical win was ${(s.avgWinCents / loss).toFixed(1)}× a typical loss.`;
  }
  return {
    empty: s.winRate === null,
    rows: list([['Avg win', s.avgWinCents], ['Avg loss', s.avgLossCents]]),
    bigRows: list([['Biggest win', s.bestWinCents], ['Biggest loss', s.worstLossCents]]),
    sentence,
  };
}

// What Average win vs loss says instead of its bars; '' when there are bars to show.
export function winLossHint(data, from, to, period) {
  if (!hasActivity(periodSummary(data, from, to))) return emptyText(period);
  return winLossStats(data, from, to).winRate === null ? 'No wins or losses yet' : '';
}

export function streakModel(data) {
  const { current, bestWin, worstLoss } = streaks(data);
  const run = (n, kind) => (n ? `${n} ${kind}` : '—');
  const rate = winLossStats(data, null, null).winRate;
  return {
    empty: !current,
    now: current ? run(current.n, current.kind) : '—',
    nowSign: current ? (current.kind === 'W' ? 'pos' : 'neg') : '',
    best: run(bestWin, 'W'),
    worst: run(worstLoss, 'L'),
    bestRun: bestWin,
    worstRun: worstLoss,
    winRate: rate === null ? null : Math.round(rate * 100),
  };
}

// Centre-line bars: each row's bar length as a whole percent of the largest |P/L| in its list.
export function barPercents(rows) {
  const max = rows.reduce((m, r) => Math.max(m, Math.abs(r.cents || 0)), 0);
  return rows.map((r) => (max > 0 ? Math.round((Math.abs(r.cents || 0) / max) * 100) : 0));
}

// The strip under the Profit / loss card (every period but Today): one bar per day, or per month
// for ranges over DAILY_MAX_DAYS, up for a profit, down for a loss, all on one scale of DAILY_H px.
// Days and months after today are marked `future` and have no bar.
export const DAILY_H = 56;
const DAILY_MAX_DAYS = 62;
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// Bars { cents, future, ... } with their pixel heights on the shared scale.
function scaleBars(bars) {
  const maxUp = bars.reduce((m, b) => Math.max(m, b.cents), 0);
  const maxDown = bars.reduce((m, b) => Math.max(m, -b.cents), 0);
  const span = maxUp + maxDown;
  const scale = span > 0 ? DAILY_H / span : 0;
  return {
    upPx: Math.round(maxUp * scale),
    downPx: span > 0 ? DAILY_H - Math.round(maxUp * scale) : 0,
    days: bars.map((b) => ({
      ...b,
      pl: b.future || b.cents === 0 ? '' : signed(b.cents),
      sign: signOf(b.cents),
      px: Math.round(Math.abs(b.cents) * scale),
    })),
  };
}

export function stripModel(data, from, to, today) {
  return daysBetween(from, to) < DAILY_MAX_DAYS
    ? { unit: 'day', ...dailyBars(data, from, to, today) }
    : { unit: 'month', ...monthlyBars(data, from, to, today) };
}

// Month labels: every month within one year ('Jan'). Across years they carry the year ('Jan 26')
// and only every 3rd, 6th, 12th, ... month is labelled, so that at most MAX_YEAR_LABELS show.
const MAX_YEAR_LABELS = 6;
const LABEL_STEPS = [1, 3, 6, 12, 24, 60, 120, 240, 600];

export function monthlyBars(data, from, to, today) {
  const index = (ymd) => Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7)) - 1;
  const first = index(from);
  const n = index(to) - first + 1;
  const oneYear = from.slice(0, 4) === to.slice(0, 4);
  const step = oneYear ? 1 : LABEL_STEPS.find((s) => Math.ceil(n / s) <= MAX_YEAR_LABELS) || n;
  const bars = [];
  for (let i = 0; i < n; i++) {
    const at = first + i;
    const year = Math.floor(at / 12);
    const month = MONTHS[at % 12];
    const range = monthRange(`${year}-${String((at % 12) + 1).padStart(2, '0')}`);
    // Only the part of the month inside the range, and not past today.
    const start = range.from < from ? from : range.from;
    const end = [range.to, to, today].sort()[0];
    const future = start > today;
    let label = '';
    if (oneYear) label = month;
    else if (at % step === 0) label = `${month} ${String(year).slice(2)}`;
    bars.push({
      date: range.from,
      name: `${month} ${year}`,
      cents: future ? 0 : periodSummary(data, start, end).plCents,
      future,
      label,
      // Near the right edge of a crowded strip the label ends at its bar, to stay in the card.
      labelEnd: n > 12 && i > n * 0.8,
    });
  }
  return scaleBars(bars);
}

export function dailyBars(data, from, to, today) {
  const n = daysBetween(from, to) + 1;
  const days = [];
  for (let i = 0; i < n; i++) {
    const date = addDays(from, i);
    const future = date > today;
    const cents = future ? 0 : dayPnl(data, date).plCents;
    days.push({ date, cents, future });
  }
  const week = n <= 7;
  return scaleBars(days.map((d) => {
    const day = Number(d.date.slice(8));
    return { ...d, label: week ? WEEKDAY_LETTERS[weekday(d.date)] : day === 1 || day % 7 === 1 ? String(day) : '' };
  }));
}

export function latestTrades(data, n = 6) {
  return ((data && data.trades) || [])
    .filter((t) => t.status === 'closed' && !blank(t.date_sold))
    .sort(compare('date_sold'))
    .slice(0, n)
    .map((t) => {
      const c = blank(t.profit_loss) ? null : toCents(t.profit_loss);
      return {
        id: t.id,
        grade: str(t.grade),
        name: `${nameKey(t)} ${typeLabel(t.type)}`.trim(),
        date: formatDateLong(t.date_sold),
        dateSold: t.date_sold,
        pl: c === null ? '' : signed(c),
        plSign: c === null ? '' : signOf(c),
      };
    });
}

function winRateText(s) {
  if (s.winRate === null) return 'Win rate —';
  const pct = Math.round(s.winRate * 100);
  return `Win rate ${pct}% (${plural(s.wins, 'win', 'wins')}, ${plural(s.losses, 'loss', 'losses')})`;
}

const byGrade = (a, b) => GRADE_ORDER.indexOf(a.key) - GRADE_ORDER.indexOf(b.key);
const same = (k) => k;

// Review sections: this year, then all time.
export function reviewModel(data, today) {
  return reviewScopes(today).map((scope) => {
    const s = reviewStats(data, scope);
    return {
      title: scope.title,
      pl: signed(s.plCents),
      plSign: signOf(s.plCents),
      carry: signed(s.carry.totalCents),
      carrySign: signOf(s.carry.totalCents),
      carryLines: [
        ['Funding', s.carry.fundingCents],
        ['Trading', s.carry.tradingCents],
        ['Not sure', s.carry.notSureCents],
      ].map(([label, c]) => ({ label, value: signed(c), sign: signOf(c) })),
      winRate: winRateText(s),
      wins: s.wins,
      losses: s.losses,
      winPct: s.winRate === null ? '' : `${Math.round(s.winRate * 100)}%`,
      avgWin: s.avgWinCents === null ? '—' : signed(s.avgWinCents),
      avgWinSign: s.avgWinCents === null ? '' : signOf(s.avgWinCents),
      avgLoss: s.avgLossCents === null ? '—' : signed(s.avgLossCents),
      avgLossSign: s.avgLossCents === null ? '' : signOf(s.avgLossCents),
      breakdowns: [
        { title: 'By strategy', rows: breakdownRows(s.byStrategy, same, byCountThenLabel) },
        { title: 'By rule break', rows: breakdownRows(s.byRuleBreak, same, byCountThenLabel) },
        { title: 'By grade', rows: breakdownRows(s.byGrade, same, byGrade) },
        { title: 'By market', rows: breakdownRows(s.byMarket, same, byCountThenLabel) },
      ],
    };
  });
}

// ---- DOM helpers (used by the cards and the Review panel) ----

// Breakdown rows: label, a bar from the left (green profit, red loss), P/L, count. The bar's
// length is data-w: ui/motion.js grows it when its card comes into view; outside a card
// (--w) it is simply drawn.
// countUnder (the phone): "3 trades" under the label instead of a count column.
export function rowList(rows, { countUnder = false } = {}) {
  const ul = el('ul', { className: countUnder ? 'rows' : 'rows dash-rows' });
  const pcts = barPercents(rows);
  rows.forEach((r, i) => {
    const li = el('li', { className: 'row' });
    const track = el('span', { className: 'rt', 'aria-hidden': 'true' });
    const fill = el('i', { className: r.cents < 0 ? 'dn' : 'up' });
    const pct = r.cents ? Math.max(3, pcts[i]) : 0;
    fill.dataset.w = String(pct);
    fill.style.setProperty('--w', `${pct}%`);
    track.append(fill);
    const value = pnlSpan(r.pl, r.plSign);
    value.classList.add('rv');
    const label = el('span', { className: 'rl dash-label' }, r.label);
    li.append(label, track, value);
    if (!countUnder) li.append(el('span', { className: 'dash-count' }, r.count == null ? '' : String(r.count)));
    else if (r.count != null) label.append(el('small', {}, plural(r.count, 'trade', 'trades')));
    ul.append(li);
  });
  return ul;
}

const STRIP_H = 180; // drawn height of the two halves together (the model counts in DAILY_H)

// The bar strip: columns around a zero line, labelled S M T W T F S (week), by date, or by month.
// Each column up to today has a pop-up; the columns are one Tab stop, moved along with the arrows.
export function barStrip(m, ctx) {
  const monthly = m.unit === 'month';
  const nameOf = (d) => d.name || formatDateLong(d.date);
  const named = m.days.filter((d) => d.pl).map((d) => `${nameOf(d)} ${d.pl}`);
  const none = `No profit or loss ${monthly ? 'in any month' : 'on any day'} yet`;
  const strip = el('div', {
    className: `dash-daily plot still${m.days.length > 7 ? ' dash-daily-month' : ''}${m.days.length > 40 ? ' dash-daily-dense' : ''}`,
    role: 'group',
    'aria-label': named.length ? `${monthly ? 'Monthly' : 'Daily'} profit and loss: ${named.join(', ')}` : none,
  });
  const cols = [];
  const k = STRIP_H / DAILY_H;
  m.days.forEach((d, i) => {
    const col = el('span', { className: `dash-day${d.future ? ' dash-day-future' : ''}` });
    const up = el('span', { className: 'dash-day-up' });
    const down = el('span', { className: 'dash-day-down' });
    up.style.height = `${m.upPx * k}px`;
    down.style.height = `${m.downPx * k}px`;
    if (d.px > 0) {
      const bar = el('span', { className: `dash-day-bar bar ${d.cents > 0 ? 'up' : 'dn'}` });
      bar.style.height = `${Math.min(d.px, d.cents > 0 ? m.upPx : m.downPx) * k}px`;
      const [grow, wave] = barDelays(i, m.days.length);
      bar.style.animationDelay = `${grow}ms,${wave}ms`;
      (d.cents > 0 ? up : down).append(bar);
    }
    col.append(up, down, el('span', { className: `dash-day-label${d.labelEnd ? ' dash-day-label-end' : ''}` }, d.label));
    if (!d.future) {
      barTip(col, m.unit, d, ctx);
      cols.push(col);
    }
    strip.append(col);
  });
  roving(cols);
  strip._play = ({ still } = {}) => {
    if (!still) strip.classList.remove('still');
  };
  return strip;
}

function barTip(col, unit, d, ctx) {
  const trades = barTradeCount(ctx.data, unit, d.date, ctx.range.from, ctx.range.to, ctx.today);
  const t = barTipModel({ unit, date: d.date, cents: d.cents, trades }, ctx.today);
  col.setAttribute('role', 'img');
  col.setAttribute('aria-label', [t.when, t.pl, t.count].filter(Boolean).join(' · '));
  keyed(col, `bar:${d.date}`);
  attachTip(col, () => tipLine([t.when, t.pl && pnlSpan(t.pl, t.sign), t.count]));
}

// One Tab stop (the newest column); Left / Right / Home / End move between columns.
function roving(cols) {
  cols.forEach((col, i) => {
    col.tabIndex = i === cols.length - 1 ? 0 : -1;
    col.addEventListener?.('keydown', (e) => {
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: cols.length - 1 }[e.key];
      if (to === undefined || !cols[to]) return;
      e.preventDefault();
      col.tabIndex = -1;
      cols[to].tabIndex = 0;
      cols[to].focus();
    });
  });
}

function latestTip(trade, today) {
  const box = el('div', { className: 'tip-details' });
  for (const [label, value] of latestTipRows(trade, today)) {
    if (label) box.append(el('span', { className: 'tip-label' }, label), el('span', { className: 'tip-num' }, value));
    else box.append(el('span', { className: 'tip-wide' }, value));
  }
  return box;
}

function card(id, title, { side, extra = '' } = {}) {
  return kitCard({ title, side, className: `dash-card dash-${id} lift${extra ? ` ${extra}` : ''}` });
}

// A P/L figure in large type that counts up when its card comes into view.
export function countPnl(cents, className) {
  const figure = pnlSpan(signed(cents), signOf(cents));
  figure.dataset.count = String(fromCents(cents));
  return wrap('p', className, figure);
}

// A count in large type that counts up (kind: int or pct).
function countNumber(n, kind, className) {
  const figure = el('span', {}, kind === 'pct' ? `${n}%` : String(n));
  figure.dataset.count = String(n);
  figure.dataset.kind = kind;
  return wrap('p', className, figure);
}

// A line of text with a bold figure (a string or a node) in it.
function sentence(className, ...parts) {
  const p = el('p', { className });
  p.append(...parts);
  return p;
}

function wrap(tag, className, child) {
  const node = el(tag, { className });
  node.append(child);
  return node;
}

const hint = (text) => el('p', { className: 'hint' }, text);

const DONUT_SIZE = 2 * DONUT_R + 32;

// The ring itself, drawn `px` wide. Each segment's length is data-arc, which ui/motion.js
// grows from nothing when its card comes into view.
export function donutRing(d, px = DONUT_SIZE) {
  const size = DONUT_SIZE;
  const mid = size / 2;
  const svg = svgEl('svg', { width: px, height: px, viewBox: `0 0 ${size} ${size}`, 'aria-hidden': 'true' });
  const ring = (cls, seg) => {
    const node = svgEl('circle', {
      class: cls, cx: mid, cy: mid, r: DONUT_R,
      'stroke-dasharray': `${seg.dash.toFixed(2)} ${d.circumference.toFixed(2)}`,
      'stroke-dashoffset': seg.offset.toFixed(2),
    });
    node.dataset.arc = seg.dash.toFixed(2);
    node.dataset.circ = d.circumference.toFixed(2);
    return node;
  };
  const arcs = svgEl('g', { class: 'donut-arcs' });
  const segments = [['donut-pos', d.long], ['donut-neg', d.short]].filter(([, seg]) => seg.dash > 0);
  // The smaller segment goes on top, so the larger one's round ends never hide it.
  segments.sort((a, b) => b[1].dash - a[1].dash);
  arcs.append(...segments.map(([cls, seg]) => ring(cls, seg)));
  svg.append(svgEl('circle', { class: 'donut-track', cx: mid, cy: mid, r: DONUT_R }), arcs);
  return svg;
}

// Segments that show their side's figures on hover or keyboard focus (mouse devices only).
// sides: { long, short } from periodSides.
function segmentTips(box, svg, d, sides) {
  box.setAttribute('role', 'group');
  svg.removeAttribute('aria-hidden');
  for (const [key, cls] of [['long', 'donut-pos'], ['short', 'donut-neg']]) {
    const ring = svg.querySelector(`circle.${cls}`);
    if (!ring) continue;
    const s = sides[key];
    ring.setAttribute('tabindex', '0');
    ring.setAttribute('role', 'img');
    ring.setAttribute('aria-label', s.text);
    ring.dataset.focus = `donut:${key}`;
    // The pop-up points at the middle of the segment.
    const anchor = () => {
      const r = svg.getBoundingClientRect();
      const angle = ((-d[key].offset + d[key].dash / 2) / d.circumference) * 2 * Math.PI;
      const radius = (r.width / DONUT_SIZE) * DONUT_R;
      const x = r.left + r.width / 2 + radius * Math.sin(angle);
      const y = r.top + r.height / 2 - radius * Math.cos(angle);
      return { left: x, right: x, top: y - 8, bottom: y + 8 };
    };
    attachTip(ring, () => tipLine([s.label, plural(s.count, 'trade', 'trades'), pnlSpan(signed(s.cents), signOf(s.cents))]), { tap: 'none', anchor });
  }
}

// Two-part ring with a figure in the middle; part one is .donut-pos, part two .donut-neg.
export function donut(d, centre, unit, ariaLabel, sides) {
  const box = el('div', { className: 'donut', role: 'img', 'aria-label': ariaLabel });
  const svg = donutRing(d);
  if (sides) segmentTips(box, svg, d, sides);
  const mid2 = el('div', { className: 'donut-centre' });
  const total = el('span', { className: 'donut-total' }, centre);
  const number = /^(\d+)(%?)$/.exec(centre);
  if (number) {
    total.dataset.count = number[1];
    total.dataset.kind = number[2] ? 'pct' : 'int';
  }
  mid2.append(total, el('span', { className: 'donut-unit' }, unit));
  box.append(svg, mid2);
  return box;
}

// The key under a donut: which colour is which, with counts and (optionally) percentages.
export function donutKey(items) {
  const ul = el('ul', { className: 'donut-key' });
  for (const [label, count, pct, cls] of items) {
    const li = el('li');
    li.append(el('span', { className: `donut-swatch ${cls}`, 'aria-hidden': 'true' }), el('span', {}, label), el('span', { className: 'dash-line' }, String(count)));
    if (pct) li.append(el('span', { className: 'dash-count' }, pct));
    ul.append(li);
  }
  return ul;
}

// The ring with its key beside it (under it when the card is narrow).
function donutRow(ring, key) {
  const row = el('div', { className: 'dash-donut-row' });
  row.append(ring, key);
  return row;
}

function isEmpty(ctx) {
  return !hasActivity(periodSummary(ctx.data, ctx.range.from, ctx.range.to));
}

function breakdownCard(id, title, keyOf, labelOf, order) {
  return {
    id,
    render(ctx) {
      const c = card(id, title);
      if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
      else c.append(rowList(breakdownRows(breakdown(ctx.data, ctx.range.from, ctx.range.to, keyOf), labelOf, order)));
      return c;
    },
  };
}

// A breakdown with a fixed set of rows, shown even when a row has no trades.
function fixedCard(id, title, keyOf, keys) {
  return {
    id,
    render(ctx) {
      const c = card(id, title);
      if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
      else c.append(rowList(fixedRows(breakdown(ctx.data, ctx.range.from, ctx.range.to, keyOf), keys)));
      return c;
    },
  };
}

// The sentence with its % and × figures in bold.
export function boldFigures(text) {
  const p = el('p', { className: 'note dash-sentence' });
  // split() with a capturing group puts the figures at the odd places.
  text.split(/(\d+%|\d+\.\d×)/).forEach((part, i) => p.append(i % 2 ? el('b', {}, part) : part));
  return p;
}

const winLossCard = {
  id: 'win-loss',
  render(ctx) {
    const m = winLossModel(ctx.data, ctx.range.from, ctx.range.to);
    const c = card('win-loss', 'Average win vs loss');
    c.append(el('p', { className: 'dash-range' }, ctx.range.label));
    const instead = winLossHint(ctx.data, ctx.range.from, ctx.range.to, ctx.period);
    if (instead) c.append(hint(instead));
    else {
      c.append(rowList(m.rows), rowList(m.bigRows));
      if (m.sentence) c.append(boldFigures(m.sentence));
    }
    return c;
  },
};

// ---- Review cards: all trades, whatever the period ----

function streaksCard(data) {
  const m = streakModel(data);
  const c = card('streaks', 'Streaks', { extra: 'w3' });
  if (m.empty) {
    c.append(hint('No trades yet'));
    return c;
  }
  const tiles = el('div', { className: 'three' });
  for (const [label, value, kind, tone] of [
    ['Longest winning run', m.bestRun, 'int', 'pos'],
    ['Longest losing run', m.worstRun, 'int', 'neg'],
    ['Win rate, all trades', m.winRate, 'pct', ''],
  ]) {
    const tile = el('div');
    tile.append(el('span', {}, label), value === null ? el('p', { className: 'mid' }, '—') : countNumber(value, kind, `mid ${tone}`.trim()));
    tiles.append(tile);
  }
  c.append(
    tiles,
    sentence('sub', 'Now: ', wrap('b', '', pnlSpan(m.now, m.nowSign))),
    el('p', { className: 'dash-range' }, 'All your trades, in the order you closed them'),
  );
  return c;
}

function runningCard(data) {
  const points = runningPnl(data);
  const c = card('running', 'Running P/L', { extra: 'w2' });
  if (points.length) {
    const count = closedInRange(data, null, null).length;
    c.append(
      countPnl(points[points.length - 1].cents, 'mid'),
      sentence('sub', 'Your total after each trade · ', el('b', {}, String(count)), count === 1 ? ' trade' : ' trades'),
    );
  }
  c.append(runningChart(points));
  return c;
}

function monthsCard(data, today) {
  const months = monthlyPnl(data, today);
  const c = card('months', 'P/L by month');
  c.append(el('p', { className: 'sub' }, 'Each month’s total, from the 0 line'), monthBars(months));
  const best = months.reduce((a, b) => (b.cents > (a?.cents ?? 0) ? b : a), null);
  if (best) {
    const name = `${MONTHS[Number(best.ym.slice(5, 7)) - 1]} ${best.ym.slice(0, 4)}`;
    c.append(sentence('note', 'Best month ', wrap('b', '', pnlSpan(`${name} ${signed(best.cents)}`, 'pos'))));
  }
  return c;
}

function reviewLine(label, value, sign, className = 'dash-review-line') {
  const p = el('p', { className });
  p.append(el('span', { className: 'dash-label' }, label), pnlSpan(value, sign));
  return p;
}

// One time span of reviewModel.
function sectionCard(s) {
  const c = kitCard({ title: s.title, className: 'dash-card dash-section' });
  const total = pnlSpan(s.pl, s.plSign);
  c.append(
    wrap('p', 'mid', total),
    reviewLine('of which carry fees', s.carry, s.carrySign),
    ...s.carryLines.map((l) => reviewLine(l.label, l.value, l.sign, 'dash-review-line dash-review-sub')),
  );
  const d = donutModel(s.wins, s.losses);
  if (d) {
    c.append(donutRow(
      donut(d, s.winPct, 'win rate', s.winRate),
      donutKey([['Wins', s.wins, '', 'donut-pos'], ['Losses', s.losses, '', 'donut-neg']]),
    ));
  } else {
    c.append(el('p', { className: 'dash-review-line' }, s.winRate));
  }
  c.append(reviewLine('Average win', s.avgWin, s.avgWinSign), reviewLine('Average loss', s.avgLoss, s.avgLossSign));
  for (const b of s.breakdowns) {
    if (b.rows.length) c.append(el('h3', {}, b.title), rowList(b.rows));
  }
  return c;
}

// The Review grid: Running P/L, P/L by month, Streaks, then each time span.
export function reviewGrid(data, today) {
  const grid = el('div', { className: 'grid dash-grid' });
  const sections = el('div', { className: 'dash-sections' });
  sections.append(...reviewModel(data, today).map(sectionCard));
  grid.append(runningCard(data), monthsCard(data, today), streaksCard(data), sections);
  return grid;
}

// ---- position-size card with Edit groups ----

const closeEdit = { editingGroups: false, groupDraft: null, groupError: '' };

// Size-group index for a trade (on a boundary goes to the upper group); -1 = No size.
export const NO_SIZE = -1;
export function sizeKeyOf(boundaries) {
  return (t) => {
    const size = Number(t.total_size);
    return blank(t.total_size) || !Number.isFinite(size) ? NO_SIZE : groupIndex(size, boundaries);
  };
}

// The size card's rows: groups in size order, No size last, then Shared fees.
export function sizeRows(b, labels) {
  const order = (x, y) => (x.key === NO_SIZE ? 1 : y.key === NO_SIZE ? -1 : x.key - y.key);
  return breakdownRows(b, (k) => (k === NO_SIZE ? 'No size' : labels[k]), order);
}

export function editGroups(ctx) {
  const { state, setState } = ctx;
  const draft = state.groupDraft || [''];
  const box = el('div', { className: 'dash-edit-groups' });
  const list = el('div', { className: 'dash-boundaries' });
  draft.forEach((value, i) => {
    const row = el('div', { className: 'dash-boundary' });
    const input = el('input', { type: 'text', value, 'aria-label': `Boundary ${i + 1}` });
    keyed(input, `boundary:${i}`);
    bindNumberInput(input, { decimals: 0 });
    // Kept in state (not the DOM) so a background re-render does not lose what is typed.
    input.addEventListener('input', () => { draft[i] = input.value; });
    row.append(input);
    if (draft.length > 1) {
      row.append(keyed(button('Remove', 'small', () => {
        const next = draft.filter((_, j) => j !== i);
        focusNext(focusAfterRemove(i, next.length));
        setState({ groupDraft: next, groupError: '' });
      }), `group-remove:${i}`));
    }
    list.append(row);
  });
  box.append(list);
  if (draft.length < MAX_BOUNDARIES) {
    box.append(keyed(button('Add boundary', 'small', () => {
      focusNext(`boundary:${draft.length}`);
      setState({ groupDraft: [...draft, ''], groupError: '' });
    }), 'group-add'));
  }
  box.append(el('p', { className: 'field-error', role: 'alert' }, state.groupError || ''));
  const actions = el('div', { className: 'dash-actions' });
  actions.append(
    keyed(button('Save groups', 'primary', () => {
      const values = draft.map((v) => {
        const n = parseNumber(v);
        return typeof n === 'number' && Number.isInteger(n) ? n : NaN;
      });
      const error = validateBoundaries(values);
      if (error) {
        setState({ groupError: error });
        return;
      }
      if (!ctx.enqueue('config.set', { key: 'size_groups_manual', value: values.join(',') })) return;
      if (!ctx.enqueue('config.set', { key: 'size_groups_mode', value: 'manual' })) return;
      focusNext('group-edit');
      setState(closeEdit);
    }), 'group-save'),
    keyed(button('Cancel', '', () => {
      focusNext('group-edit');
      setState(closeEdit);
    }), 'group-cancel'),
  );
  box.append(actions);
  return box;
}

// "Edit groups" and, with your own groups, "Back to automatic".
export function groupControls(ctx) {
  const g = ctx.groups;
  const controls = el('div', { className: 'dash-actions dash-group-controls' });
  controls.append(keyed(button('Edit groups', 'link', () => {
    focusNext('boundary:0');
    ctx.setState({
      editingGroups: true,
      groupDraft: g.boundaries.length ? g.boundaries.map((x) => formatNumber(x, 0)) : [''],
      groupError: '',
    });
  }), 'group-edit'));
  if (g.mode === 'manual') {
    controls.append(keyed(button('Back to automatic', 'link', () => {
      // Set before the write: saving re-renders at once, and this button then goes away.
      focusNext('group-edit');
      if (!ctx.enqueue('config.set', { key: 'size_groups_mode', value: 'auto' })) takePendingFocus();
    }), 'back-auto'));
  }
  return controls;
}

const sizeCard = {
  id: 'by-size',
  render(ctx) {
    const c = card('by-size', 'By position size');
    const g = ctx.groups;
    if (ctx.state.editingGroups) {
      c.append(editGroups(ctx));
      return c;
    }
    if (g.status !== 'ok') c.append(hint(NEEDS_MORE));
    else if (isEmpty(ctx)) c.append(hint(emptyText(ctx.period)));
    else {
      const b = breakdown(ctx.data, ctx.range.from, ctx.range.to, sizeKeyOf(g.boundaries));
      c.append(rowList(sizeRows(b, g.labels)));
    }
    c.append(groupControls(ctx));
    return c;
  },
};

// ---- the cards, in display order ----

export const CARDS = [
  {
    id: 'open',
    render(ctx) {
      const positions = openPositions(ctx.data, ctx.today);
      if (!positions.length) return null;
      const c = card('open', 'Open positions', { extra: 'w3' });
      const ul = el('ul', { className: 'list' });
      for (const { trade, daysHeld } of positions) {
        const li = el('li');
        li.append(
          sideTag(typeOf(trade)),
          el('span', { className: 'nm' }, openLabel(trade, daysHeld, ctx.today)),
          keyed(button('Open', 'btn sm', () => ctx.navigate(`#/trades/${encodeURIComponent(trade.id)}`)), `open:${trade.id}`),
        );
        ul.append(li);
      }
      c.append(ul);
      return c;
    },
  },
  {
    id: 'pnl',
    render(ctx) {
      const m = pnlCardModel(ctx.data, ctx.range, ctx.period, ctx.today);
      const strip = !m.empty && ctx.period !== 'today' ? stripModel(ctx.data, ctx.range.from, ctx.range.to, ctx.today) : null;
      const side = strip ? `by ${strip.unit}` : undefined;
      const c = card('pnl', 'Profit / loss', { side, extra: 'w2' });
      const ytd = sentence('sub dash-ytd', 'After fees · Year to date ', wrap('b', '', pnlSpan(m.ytd.text, m.ytd.sign)));
      if (m.empty) {
        c.append(hint(m.empty), ytd, el('p', { className: 'dash-range' }, m.range));
        return c;
      }
      c.append(countPnl(m.plCents, 'big'), ytd, el('p', { className: 'dash-range' }, `${m.range} · ${m.carry}`));
      if (strip) c.append(barStrip(strip, ctx));
      return c;
    },
  },
  {
    id: 'latest',
    render(ctx) {
      const c = card('latest', 'Latest trades', { side: 'last 6' });
      const rows = latestTrades(ctx.data, 6);
      if (!rows.length) {
        c.append(hint('No trades yet'));
      } else {
        const ul = el('ul', { className: 'dash-latest-list' });
        for (const r of rows) {
          const trade = ctx.data.trades.find((t) => t.id === r.id);
          const a = keyed(el('a', { href: `#/calendar/${r.dateSold}`, className: 'dash-latest-row' }), `latest:${r.id}`);
          const name = el('span', { className: 'nm dash-label' }, r.name);
          name.append(el('small', {}, r.date));
          a.append(sideTag(typeOf(trade)), name, gradePill(r.grade), wrap('b', '', pnlSpan(r.pl, r.plSign)));
          attachTip(a, () => latestTip(trade, ctx.today), { tap: 'through' });
          const li = el('li');
          li.append(a);
          ul.append(li);
        }
        c.append(ul);
      }
      c.append(wrap('p', 'note dash-footer', keyed(el('a', { href: '#/sheet', className: 'btn link' }, 'Open Sheet'), 'open-sheet')));
      return c;
    },
  },
  {
    id: 'trades',
    render(ctx) {
      const m = countsModel(ctx.data, ctx.range.from, ctx.range.to);
      const c = card('trades', 'Trades');
      if (m.empty) {
        c.append(hint(emptyText(ctx.period)));
        return c;
      }
      const { trades, tradingDays } = periodSummary(ctx.data, ctx.range.from, ctx.range.to);
      const line = sentence('sub', 'on ', el('b', {}, m.days));
      if (tradingDays) line.append(' · about ', el('b', {}, (trades.length / tradingDays).toFixed(1)), ' a day');
      c.append(countNumber(trades.length, 'int', 'big'), line);
      const big = winLossModel(ctx.data, ctx.range.from, ctx.range.to).bigRows;
      if (big.length) {
        const note = el('div', { className: 'note' });
        for (const r of big) note.append(sentence('', `${r.label} `, wrap('b', '', pnlSpan(r.pl, r.plSign))));
        c.append(note);
      }
      return c;
    },
  },
  {
    id: 'long-short',
    render(ctx) {
      const m = countsModel(ctx.data, ctx.range.from, ctx.range.to);
      const c = card('long-short', 'Long / short');
      const d = donutModel(m.long, m.short);
      if (m.empty) c.append(hint(emptyText(ctx.period)));
      else if (!d) c.append(el('p', { className: 'dash-line' }, m.longShort));
      else {
        c.append(donutRow(
          donut(d, String(d.total), d.total === 1 ? 'trade' : 'trades', `${d.long.count} long, ${d.short.count} short, ${m.trades}`,
            hoverCapable() ? periodSides(ctx.data, ctx.range.from, ctx.range.to) : null),
          donutKey([['Long', d.long.count, d.long.pct, 'donut-pos'], ['Short', d.short.count, d.short.pct, 'donut-neg']]),
        ));
      }
      return c;
    },
  },
  breakdownCard('by-type', 'Long against short', (t) => typeLabel(t.type), same, (a, b) => {
    const rank = (k) => (k === 'Long' ? 0 : k === 'Short' ? 1 : 2);
    return rank(a.key) - rank(b.key) || byCountThenLabel(a, b);
  }),
  fixedCard('by-weekday', 'By day of the week', weekdayKey, WEEKDAYS),
  fixedCard('by-held', 'By how long held', heldKey, HELD),
  winLossCard,
  breakdownCard('by-name', 'By name', nameKey, same, byCountThenLabel),
  sizeCard,
  breakdownCard('by-adds', 'By number of adds', addsOf, addsLabel, (a, b) => a.key - b.key),
];
