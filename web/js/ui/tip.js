// The app's one pop-up. With a mouse it shows on hover and keyboard focus; on touch screens a
// tap shows it and a tap elsewhere, a scroll or a second tap hides it. Escape hides it.
// One at a time, never focus-trapping, kept on screen. Callers build the content with el().
import { el } from './dom.js';

export const HOVER_QUERY = '(hover: hover) and (pointer: fine)';

export function hoverCapable() {
  return !!globalThis.matchMedia?.(HOVER_QUERY).matches;
}

const GAP = 6;
const EDGE = 8;

// Where a pop-up of `size` goes for a target at `anchor` (viewport coordinates): centred above,
// below when there is no room above, and always inside the screen.
// viewport: { width, top, bottom } is the band not covered by the header or the bottom menu.
export function placeTip(anchor, size, viewport) {
  const centre = (anchor.left + anchor.right) / 2;
  const left = Math.max(EDGE, Math.min(centre - size.width / 2, viewport.width - EDGE - size.width));
  let top = anchor.top - GAP - size.height;
  if (top < viewport.top + EDGE) {
    top = Math.min(anchor.bottom + GAP, viewport.bottom - EDGE - size.height);
    top = Math.max(top, viewport.top + EDGE);
  }
  return { left: Math.round(left), top: Math.round(top) };
}

let box = null;
let owner = null;
let anchorOf = null;
let watched = false;

export const tipOwner = () => owner;

export function hideTip() {
  if (!owner) return;
  owner.removeAttribute('aria-describedby');
  owner = null;
  anchorOf = null;
  box.remove();
}

function place() {
  const header = document.querySelector('header.topbar')?.getBoundingClientRect();
  const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
  const at = placeTip(anchorOf(), { width: box.offsetWidth, height: box.offsetHeight }, {
    width: document.documentElement.clientWidth,
    top: Math.max(header?.bottom ?? 0, 0),
    bottom: bar?.height ? bar.top : window.innerHeight,
  });
  box.style.left = `${at.left}px`;
  box.style.top = `${at.top}px`;
}

const focusVisible = (node) => {
  try { return node.matches(':focus-visible'); } catch { return true; }
};

function watch() {
  if (watched) return;
  watched = true;
  // pointerdown: iPhone Safari sends no click to the document for taps on plain content.
  document.addEventListener('pointerdown', (e) => {
    if (owner && !owner.contains(e.target) && !box.contains(e.target)) hideTip();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideTip();
  });
  // A scroll that keyboard focus itself caused moves the pop-up along; any other hides it.
  document.addEventListener('scroll', () => {
    if (!owner) return;
    if (hoverCapable() && document.activeElement === owner && focusVisible(owner)) place();
    else hideTip();
  }, { capture: true, passive: true });
  window.addEventListener('resize', hideTip);
  window.addEventListener('hashchange', hideTip);
}

// Shows `content` (a node) for `target`. anchor: () => viewport rect, by default the target's.
export function showTip(target, content, anchor) {
  watch();
  if (owner && owner !== target) hideTip();
  if (!box) {
    box = el('div', { className: 'tip', role: 'tooltip' });
    box.id = 'tip';
    box.addEventListener('click', hideTip);
  }
  owner = target;
  anchorOf = anchor || (() => target.getBoundingClientRect());
  box.replaceChildren(content);
  // Measured from the corner, so the text does not wrap against the screen edge.
  box.style.left = '0px';
  box.style.top = '0px';
  document.body.append(box);
  target.setAttribute('aria-describedby', box.id);
  place();
}

// content: () => node. tap (touch screens): 'toggle'; 'through' (first tap shows, the next one
// does what the target does); 'none' (no pop-up on touch).
export function attachTip(target, content, { tap = 'toggle', anchor } = {}) {
  if (!target.addEventListener) return;
  const show = () => showTip(target, content(), anchor);
  const leave = () => {
    if (owner === target && hoverCapable()) hideTip();
  };
  target.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'touch' && hoverCapable()) show();
  });
  target.addEventListener('pointerleave', leave);
  target.addEventListener('focus', () => {
    if (hoverCapable() && focusVisible(target)) show();
  });
  target.addEventListener('blur', leave);
  target.addEventListener('click', (e) => {
    if (hoverCapable() || tap === 'none') return;
    e.stopPropagation();
    if (owner !== target) {
      if (tap === 'through') e.preventDefault();
      show();
    } else {
      hideTip();
    }
  });
}

// A pop-up line: parts are strings or nodes, joined with ' · '.
export function tipLine(parts, className = 'tip-line') {
  const p = el('div', { className });
  parts.filter(Boolean).forEach((part, i) => {
    if (i) p.append(' · ');
    p.append(part);
  });
  return p;
}
