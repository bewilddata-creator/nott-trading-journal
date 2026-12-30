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
  // Nothing pressed (a cleared grade): the thumb fades where it is.
  if (!on) {
    thumb.style.opacity = '0';
    return;
  }
  // Coming back from that, it appears under its button instead of sliding over.
  const jump = instant || thumb.style.opacity === '0';
  if (jump) group.classList.add('now');
  thumb.style.width = `${on.offsetWidth}px`;
  thumb.style.transform = `translateX(${on.offsetLeft}px)`;
  if (on.offsetWidth) group.dataset.placed = '1';
  if (jump) {
    void thumb.offsetWidth; // apply before the slide comes back
    group.classList.remove('now');
  }
  thumb.style.opacity = '';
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
  // Everything behind the sheet, except a notice: its Reload and Dismiss must stay usable.
  for (const node of document.getElementById('app')?.children ?? []) {
    if (!node.classList.contains('notice')) node.inert = inert;
  }
}

// The dialog is named by the content's heading, else by `label`.
function nameSheet(label) {
  const heading = sheet.querySelector('h2');
  if (heading) {
    heading.id ||= 'bsheet-title';
    sheet.setAttribute('aria-labelledby', heading.id);
    sheet.removeAttribute('aria-label');
  } else {
    sheet.removeAttribute('aria-labelledby');
    sheet.setAttribute('aria-label', label);
  }
}

// Hands over the open sheet's onClose once. Cleared first, so an onClose that opens or closes
// a sheet itself cannot run it again or disturb the new one.
function takeClosed() {
  const then = closed;
  closed = null;
  return then;
}

// onClose({ byRoute }) runs when the sheet closes or is replaced by another.
export function openSheet(nodes, { onClose, label = 'Details' } = {}) {
  if (!sheet) buildSheet();
  if (isOpen) takeClosed()?.({ byRoute: false });
  // Still false if that onClose closed the sheet; its opener then has the focus again.
  if (!isOpen) opener = document.activeElement;
  isOpen = true;
  closed = onClose ?? null;
  sheet.replaceChildren(el('div', { className: 'grab', 'aria-hidden': 'true' }), ...[nodes].flat());
  nameSheet(label);
  sheet.inert = false;
  behind(true);
  void sheet.offsetWidth; // so the slide up runs the first time too
  sheet.classList.add('on');
  shade.classList.add('on');
  sheet.scrollTop = 0;
  for (const group of sheet.querySelectorAll('.seg')) placeThumb(group, true);
  sheet.focus({ preventScroll: true });
}

// byRoute: the page under the sheet is changing (or signing out), not the person closing it.
export function closeSheet({ byRoute = false } = {}) {
  if (!isOpen) return;
  isOpen = false;
  sheet.classList.remove('on');
  shade.classList.remove('on');
  sheet.inert = true;
  behind(false);
  if (!byRoute && opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
  takeClosed()?.({ byRoute });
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
