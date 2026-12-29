// The Review charts: running P/L (a line) and P/L by month (bars from a 0 line).
// The *Model functions are pure geometry in viewBox units (tested); the builders draw them as SVG.
// Label sizes are set in app.css by the chart's width, so they stay readable on a phone.
import { daysBetween, formatDateLong, MONTHS } from '../dates.js';
import { signed, signOf } from '../ui/pnl.js';
import { el } from '../ui/dom.js';

const SVG = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

const round = (n) => Math.round(n * 100) / 100;

// A step of 1, 2 or 5 times a power of ten (at least 1.00), giving about four gaps over `span` cents.
function tickStep(span) {
  const raw = Math.max(span / 4, 100);
  const unit = 10 ** Math.floor(Math.log10(raw));
  return unit * [1, 2, 5, 10].find((n) => n * unit >= raw);
}

function tickLabel(cents, step) {
  if (cents === 0) return '0';
  if (step >= 100000) return `${signed(cents / 1000).replace(/\.00$/, '')}k`;
  return signed(cents).replace(/\.00$/, '');
}

const yearSuffix = (ym, crosses) => (crosses ? ` '${ym.slice(2, 4)}` : '');
const monthName = (ym, crosses) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}${yearSuffix(ym, crosses)}`;
const crossesYear = (a, b) => a.slice(0, 4) !== b.slice(0, 4);

// One tick at the start of each month (the first month at the first point); a tick too close
// to the next one is dropped, so a month with only a few days gives way to the full one.
function monthTicks(first, last, xOf) {
  const crosses = crossesYear(first, last);
  const all = [];
  let [y, m] = first.split('-').map(Number);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > last.slice(0, 7)) break;
    all.push({ x: xOf(all.length ? `${ym}-01` : first), label: monthName(ym, crosses) });
    if (m === 12) { y += 1; m = 1; } else m += 1;
  }
  const gap = crosses ? 54 : 30;
  const kept = [];
  for (let i = all.length - 1; i >= 0; i--) {
    if (!kept.length || kept[0].x - all[i].x >= gap) kept.unshift(all[i]);
  }
  return kept;
}

// points: [{date, cents}], oldest first. x is by date, so gaps in time show as gaps.
export function runningChartModel(points, { w, h, pad }) {
  if (!points.length) return { empty: true, path: '', zeroY: 0, yTicks: [], xTicks: [], low: null, now: null };
  const first = points[0].date;
  const last = points[points.length - 1];
  const days = daysBetween(first, last.date);
  const right = w - pad.right;
  const xOf = (date) => round(days > 0 ? pad.left + (daysBetween(first, date) / days) * (right - pad.left) : right);
  const values = points.map((p) => p.cents);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const plot = h - pad.top - pad.bottom;
  // All zero: the line sits in the middle.
  const yOf = (c) => round(max > min ? pad.top + ((max - c) / (max - min)) * plot : pad.top + plot / 2);
  const step = tickStep(max - min);
  const yTicks = [];
  for (let n = Math.ceil(min / step); n * step <= max; n++) {
    yTicks.push({ y: yOf(n * step), label: tickLabel(n * step, step) });
  }
  const mark = (p, word) => ({ x: xOf(p.date), y: yOf(p.cents), label: `${word} ${signed(p.cents)}` });
  const lowest = points.reduce((a, b) => (b.cents < a.cents ? b : a));
  return {
    empty: false,
    path: points.map((p, i) => `${i ? 'L' : 'M'}${xOf(p.date)} ${yOf(p.cents)}`).join(' '),
    zeroY: yOf(0),
    yTicks,
    xTicks: monthTicks(first, last.date, xOf),
    low: lowest.cents < 0 && lowest.cents < last.cents ? mark(lowest, 'low') : null,
    now: mark(last, 'now'),
  };
}

// months: [{ym, cents}]. One equal slot per month; profits and losses share one scale.
export function monthBarsModel(months, { w, h, pad }) {
  if (!months.length) return { empty: true, zeroY: 0, bars: [] };
  const up = Math.max(0, ...months.map((m) => m.cents));
  const down = Math.max(0, ...months.map((m) => -m.cents));
  const plot = h - pad.top - pad.bottom;
  const scale = up + down > 0 ? plot / (up + down) : 0;
  const zeroY = pad.top + (scale ? up * scale : plot / 2);
  const slot = (w - pad.left - pad.right) / months.length;
  const width = Math.min(slot * 0.65, 56);
  const crosses = crossesYear(months[0].ym, months[months.length - 1].ym);
  return {
    empty: false,
    zeroY,
    bars: months.map((m, i) => {
      const height = Math.abs(m.cents) * scale;
      return {
        x: pad.left + slot * i + (slot - width) / 2,
        y: m.cents > 0 ? zeroY - height : zeroY,
        width,
        height,
        sign: signOf(m.cents),
        value: signed(m.cents),
        label: monthName(m.ym, crosses),
      };
    }),
  };
}

const noTrades = () => el('p', { className: 'hint' }, 'No trades yet');

// The chart's box and its SVG; the box carries the text alternative.
function frame(w, h, ariaLabel) {
  const box = el('div', { className: 'chart-box', role: 'img', 'aria-label': ariaLabel });
  const svg = svgEl('svg', { class: 'chart', viewBox: `0 0 ${w} ${h}`, width: '100%', 'aria-hidden': 'true' });
  box.append(svg);
  return { box, svg };
}

const text = (x, y, anchor, cls, content) => svgEl('text', { x, y, 'text-anchor': anchor, class: cls }, content);

const LINE = { w: 360, h: 210, pad: { left: 48, right: 8, top: 22, bottom: 40 } };

export function runningChart(points) {
  const { w, h, pad } = LINE;
  const m = runningChartModel(points, LINE);
  if (m.empty) return noTrades();
  const last = points[points.length - 1];
  const lowest = Math.min(...points.map((p) => p.cents));
  const { box, svg } = frame(w, h, `Running P/L from ${formatDateLong(points[0].date)} to ${formatDateLong(last.date)}, now ${signed(last.cents)}, lowest ${signed(lowest)}`);
  const line = (y, cls) => svgEl('line', { x1: pad.left, x2: w - pad.right, y1: y, y2: y, class: cls });
  for (const t of m.yTicks) {
    svg.append(line(t.y, t.label === '0' ? 'chart-zero' : 'chart-grid'), text(pad.left - 6, t.y + 4, 'end', 'chart-axis', t.label));
  }
  // Kept clear of the right edge.
  for (const t of m.xTicks) svg.append(text(Math.min(t.x, w - 26), h - 5, 'middle', 'chart-axis', t.label));
  svg.append(svgEl('path', { d: m.path, class: 'chart-line' }));
  const dot = (p, cls) => svgEl('circle', { cx: p.x, cy: p.y, r: 3.5, class: cls });
  // "low" goes under its point and "now" over its point; low is never higher than now,
  // so the two labels cannot meet. With no "low" and "now" at the very bottom, the line comes
  // down into it from above, so "now" goes underneath instead.
  if (m.low) {
    const anchor = m.low.x < w * 0.35 ? 'start' : m.low.x > w * 0.7 ? 'end' : 'middle';
    svg.append(dot(m.low, 'chart-dot-low'), text(m.low.x, m.low.y + 17, anchor, 'chart-value', m.low.label));
  }
  const under = !m.low && m.now.y >= h - pad.bottom && m.now.y > m.zeroY;
  svg.append(dot(m.now, 'chart-dot-now'), text(w - 2, m.now.y + (under ? 17 : -9), 'end', 'chart-value', m.now.label));
  return box;
}

const BARS = { w: 360, h: 200, pad: { left: 4, right: 4, top: 22, bottom: 22 } };

export function monthBars(months) {
  if (!months.length) return noTrades();
  const { h, pad } = BARS;
  // Each month needs room for its value. With many months the drawing gets wider than the card,
  // which then scrolls (starting at the newest month) instead of shrinking the text.
  const slot = Math.max(...months.map((x) => signed(x.cents).length)) * 7.6 + 2;
  const w = Math.max(BARS.w, Math.ceil(months.length * slot) + pad.left + pad.right);
  const m = monthBarsModel(months, { w, h, pad });
  const { box, svg } = frame(w, h, `P/L by month: ${m.bars.map((b) => `${b.label} ${b.value}`).join(', ')}`);
  svg.style.minWidth = `${Math.floor(w * 0.8)}px`;
  for (const b of m.bars) {
    const g = svgEl('g', {});
    g.append(svgEl('title', {}, `${b.label} ${b.value}`));
    const centre = b.x + b.width / 2;
    if (b.sign) {
      const height = Math.max(b.height, 1);
      g.append(svgEl('rect', {
        x: b.x, y: b.sign === 'pos' ? m.zeroY - height : m.zeroY, width: b.width, height,
        rx: Math.min(4, height / 2), class: `chart-bar-${b.sign}`,
      }));
      g.append(text(centre, b.sign === 'pos' ? m.zeroY - height - 6 : m.zeroY + height + 15, 'middle', 'chart-value', b.value));
    }
    // The month name sits on the side of the 0 line that its bar leaves free.
    g.append(text(centre, b.sign === 'pos' ? m.zeroY + 16 : m.zeroY - 7, 'middle', 'chart-axis', b.label));
    svg.append(g);
  }
  svg.append(svgEl('line', { x1: pad.left, x2: w - pad.right, y1: m.zeroY, y2: m.zeroY, class: 'chart-zero' }));
  return box;
}
