// The Review charts: running P/L (a line) and P/L by month (bars from a 0 line).
// The *Model functions are pure geometry in viewBox units (tested); the builders draw them as SVG.
// The builders draw at the box's real width (fit), so text and strokes keep their pixel sizes.
// Each box is a .plot: it draws its final state, and _play({ still: false }) (ui/motion.js, when
// its card comes into view) replays it from the start. Styles are in css/dashboard.css.
import { daysBetween, formatDateLong, MONTHS } from '../dates.js';
import { signed, signOf } from '../ui/pnl.js';
import { el } from '../ui/dom.js';
import { showTip, hideTip, tipOwner, hoverCapable, tipLine } from '../ui/tip.js';
import { runningTip, nearestIndex } from '../ui/tip-text.js';
import { pnlSpan } from '../ui/pnl.js';
import { easeInOut, reducedMotion } from '../ui/motion.js';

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

// When bar i of count springs up, and when the wave reaches it (ms): the more bars, the closer.
export function barDelays(i, count) {
  const gap = Math.min(55, 900 / count);
  return [150 + i * gap, 2600 + i * gap * 1.6];
}

// Draws at `fallback` wide now, then again whenever the box turns out to have another width.
function fit(box, fallback, draw) {
  draw(fallback);
  if (!globalThis.ResizeObserver) return;
  let last = fallback;
  new ResizeObserver(() => {
    const w = Math.round(box.clientWidth);
    if (!w || w === last) return;
    last = w;
    draw(w);
  }).observe(box);
}

const noTrades = () => el('p', { className: 'hint' }, 'No trades yet');

// The chart's box and its SVG; the box carries the text alternative.
function frame(cls, ariaLabel) {
  const box = el('div', { className: `chart-box plot ${cls}`, role: 'img', 'aria-label': ariaLabel });
  const svg = svgEl('svg', { class: 'chart still', width: '100%', 'aria-hidden': 'true' });
  box.append(svg);
  return { box, svg };
}

const text = (x, y, anchor, cls, content) => svgEl('text', { x, y, 'text-anchor': anchor, class: cls }, content);
// A P/L figure, coloured by its sign (plain text colour for 0).
const valueClass = (sign) => `chart-value${sign ? ` chart-${sign}` : ''}`;

const LINE = { w: 360, h: 210, pad: { left: 48, right: 8, top: 22, bottom: 40 } };
const LINE_MAX_H = 280;
const DRAW_MS = 2600;
let charts = 0; // gradient and clip ids are unique on the page

// A glowing dot leads the line across, the shade follows, and the glint starts when it arrives.
// parts: the drawn { path, wipe, head, glint, finish, w }; start: the line's first point.
function drawIn({ path, wipe, head, glint, finish, w }, start, ms) {
  const len = path.getTotalLength();
  glint.style.setProperty('--len', len);
  path.style.strokeDasharray = len;
  path.style.strokeDashoffset = len;
  wipe.setAttribute('width', 0);
  head.style.visibility = '';
  finish.style.opacity = 0;
  glint.classList.remove('go');
  head.setAttribute('cx', start[0]);
  head.setAttribute('cy', start[1]);
  const t0 = performance.now();
  const tick = (now) => {
    if (!path.isConnected) return; // redrawn (finished) or gone
    const k = Math.max(0, Math.min(1, (now - t0) / ms));
    const e = easeInOut(k);
    const at = path.getPointAtLength(len * e);
    path.style.strokeDashoffset = len * (1 - e);
    wipe.setAttribute('width', at.x + 1);
    head.setAttribute('cx', at.x);
    head.setAttribute('cy', at.y);
    if (k < 1) return requestAnimationFrame(tick);
    path.style.strokeDasharray = '';
    wipe.setAttribute('width', w);
    head.style.visibility = 'hidden';
    finish.style.opacity = 1;
    glint.classList.add('go');
  };
  requestAnimationFrame(tick);
}

