// The Review charts: running P/L (a line) and P/L by month (bars from a 0 line).
// The *Model functions are pure geometry in viewBox units (tested); the builders draw them as SVG.
// Label sizes are set in app.css by the chart's width, so they stay readable on a phone.
import { daysBetween, formatDateLong, MONTHS } from '../dates.js';
import { signed, signOf } from '../ui/pnl.js';
import { el } from '../ui/dom.js';
import { showTip, hideTip, tipOwner, hoverCapable, tipLine } from '../ui/tip.js';
import { runningTip, nearestIndex } from '../ui/tip-text.js';
import { pnlSpan } from '../ui/pnl.js';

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

// The "now" label ends at the drawing's right edge. Its baseline goes above the highest part of
// the line under the label, so the text never crosses it. Sized for the largest font (15).
const NOW_CHAR = 9;
const NOW_GAP = 8;
function nowLabelAt(xy, label, w) {
  const labelX = w - 2;
  const left = labelX - label.length * NOW_CHAR;
  let top = xy[xy.length - 1][1];
  for (let i = 0; i < xy.length; i++) {
    const [x, y] = xy[i];
    if (x < left) continue;
    top = Math.min(top, y);
    // The segment coming in from outside the label: where it crosses the label's left edge.
    if (i && xy[i - 1][0] < left) {
      const [px, py] = xy[i - 1];
      top = Math.min(top, py + ((left - px) / (x - px)) * (y - py));
    }
  }
  return { labelX, labelY: round(top - NOW_GAP) };
}

// Half a month label's width at the largest font the line chart uses (15, on narrow phones).
const halfLabel = (label) => label.length * 4.5;

// One tick at the start of each month (the first month at the first point), held inside the
// right edge. A tick that would touch the next one is dropped, so a month with only a few days
// gives way to the full one.
function monthTicks(first, last, xOf, w) {
  const crosses = crossesYear(first, last);
  const all = [];
  let [y, m] = first.split('-').map(Number);
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    if (ym > last.slice(0, 7)) break;
    const label = monthName(ym, crosses);
    all.push({ x: Math.min(xOf(all.length ? `${ym}-01` : first), w - halfLabel(label) - 1), label });
    if (m === 12) { y += 1; m = 1; } else m += 1;
  }
  const kept = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const room = kept.length && kept[0].x - all[i].x - halfLabel(kept[0].label) - halfLabel(all[i].label);
    if (!kept.length || room >= 4) kept.unshift(all[i]);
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
  const mark = (p, word) => ({ x: xOf(p.date), y: yOf(p.cents), sign: signOf(p.cents), label: `${word} ${signed(p.cents)}` });
  const lowest = points.reduce((a, b) => (b.cents < a.cents ? b : a));
  const xy = points.map((p) => [xOf(p.date), yOf(p.cents)]);
  const now = mark(last, 'now');
  return {
    empty: false,
    points: xy,
    path: xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' '),
    zeroY: yOf(0),
    yTicks,
    xTicks: monthTicks(first, last.date, xOf, w),
    low: lowest.cents < 0 && lowest.cents < last.cents ? mark(lowest, 'low') : null,
    now: { ...now, ...nowLabelAt(xy, now.label, w) },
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
// A P/L figure, coloured by its sign (plain text colour for 0).
const valueClass = (sign) => `chart-value${sign ? ` chart-${sign}` : ''}`;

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
  for (const t of m.xTicks) svg.append(text(t.x, h - 5, 'middle', 'chart-axis', t.label));
  svg.append(svgEl('path', { d: m.path, class: 'chart-line' }));
  const dot = (p) => svgEl('circle', { cx: p.x, cy: p.y, r: 3.5, class: `chart-dot${p.sign ? ` chart-${p.sign}` : ''}` });
  // "low" goes under its point, which is the bottom of the line; "now" goes above the line.
  if (m.low) {
    const anchor = m.low.x < w * 0.35 ? 'start' : m.low.x > w * 0.7 ? 'end' : 'middle';
    svg.append(dot(m.low), text(m.low.x, m.low.y + 17, anchor, valueClass(m.low.sign), m.low.label));
  }
  svg.append(dot(m.now), text(m.now.labelX, m.now.labelY, 'end', valueClass(m.now.sign), m.now.label));
  inspect(box, svg, m.points, points);
  return box;
}

