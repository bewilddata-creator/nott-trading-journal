import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runningChartModel, monthBarsModel, barDelays } from '../../web/js/views/charts.js';

const box = { w: 360, h: 210, pad: { left: 48, right: 8, top: 22, bottom: 40 } };
const pts = (...list) => list.map(([date, v]) => ({ date, cents: v * 100 }));
const segments = (path) => path.match(/[ML]/g).length;

test('running chart: no points is empty', () => {
  assert.equal(runningChartModel([], box).empty, true);
});

test('running chart: x by date, zero line inside the range, no low when the minimum is last', () => {
  const points = pts(['2026-08-01', 0], ['2026-08-02', 100], ['2026-08-05', -300]);
  const m = runningChartModel(points, box);
  assert.equal(m.empty, false);
  assert.match(m.path, /^M/);
  assert.equal(segments(m.path), 3);
  const xy = m.path.split(/[ML]/).slice(1).map((s) => s.trim().split(' ').map(Number));
  assert.equal(xy[0][0], box.pad.left);
  assert.equal(xy[2][0], box.w - box.pad.right);
  assert.equal(xy[1][0], box.pad.left + (box.w - box.pad.left - box.pad.right) / 4);
  assert.ok(m.zeroY > xy[1][1] && m.zeroY < xy[2][1]);
  assert.equal(m.low, null);
  assert.equal(m.now.label, 'now −300.00');
  assert.equal(m.now.x, box.w - box.pad.right);
});

test('running chart: low point labelled when it is below 0 and not the last', () => {
  const m = runningChartModel(pts(['2026-08-01', 0], ['2026-08-02', -300], ['2026-08-03', -100]), box);
  assert.equal(m.low.label, 'low −300.00');
  assert.equal(m.low.y, box.h - box.pad.bottom);
  assert.equal(m.now.label, 'now −100.00');
});

test('running chart: the range includes 0 even when every total is one side of it', () => {
  const up = runningChartModel(pts(['2026-08-01', 50], ['2026-08-02', 90]), box);
  assert.equal(up.zeroY, box.h - box.pad.bottom);
  assert.equal(up.low, null);
  const down = runningChartModel(pts(['2026-08-01', -50], ['2026-08-02', -10]), box);
  assert.equal(down.zeroY, box.pad.top);
});

test('running chart: k tick labels for big steps, plain whole numbers for small ones', () => {
  const big = runningChartModel(pts(['2026-08-01', 0], ['2026-12-01', -3758.96]), box);
  assert.deepEqual(big.yTicks.map((t) => t.label), ['−3k', '−2k', '−1k', '0']);
  const small = runningChartModel(pts(['2026-08-01', -300], ['2026-08-02', 100]), box);
  assert.deepEqual(small.yTicks.map((t) => t.label), ['−300', '−200', '−100', '0', '+100']);
});