export function runningChart(points) {
  const { pad } = LINE;
  if (!points.length) return noTrades();
  const last = points[points.length - 1];
  const lowest = Math.min(...points.map((p) => p.cents));
  const { box, svg } = frame('chart-running', `Running P/L from ${formatDateLong(points[0].date)} to ${formatDateLong(last.date)}, now ${signed(last.cents)}, lowest ${signed(lowest)}`);
  const id = ++charts;
  const geo = { w: LINE.w, h: LINE.h, xy: [] };
  const marks = inspect(box, svg, geo, points);
  let parts;

  const draw = (width) => {
    const w = Math.max(260, width);
    const h = Math.round(Math.min(LINE_MAX_H, Math.max(LINE.h, (w * LINE.h) / LINE.w)));
    const m = runningChartModel(points, { w, h, pad });
    Object.assign(geo, { w, h, xy: m.points });
    if (tipOwner() === box) hideTip();
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const stop = (offset, opacity) => svgEl('stop', { offset, 'stop-color': 'var(--blue)', 'stop-opacity': opacity });
    const gradient = svgEl('linearGradient', { id: `shade-${id}`, x1: 0, y1: 0, x2: 0, y2: 1 });
    gradient.append(stop(0, 0.5), stop(1, 0));
    const wipe = svgEl('rect', { x: 0, y: 0, width: w, height: h });
    const clip = svgEl('clipPath', { id: `wipe-${id}` });
    clip.append(wipe);
    const defs = svgEl('defs', {});
    defs.append(gradient, clip);
    svg.replaceChildren(defs);

    const line = (y, cls) => svgEl('line', { x1: pad.left, x2: w - pad.right, y1: y, y2: y, class: cls });
    for (const t of m.yTicks) {
      svg.append(line(t.y, t.label === '0' ? 'zero' : 'gl'), text(pad.left - 8, t.y + 4, 'end', 'ax', t.label));
    }
    for (const t of m.xTicks) svg.append(text(t.x, h - 5, 'middle', 'ax', t.label));

    const floor = h - pad.bottom;
    const [first] = m.points;
    const end = m.points[m.points.length - 1];
    const shade = svgEl('path', {
      d: `${m.path} L${end[0]} ${floor} L${first[0]} ${floor} Z`,
      class: 'shade', fill: `url(#shade-${id})`, 'clip-path': `url(#wipe-${id})`,
    });
    const path = svgEl('path', { d: m.path, class: 'chart-line' });
    const glint = svgEl('path', { d: m.path, class: reducedMotion() ? 'glint' : 'glint go' });
    const head = svgEl('circle', { r: 6.5, class: 'head' });
    head.style.visibility = 'hidden';
    svg.append(shade, path, glint, head);

    // The end dot and the two figures appear when the line has arrived.
    const finish = svgEl('g', { class: 'end' });
    // "low" goes under its point, which is the bottom of the line; "now" goes above the line.
    if (m.low) {
      const anchor = m.low.x < w * 0.35 ? 'start' : m.low.x > w * 0.7 ? 'end' : 'middle';
      finish.append(
        svgEl('circle', { cx: m.low.x, cy: m.low.y, r: 3.5, class: `chart-dot${m.low.sign ? ` chart-${m.low.sign}` : ''}` }),
        text(m.low.x, m.low.y + 17, anchor, valueClass(m.low.sign), m.low.label),
      );
    }
    finish.append(
      svgEl('circle', { cx: m.now.x, cy: m.now.y, r: 5, class: 'pulse' }),
      svgEl('circle', { cx: m.now.x, cy: m.now.y, r: 5, class: 'end-dot' }),
      text(m.now.labelX, m.now.labelY, 'end', valueClass(m.now.sign), m.now.label),
    );
    svg.append(finish, ...marks.nodes);
    parts = { path, wipe, head, glint, finish, w };
    const len = path.getTotalLength?.();
    if (len) glint.style.setProperty('--len', len);
  };
  fit(box, LINE.w, draw);

  box._play = ({ still } = {}) => {
    if (!still && !reducedMotion()) drawIn(parts, geo.xy[0], DRAW_MS);
  };
  return box;
}

