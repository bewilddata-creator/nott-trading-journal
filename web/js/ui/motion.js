// The motion of the light look: cards rise in as they scroll into view, then their numbers count
// up, bars and arcs grow and charts draw themselves. A page plays it when it is opened (or the
// Dashboard period changes); a redraw of the same visit shows the final state at once.
import { parseRoute } from '../router.js';
import { formatSigned, formatNumber } from '../format.js';

const COUNT_MS = 1300;
const STAGGER_MS = 90;
const THRESHOLD = 0.08;
const CIRCUMFERENCE = 2 * Math.PI * 50;

export function visitKey(hash, dash) {
  const { page, id } = parseRoute(hash);
  const parts = [page, id ?? ''];
  if (page === 'dashboard') {
    parts.push(dash.period);
    if (dash.period === 'custom') parts.push(dash.custom?.from, dash.custom?.to);
  }
  return parts.join('|');
}

export const shouldAnimate = (lastKey, key) => lastKey !== key;

const clamp = (k) => Math.max(0, Math.min(1, k));
export const easeOutQuart = (k) => 1 - (1 - k) ** 4;
export const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
export const countValue = (to, k) => (k >= 1 ? to : to * easeOutQuart(clamp(k)));

export const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// How a [data-count] node writes its number: node._format, else by data-kind (int, pct, pl).
function formatterOf(node) {
  if (node._format) return node._format;
  if (node.dataset.kind === 'int') return (v) => formatNumber(Math.round(v), 0);
  if (node.dataset.kind === 'pct') return (v) => `${Math.round(v)}%`;
  return formatSigned;
}

function countUp(node, still) {
  const to = Number(node.dataset.count);
  if (!Number.isFinite(to)) return;
  const format = formatterOf(node);
  const put = (v) => { node.textContent = format(v); };
  if (still) return put(to);
  const t0 = performance.now();
  const tick = (now) => {
    if (!node.isConnected) return;
    const k = (now - t0) / COUNT_MS;
    put(countValue(to, k));
    if (k < 1) requestAnimationFrame(tick);
  };
  put(0);
  requestAnimationFrame(tick);
}

// Fills in a card that has come into view: [data-w] bar widths (%), [data-arc] donut arcs (length,
// of data-circ or the r=50 circle), .plot charts (node._play({ still })) and [data-count] numbers.
export function startCard(card, { still = false } = {}) {
  const bars = [...card.querySelectorAll('[data-w]')];
  const arcs = [...card.querySelectorAll('[data-arc]')];
  if (still) for (const n of [...bars, ...arcs]) n.style.transition = 'none';
  for (const n of bars) n.style.width = `${n.dataset.w}%`;
  for (const n of arcs) n.setAttribute('stroke-dasharray', `${n.dataset.arc} ${n.dataset.circ ?? CIRCUMFERENCE}`);
  if (still) {
    card.getBoundingClientRect(); // apply before the transitions come back
    for (const n of [...bars, ...arcs]) n.style.transition = '';
  }
  for (const plot of card.querySelectorAll('.plot')) plot._play?.({ still });
  for (const n of card.querySelectorAll('[data-count]')) countUp(n, still);
}

let seen = null;
const waiting = new Set(); // cards observed but not yet seen

function observer() {
  seen ??= new IntersectionObserver((entries) => {
    let k = 0;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      waiting.delete(target);
      setTimeout(() => {
        if (target.classList.contains('in')) return; // a redraw already showed it
        target.classList.add('in');
        startCard(target);
      }, k++ * STAGGER_MS);
    }
  }, { threshold: THRESHOLD });
  return seen;
}

// Call once a view's cards are on the page, with the `animate` it was given.
export function watchCards(root, animate) {
  const move = animate && !reducedMotion();
  // Cards a redraw has thrown away are let go.
  for (const card of waiting) {
    if (card.isConnected) continue;
    seen.unobserve(card);
    waiting.delete(card);
  }
  for (const card of root.querySelectorAll('.card')) {
    if (move) {
      observer().observe(card);
      waiting.add(card);
    } else {
      card.classList.add('still', 'in');
      startCard(card, { still: true });
    }
  }
}