test('running chart: month ticks, thinned when the first month has only a few days', () => {
  const m = runningChartModel(pts(['2026-08-10', 1], ['2026-12-29', 2]), box);
  assert.deepEqual(m.xTicks.map((t) => t.label), ['Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  const late = runningChartModel(pts(['2026-08-30', 1], ['2026-12-29', 2]), box);
  assert.deepEqual(late.xTicks.map((t) => t.label), ['Sep', 'Oct', 'Nov', 'Dec']);
  const years = runningChartModel(pts(['2026-11-01', 1], ['2027-02-01', 2]), box);
  assert.deepEqual(years.xTicks.map((t) => t.label), ["Nov '26", "Dec '26", "Jan '27", "Feb '27"]);
});

test('running chart: a single date or all-zero totals give no NaN', () => {
  for (const points of [pts(['2026-08-01', 0], ['2026-08-01', 0]), pts(['2026-08-01', -5])]) {
    assert.doesNotMatch(JSON.stringify(runningChartModel(points, box)), /NaN|null,"y"|"[xy]":null/);
    assert.doesNotMatch(runningChartModel(points, box).path, /NaN/);
  }
});

const months = (...list) => list.map(([ym, v]) => ({ ym, cents: Math.round(v * 100) }));
const barBox = { w: 360, h: 200, pad: { left: 6, right: 6, top: 22, bottom: 22 } };

test('month bars: losses hang from zero, profits rise from it, on one scale', () => {
  const m = monthBarsModel(months(['2026-08', -713.52], ['2026-09', 0], ['2026-10', 100]), barBox);
  assert.equal(m.empty, false);
  const [a, b, c] = m.bars;
  assert.equal(a.sign, 'neg');
  assert.equal(a.y, m.zeroY);
  assert.equal(a.value, '−713.52');
  assert.equal(b.height, 0);
  assert.equal(c.sign, 'pos');
  assert.equal(c.y + c.height, m.zeroY);
  assert.ok(Math.abs(a.height / c.height - 7.1352) < 1e-9);
  assert.deepEqual(m.bars.map((x) => x.label), ['Aug', 'Sep', 'Oct']);
});

test('month bars: year added across a year boundary; empty and all-zero', () => {
  assert.deepEqual(monthBarsModel(months(['2026-12', 1], ['2027-01', -1]), barBox).bars.map((x) => x.label), ["Dec '26", "Jan '27"]);
  assert.equal(monthBarsModel([], barBox).empty, true);
  assert.doesNotMatch(JSON.stringify(monthBarsModel(months(['2026-08', 0], ['2026-09', 0]), barBox)), /NaN|:null/);
});

// Month labels are centred on x, mono, 0.6 of the largest font (15, narrow phones) per character.
const clear = (ticks) => {
  const half = (t) => t.label.length * 4.5;
  ticks.forEach((t, i) => {
    assert.ok(t.x + half(t) <= box.w, `${t.label} fits on the right`);
    if (i) assert.ok(t.x - half(t) >= ticks[i - 1].x + half(ticks[i - 1]), `${ticks[i - 1].label} and ${t.label} overlap`);
  });
};

test('running chart: month labels never overlap, including the one held in from the right edge', () => {
  for (const [first, last] of [['2026-08-01', '2027-01-01'], ['2026-04-01', '2026-12-01'], ['2025-11-03', '2027-02-01']]) {
    const m = runningChartModel(pts([first, 1], [last, 2]), box);
    clear(m.xTicks);
    assert.ok(m.xTicks.length >= 2);
  }
  assert.equal(runningChartModel(pts(['2026-08-01', 1], ['2027-01-01', 2]), box).xTicks.at(-1).label, "Jan '27");
});

test('running chart: low and now carry their own sign', () => {
  const m = runningChartModel(pts(['2026-08-01', -300], ['2026-08-02', 100]), box);
  assert.equal(m.low.sign, 'neg');
  assert.equal(m.now.sign, 'pos');
  assert.equal(runningChartModel(pts(['2026-08-01', 0]), box).now.sign, '');
});

// Does the segment a–b pass through the box? (Liang–Barsky clipping.)
const crossesBox = ([ax, ay], [bx, by], r) => {
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[ax - bx, ax - r.left], [bx - ax, r.right - ax], [ay - by, ay - r.top], [by - ay, r.bottom - ay]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};
// The "now" text at the largest font (15, narrow phones): end-anchored, mono, 0.6 wide per character.
const nowBox = ({ now }) => ({ left: now.labelX - now.label.length * 9, right: now.labelX, top: now.labelY - 12, bottom: now.labelY + 4 });

test('running chart: the now label never sits on the line and stays inside the drawing', () => {
  const shapes = {
    // Ends just above its low, after falling from higher up (the shape of the real data).
    nearLow: pts(['2026-08-01', 0], ['2026-09-01', 400], ['2026-10-01', -1500], ['2026-11-20', -2000], ['2026-12-10', -3758.96], ['2026-12-29', -3577.78]),
    atBottom: pts(['2026-08-01', 0], ['2026-12-29', -900]),
    atTop: pts(['2026-08-01', 0], ['2026-12-29', 900]),
    fallsAtEnd: pts(['2026-08-01', 900], ['2026-12-28', 800], ['2026-12-29', -900]),
    oneDay: pts(['2026-08-01', -5]),
  };
  for (const [name, points] of Object.entries(shapes)) {
    const m = runningChartModel(points, box);
    const r = nowBox(m);
    const xy = m.path.split(/[ML]/).slice(1).map((s) => s.trim().split(' ').map(Number));
    for (let i = 1; i < xy.length; i++) assert.ok(!crossesBox(xy[i - 1], xy[i], r), `${name}: segment ${i} crosses the now label`);
    assert.ok(r.top >= 0 && r.right <= box.w && r.left >= box.pad.left, `${name}: inside the drawing`);
  }
});

test('barDelays: grow then wave, the gap shrinking when there are many bars', () => {
  assert.deepEqual(barDelays(0, 10), [150, 2600]);
  assert.deepEqual(barDelays(2, 10), [150 + 2 * 55, 2600 + 2 * 55 * 1.6]);
  assert.deepEqual(barDelays(1, 100), [159, 2600 + 9 * 1.6]);
});