// A guide line and dot that snap to the nearest point under the mouse or finger (or the arrow
// keys), with that date's figures in a pop-up. dashboard.css shows them only while the pop-up is open.
// geo: { w, h, xy } as last drawn. Returns { nodes } for each drawing to append.
function inspect(box, svg, geo, points) {
  const { pad } = LINE;
  const guide = svgEl('line', { y1: pad.top, class: 'chart-guide' });
  const dot = svgEl('circle', { r: 5.5, class: 'chart-cursor' });
  const marks = svgEl('g', { class: 'chart-hover' });
  marks.append(guide, dot);
  const drawn = { nodes: [marks] };
  if (!box.addEventListener) return drawn;
  const xs = () => geo.xy.map(([x]) => x);
  let at = points.length - 1;
  const content = () => {
    const t = runningTip(points, at);
    const node = el('div');
    node.append(tipLine([t.date, pnlSpan(t.running, t.runningSign)]), tipLine([pnlSpan(t.day, t.daySign)]));
    return node;
  };
  const show = (i) => {
    at = i;
    const [x, y] = geo.xy[i];
    guide.setAttribute('y2', geo.h - pad.bottom);
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    showTip(box, content(), () => {
      const r = svg.getBoundingClientRect();
      const px = r.left + (x / geo.w) * r.width;
      const py = r.top + (y / geo.h) * r.height;
      return { left: px, right: px, top: py - 8, bottom: py + 8 };
    });
  };
  const under = (e) => {
    const r = svg.getBoundingClientRect();
    return nearestIndex(xs(), ((e.clientX - r.left) / r.width) * geo.w);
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
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: points.length - 1 }[e.key];
    if (to === undefined || to < 0 || to >= points.length) return;
    e.preventDefault();
    show(to);
  });
  return drawn;
}

const BARS = { w: 360, h: 170, pad: { left: 4, right: 4, top: 22, bottom: 22 } };

export function monthBars(months) {
  if (!months.length) return noTrades();
  const { h, pad } = BARS;
  // Each month needs room for its value. With many months the drawing gets wider than the card,
  // which then scrolls (starting at the newest month) instead of shrinking the text.
  const slot = Math.max(...months.map((x) => signed(x.cents).length)) * 7.6 + 2;
  const needed = Math.ceil(months.length * slot) + pad.left + pad.right;
  const labels = monthBarsModel(months, BARS).bars.map((b) => `${b.label} ${b.value}`);
  const { box, svg } = frame('chart-months', `P/L by month: ${labels.join(', ')}`);

  let grown = false;
  const draw = (width) => {
    const w = Math.max(width, needed);
    const m = monthBarsModel(months, { w, h, pad });
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.style.width = w > width ? `${w}px` : '100%';
    svg.classList.toggle('grown', grown);
    svg.replaceChildren(svgEl('line', { x1: pad.left, x2: w - pad.right, y1: m.zeroY, y2: m.zeroY, class: 'zero' }));
    m.bars.forEach((b, i) => {
      const g = svgEl('g', { class: 'chart-month' });
      g.append(svgEl('title', {}, `${b.label} ${b.value}`));
      const centre = b.x + b.width / 2;
      if (b.sign) {
        const width = Math.min(34, b.width);
        const height = Math.max(b.height, 2);
        const [grow, wave] = barDelays(i, m.bars.length);
        const bar = svgEl('rect', {
          x: centre - width / 2, y: b.sign === 'pos' ? m.zeroY - height : m.zeroY, width, height,
          rx: Math.min(6, width / 2, height / 2), class: `bar ${b.sign === 'pos' ? 'up' : 'dn'}`,
        });
        // Once sprung up, a redrawn bar only waves.
        bar.style.animationDelay = grown ? `${wave}ms` : `${grow}ms,${wave}ms`;
        g.append(bar, text(centre, b.sign === 'pos' ? m.zeroY - height - 6 : m.zeroY + height + 15, 'middle', valueClass(b.sign), b.value));
      }
      // The month name sits on the side of the 0 line that its bar leaves free.
      g.append(text(centre, b.sign === 'pos' ? m.zeroY + 16 : m.zeroY - 7, 'middle', 'ax', b.label));
      svg.append(g);
    });
  };
  fit(box, BARS.w, draw);
  // The bars spring up once: a later redraw (a new width) keeps only the wave.
  box._play = ({ still } = {}) => {
    if (still) return;
    grown = true;
    svg.classList.remove('still');
  };
  return box;
}