// A guide line and dot that snap to the nearest point under the mouse or finger (or the arrow
// keys), with that date's figures in a pop-up. app.css shows them only while the pop-up is open.
function inspect(box, svg, xy, points) {
  if (!box.addEventListener) return;
  const { w, h, pad } = LINE;
  const guide = svgEl('line', { y1: pad.top, y2: h - pad.bottom, class: 'chart-guide' });
  const dot = svgEl('circle', { r: 4.5, class: 'chart-cursor' });
  const marks = svgEl('g', { class: 'chart-hover' });
  marks.append(guide, dot);
  svg.append(marks);
  const xs = xy.map(([x]) => x);
  let at = xs.length - 1;
  const content = () => {
    const t = runningTip(points, at);
    const node = el('div');
    node.append(tipLine([t.date, pnlSpan(t.running, t.runningSign)]), tipLine([pnlSpan(t.day, t.daySign)]));
    return node;
  };
  const show = (i) => {
    at = i;
    const [x, y] = xy[i];
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    showTip(box, content(), () => {
      const r = svg.getBoundingClientRect();
      const px = r.left + (x / w) * r.width;
      const py = r.top + (y / h) * r.height;
      return { left: px, right: px, top: py - 8, bottom: py + 8 };
    });
  };
  const under = (e) => {
    const r = svg.getBoundingClientRect();
    return nearestIndex(xs, ((e.clientX - r.left) / r.width) * w);
  };
  const close = () => {
    if (tipOwner() === box) hideTip();
  };
  box.tabIndex = 0;
  let pressed = false;
  // Mouse: shows on press. Touch: shows when the finger lifts (a page scroll that starts on the
  // chart cancels the pointer, so it never flashes); a tap on the point already shown closes it;
  // a sideways drag moves along the line.
  let dragged = false;
  box.addEventListener('pointerdown', (e) => {
    pressed = true;
    dragged = false;
    if (hoverCapable()) show(under(e));
  });
  box.addEventListener('pointermove', (e) => {
    if (hoverCapable()) show(under(e));
    else if (pressed && under(e) !== at) {
      dragged = true;
      show(under(e));
    }
  });
  box.addEventListener('pointerup', (e) => {
    if (pressed && !hoverCapable() && !dragged) {
      const i = under(e);
      if (tipOwner() === box && i === at) hideTip();
      else show(i);
    }
    pressed = false;
  });
  box.addEventListener('pointercancel', () => { pressed = false; });
  box.addEventListener('pointerleave', () => {
    if (hoverCapable()) close();
  });
  box.addEventListener('focus', () => {
    if (hoverCapable() && box.matches(':focus-visible')) show(at);
  });
  box.addEventListener('blur', () => {
    if (hoverCapable()) close();
  });
  box.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: xs.length - 1 }[e.key];
    if (to === undefined || to < 0 || to >= xs.length) return;
    e.preventDefault();
    show(to);
  });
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
  // app.css turns this into a minimum width that keeps the text at 10px or more.
  svg.classList.add('chart-months');
  svg.style.setProperty('--chart-w', w);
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
      g.append(text(centre, b.sign === 'pos' ? m.zeroY - height - 6 : m.zeroY + height + 15, 'middle', valueClass(b.sign), b.value));
    }
    // The month name sits on the side of the 0 line that its bar leaves free.
    g.append(text(centre, b.sign === 'pos' ? m.zeroY + 16 : m.zeroY - 7, 'middle', 'chart-axis', b.label));
    svg.append(g);
  }
  svg.append(svgEl('line', { x1: pad.left, x2: w - pad.right, y1: m.zeroY, y2: m.zeroY, class: 'chart-zero' }));
  return box;
}
