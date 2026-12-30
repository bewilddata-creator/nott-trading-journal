// The building blocks of the light look: card, sliding switch, chips, tags, pills, bottom sheet
// and toast. Their styles are in css/app.css.
import { el, button } from './dom.js';

const GRADE_TONES = { green: 'g', yellow: 'o', red: 'r' };
const GRADE_LABELS = { green: 'Good', yellow: 'Medium', red: 'Bad' };
const SIDE_TONES = { LONG: 'lg', SHORT: 'sh' };

export const gradePillTone = (grade) => GRADE_TONES[grade] ?? 'n';
export const sideTone = (type) => SIDE_TONES[type] ?? '';

export function card({ title, side, className } = {}) {
  const node = el('article', { className: className ? `card ${className}` : 'card' });
  if (title) {
    const h = el('h2', {}, title);
    if (side) h.append(el('small', {}, side));
    node.append(h);
  }
  return node;
}

export const pill = (text, tone = 'n') => el('span', { className: `pill ${tone}` }, text);

export const gradePill = (grade) => pill(GRADE_LABELS[grade] ?? 'No grade', gradePillTone(grade));

export function sideTag(type) {
  const tone = sideTone(type);
  if (!tone) return el('span', { className: 'tag' });
  const name = tone === 'lg' ? 'Long' : 'Short';
  return el('span', { className: `tag ${tone}`, title: name, 'aria-label': name, role: 'img' }, name[0]);
}

// A row of buttons with one pressed. options: [value, label][] (or plain strings).
// clearable: pressing the pressed button lets it go and picks ''.
function choiceGroup(className, options, value, onPick, label, clearable = false) {
  const group = el('div', { className, role: 'group' });
  if (label) group.setAttribute('aria-label', label);
  const buttons = options.map((option) => {
    const [v, text] = Array.isArray(option) ? option : [option, option];
    const b = button(text, '', () => {
      const clear = clearable && b.getAttribute('aria-pressed') === 'true';
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b && !clear));
      onPick(clear ? '' : v);
    });
    b.setAttribute('aria-pressed', String(v === value));
    return b;
  });
  group.append(...buttons);
  return group;
}

// Puts the sliding thumb under the pressed button. instant: without the slide.
export function placeThumb(group, instant = false) {
  const thumb = group.querySelector('.thumb');
  const on = group.querySelector('button[aria-pressed="true"]');
  if (!thumb) return;
  if (instant) group.classList.add('now');
  thumb.style.width = `${on ? on.offsetWidth : 0}px`;
  thumb.style.transform = `translateX(${on ? on.offsetLeft : 0}px)`;
  if (on?.offsetWidth) group.dataset.placed = '1';
  if (instant) {
    void thumb.offsetWidth; // apply before the slide comes back
    group.classList.remove('now');
  }
}

export function seg(options, value, onPick, { label, wide = false, clearable = false } = {}) {
  const group = choiceGroup(wide ? 'seg wide' : 'seg', options, value, (v) => {
    placeThumb(group);
    onPick(v);
  }, label, clearable);
  group.prepend(el('span', { className: 'thumb', 'aria-hidden': 'true' }));
  // Fires when the group first gets a size (it is not on the page yet) and when it is resized.
  if (globalThis.ResizeObserver) new ResizeObserver(() => placeThumb(group, !group.dataset.placed)).observe(group);
  else globalThis.requestAnimationFrame?.(() => placeThumb(group, true));
  return group;
}

export const chips = (options, value, onPick, { wrap = false, clearable = false } = {}) =>
  choiceGroup(wrap ? 'chips wrap' : 'chips', options, value, onPick, undefined, clearable);

// The bottom sheet: one of them, built on first use.
let sheet = null;
let shade = null;
let isOpen = false;
let opener = null;
let closed = null;

function buildSheet() {
  shade = el('div', { className: 'bshade' });
  shade.onclick = () => closeSheet();
  sheet = el('section', { className: 'bsheet', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 });
  document.addEventListener('keydown', (e) => {
    // A dialog over the sheet takes its own Escape.
    if (e.key === 'Escape' && isOpen && !document.querySelector('dialog[open]')) closeSheet();
  });
  document.body.append(shade, sheet);
}

function behind(inert) {
  const app = document.getElementById('app');
  if (app) app.inert = inert;
}

export function openSheet(nodes, { onClose } = {}) {
  if (!sheet) buildSheet();
  if (isOpen) closed?.();
  else opener = document.activeElement;
  isOpen = true;
  closed = onClose ?? null;
  sheet.replaceChildren(el('div', { className: 'grab', 'aria-hidden': 'true' }), ...[nodes].flat());
  sheet.inert = false;
  behind(true);
  void sheet.offsetWidth; // so the slide up runs the first time too
  sheet.classList.add('on');
  shade.classList.add('on');
  sheet.scrollTop = 0;
  for (const group of sheet.querySelectorAll('.seg')) placeThumb(group, true);
  sheet.focus({ preventScroll: true });
}

export function closeSheet() {
  if (!isOpen) return;
  isOpen = false;
  sheet.classList.remove('on');
  shade.classList.remove('on');
  sheet.inert = true;
  behind(false);
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
  const then = closed;
  closed = null;
  then?.();
}

const TOAST_MS = 2200;
let toastBox = null;
let toastTimer = null;

export function toast(text) {
  if (!toastBox) {
    toastBox = el('div', { id: 'toast', role: 'status' });
    document.body.append(toastBox);
  }
  toastBox.textContent = text;
  void toastBox.offsetWidth;
  toastBox.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), TOAST_MS);
}