const HERO = { w: 340, h: 130, right: 12, top: 12, bottom: 8 };
const HERO_MS = 1700;

// The phone's hero line: the running total after each trade ({ y: cents, tip }, at least two),
// evenly spaced, no axes. Drag along it: onRead gets the point under the finger, null on release.
export function heroChart(points, onRead) {
  const lows = points.map((p) => p.y);
  const { box, svg } = frame('chart-hero', `Running P/L after each trade, now ${signed(lows[lows.length - 1])}, lowest ${signed(Math.min(...lows))}`);
  const id = ++charts;
  const lo = Math.min(0, ...lows);
  const hi = Math.max(0, ...lows);
  const room = (hi - lo) * 0.1 || 1;
  let w = HERO.w;
  let xy = [];
  let parts;
  const probe = svgEl('g', { class: 'probe' });
  const rule = svgEl('line', { class: 'zero', y1: 0, y2: HERO.h });
  const dot = svgEl('circle', { r: 7, class: 'chart-cursor' });
  probe.append(rule, dot);

  const draw = (width) => {
    w = Math.max(200, width);
    const { h, right, top, bottom } = HERO;
    const yOf = (c) => round(top + ((h - top - bottom) * (hi + room - c)) / (hi - lo + 2 * room));
    xy = points.map((p, i) => [round((i / (points.length - 1)) * (w - right)), yOf(p.y)]);
    const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    const end = xy[xy.length - 1];
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const stop = (offset, opacity) => svgEl('stop', { offset, 'stop-color': 'var(--blue)', 'stop-opacity': opacity });
    const gradient = svgEl('linearGradient', { id: `shade-${id}`, x1: 0, y1: 0, x2: 0, y2: 1 });
    gradient.append(stop(0, 0.5), stop(1, 0));
    const wipe = svgEl('rect', { x: 0, y: 0, width: w, height: h });
    const clip = svgEl('clipPath', { id: `wipe-${id}` });
    clip.append(wipe);
    const defs = svgEl('defs', {});
    defs.append(gradient, clip);
    svg.replaceChildren(defs);
    if (lo < 0) svg.append(svgEl('line', { x1: 0, x2: w, y1: yOf(0), y2: yOf(0), class: 'zero', 'stroke-dasharray': '3 4' }));
    const shade = svgEl('path', { d: `${d} L${end[0]} ${h} L0 ${h} Z`, class: 'shade', fill: `url(#shade-${id})`, 'clip-path': `url(#wipe-${id})` });
    const path = svgEl('path', { d, class: 'chart-line' });
    const glint = svgEl('path', { d, class: reducedMotion() ? 'glint' : 'glint go' });
    const head = svgEl('circle', { r: 6.5, class: 'head' });
    head.style.visibility = 'hidden';
    const finish = svgEl('g', { class: 'end' });
    finish.append(
      svgEl('circle', { cx: end[0], cy: end[1], r: 5, class: 'pulse' }),
      svgEl('circle', { cx: end[0], cy: end[1], r: 5, class: 'end-dot' }),
    );
    svg.append(shade, path, glint, head, finish, probe);
    parts = { path, wipe, head, glint, finish, w };
    const len = path.getTotalLength?.();
    if (len) glint.style.setProperty('--len', len);
  };
  fit(box, HERO.w, draw);
  box._play = ({ still } = {}) => {
    if (!still && !reducedMotion()) drawIn(parts, xy[0], HERO_MS);
  };

  if (!box.addEventListener) return box;
  const read = (e) => {
    const r = svg.getBoundingClientRect();
    const i = nearestIndex(xy.map(([x]) => x), ((e.clientX - r.left) / r.width) * w);
    const [x, y] = xy[i];
    rule.setAttribute('x1', x);
    rule.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    probe.classList.add('on');
    onRead(points[i]);
  };
  const release = () => {
    probe.classList.remove('on');
    onRead(null);
  };
  box.addEventListener('pointerdown', read);
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.buttons || e.pressure) read(e);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) box.addEventListener(type, release);
  return box;
}
