// Settings page: the lists (markets, names, strategies) as cards of chips, the laptop's Coins
// switch and the Account card. A chip opens its editor: a pop-over on the laptop, the bottom
// sheet on the phone.
// Changes wait in `st.pending` (queue items, in order) and show as a preview until Save sends
// them all, or Cancel drops them. The cards are rebuilt from data.lists plus the pending items on
// every render. What the user is typing (an open rename, the Add inputs) lives in `st`, not in
// the DOM, and focus and caret are put back after a rebuild. The editor is not rebuilt at all,
// only brought up to date, so a background refresh never interrupts typing a new name.
import { listGroups, moveTarget, moveTargets, validateRename, changedKeys, changedKey, pendingLabel } from '../settings/model.js';
import { applyItems } from '../store.js';
import { isActiveRow } from '../trades/model.js';
import { showNotice } from '../ui/notice.js';
import { el, button } from '../ui/dom.js';
import { card, openSheet, closeSheet } from '../ui/kit.js';
import { watchCards } from '../ui/motion.js';
import { isPhone } from '../ui/layout.js';
import { setTrail, trailOn } from '../ui/coins.js';
import { writeTrailPref } from '../fortune/model.js';
import { accountCard } from './account-card.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const HINT = 'Hidden values leave the dropdowns. Trades that already use them keep them. '
  + 'Renaming changes the dropdowns only; trades already logged keep the old name.';
const TEXT_MAX = 60;
const SAVED_MS = 2500;

let ctx = null;
let page = null; // the page's box in <main>: the cards, and the laptop's pop-over beside them
let content = null; // the part rebuilt on every render
// The editor's nodes, while st.editor is set.
let ui = null;
// rename: { list, value, text, error } | null. adds: { [groupKey]: { text, error, open } }.
// editor: { list, value, phone } | null, the open chip. pending: unsaved queue items. saved: show "Saved" in the bar for a moment.
const st = { rename: null, adds: {}, editor: null, pending: [], saved: false };
let savedTimer = null;
let listening = false;

export function renderSettings(root, opts) {
  ctx = opts;
  if (!listening) {
    listening = true;
    // Closing or reloading the page with unsaved changes: the browser asks first.
    window.addEventListener('beforeunload', (e) => {
      if (!settingsPending()) return;
      e.preventDefault();
      e.returnValue = '';
    });
    watchPopover();
  }
  if (!page || page.parentNode !== root) {
    // A fresh visit: a pop-over left open went with the page that held it.
    if (st.editor && !st.editor.phone) editorClosed(st.editor);
    page = el('div', { className: 'settings-page' });
    content = el('div', { className: 'settings-content' });
    page.append(content);
    root.replaceChildren(page);
  }
  render(opts.animate);
  // Turned or resized across the two layouts: the editor moves to the other kind.
  if (st.editor && st.editor.phone !== isPhone()) {
    const { list, value } = st.editor;
    closeEditor();
    openEditor({ list, value });
  }
  // A Save that found a bad name shows it, also after the leave pop-up brought us back.
  if (st.rename?.error && !st.editor) {
    openEditor(st.rename);
    ui?.input.focus();
  }
}

// Lists as they will be once the pending changes are saved.
const lists = () => applyItems({ lists: ctx.data.lists || [] }, st.pending).lists || [];

// An open rename with new text counts as a change too.
const renameTyped = () => !!st.rename && st.rename.text.trim() !== st.rename.value;
const pendingCount = () => st.pending.length + (renameTyped() ? 1 : 0);

// True while there are changes Save has not sent.
export function settingsPending() {
  return !!ctx && pendingCount() > 0;
}

// Send every pending change, in order. False (nothing lost) if a rename is invalid or the
// device could not store a change.
export function saveSettings() {
  if (!ctx) return true;
  if (st.rename && !commitRename()) return false;
  const items = st.pending;
  // Cleared first: each save re-renders at once from data that already includes it.
  st.pending = [];
  for (let i = 0; i < items.length; i++) {
    if (!enqueue(items[i].action, items[i].payload)) {
      st.pending = items.slice(i);
      render();
      return false;
    }
  }
  if (items.length) {
    st.saved = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { st.saved = false; render(); }, SAVED_MS);
  }
  render();
  return true;
}

// Drop every pending change and any open rename or half-typed Add.
export function discardSettings() {
  closeEditor();
  st.pending = [];
  st.rename = null;
  st.adds = {};
  st.saved = false;
  if (page?.isConnected) render();
}

function render(animate = false) {
  // Signed out or on another page: nothing to draw into.
  if (!page?.isConnected) return;
  const focus = captureFocus();
  const rows = lists();
  const g = listGroups(rows);
  // A rename whose row is gone (renamed or removed elsewhere) closes.
  if (st.rename && !findRow(rows, st.rename)) st.rename = null;
  changed = changedKeys(st.pending);
  if (renameTyped()) changed.add(changedKey(st.rename.list, st.rename.value));

  const phone = isPhone();
  const hello = el('div', { className: 'hello' });
  const words = el('div');
  if (!phone) words.append(el('h1', {}, 'Settings'));
  words.append(el('p', {}, HINT));
  hello.append(words);

  const grid = el('div', { className: 'grid' });
  grid.append(
    listCard('Markets', g.markets, chipRow(g.markets, { key: 'market', list: 'market' })),
    listCard('Names', g.namesByMarket.flatMap((m) => m.rows), ...nameGroups(g.namesByMarket, g.markets)),
    listCard('Strategies', g.strategies, chipRow(g.strategies, { key: 'strategy', list: 'strategy' })),
  );
  if (!phone) grid.append(displayCard());
  const account = accountCard();
  if (!phone) account.classList.add('w2');
  grid.append(account);

  content.replaceChildren(hello, grid, saveBar());
  watchCards(content, animate);
  restoreFocus(focus);
  syncEditor();
}

let changed = new Set();

const findRow = (rows, item) => rows.find(
  (r) => r && r.list === item.list && String(r.value ?? '').trim() === item.value);

// ---- save bar ----

function saveBar() {
  const n = pendingCount();
  const bar = el('div', { className: 'savebar settings-bar' + (n ? ' has-changes' : '') });
  const status = el('span', { className: 'savebar-text', role: 'status' },
    n ? pendingLabel(n) : st.saved ? 'Saved' : 'No unsaved changes');
  const save = focusKey(button('Save', 'btn pri sm', () => saveSettings()), 'bar-save');
  const cancel = focusKey(button('Cancel', 'btn sm', () => discardSettings()), 'bar-cancel');
  save.disabled = cancel.disabled = n === 0;
  bar.append(status, cancel, save);
  return bar;
}

// ---- focus across rebuilds ----

function captureFocus() {
  const a = document.activeElement;
  if (!a || !content.contains(a) || !a.dataset.focus) return null;
  const caret = typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  return { key: a.dataset.focus, caret };
}

const keyed = (key) => [...content.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === key);

function restoreFocus(focus) {
  if (!focus) return;
  const target = keyed(focus.key);
  if (!target || target.disabled) return;
  target.focus({ preventScroll: true });
  if (focus.caret && typeof target.setSelectionRange === 'function') {
    try { target.setSelectionRange(focus.caret[0], focus.caret[1]); } catch { /* not a text input */ }
  }
}

function focusKey(node, key) {
  node.dataset.focus = key;
  return node;
}

// ---- queue ----

// Hold a change until Save.
function stage(action, payload) {
  st.pending.push({ action, payload });
  st.saved = false;
  render();
}

// Queue a write; false (with a notice) if the device could not store it.
function enqueue(action, payload) {
  const { store, save } = ctx;
  const before = store.queue().length;
  save(action, payload).catch(() => {});
  if (store.queue().length > before) return true;
  showNotice(STORE_FAILED);
  return false;
}

// ---- cards and chips ----

function listCard(title, rows, ...body) {
  const hidden = rows.filter((r) => !isActiveRow(r)).length;
  const side = `${rows.length - hidden} shown${hidden ? ` · ${hidden} hidden` : ''}`;
  const node = card({ title, side });
  node.append(...body);
  return node;
}

function nameGroups(subs, marketRows) {
  const markets = new Set(marketRows.map((m) => m.value.toLowerCase()));
  return subs.map(({ market, rows }) => {
    const sub = el('div', { className: 'settings-sub' });
    // Names can be added only under a listed market (the backend needs a parent).
    const add = markets.has(market.toLowerCase())
      ? { key: `instrument:${market}`, list: 'instrument', parent: market, label: `Add a name under ${market}` }
      : null;
    sub.append(el('h3', {}, market || '(no market)'), chipRow(rows, add));
    return sub;
  });
}

// The chips of one group, its "+ Add" chip and, once that is pressed, the add box.
function chipRow(rows, add) {
  const wrap = el('div', { className: 'set-chips' });
  for (const r of rows) wrap.append(chip(r));
  if (!add) return wrap;
  const state = st.adds[add.key] || (st.adds[add.key] = { text: '', error: '', open: false });
  const toggle = focusKey(button('+ Add', 'set-chip set-add', () => showAdd(add.key, !state.open)), `plus:${add.key}`);
  toggle.setAttribute('aria-label', add.label || `Add to ${add.list === 'market' ? 'Markets' : 'Strategies'}`);
  toggle.setAttribute('aria-expanded', String(state.open));
  wrap.append(toggle);
  if (!state.open) return wrap;
  const box = el('div', { className: 'set-group' });
  box.append(wrap, addBox(add));
  return box;
}

function showAdd(key, open) {
  st.adds[key].open = open;
  st.adds[key].error = '';
  render();
  keyed(open ? `add-input:${key}` : `plus:${key}`)?.focus();
}

function chip(r) {
  const shown = isActiveRow(r);
  const id = `${r.list}:${r.value}`;
  const open = st.editor?.list === r.list && st.editor.value === r.value;
  const node = focusKey(button(r.value, 'set-chip', () => {
    if (st.editor?.list === r.list && st.editor.value === r.value) closeEditor(true);
    else openEditor(r);
  }), `chip:${id}`);
  if (!shown) {
    node.classList.add('is-hidden');
    node.append(el('span', { className: 'settings-flag' }, ' (hidden)'));
  }
  if (changed.has(changedKey(r.list, r.value))) {
    node.classList.add('is-changed');
    node.append(el('span', { className: 'settings-flag settings-unsaved' }, ' (unsaved)'));
  }
  node.setAttribute('aria-haspopup', 'dialog');
  node.setAttribute('aria-expanded', String(open));
  return node;
}

// ---- display (laptop only) ----

function displayCard() {
  const node = card({ title: 'Display' });
  const toggle = focusKey(button('', 'switch', () => {
    const on = !trailOn();
    writeTrailPref(localStorage, on);
    setTrail(on);
    toggle.setAttribute('aria-checked', String(on));
  }), 'coins');
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(trailOn()));
  const track = el('span', { className: 'track', 'aria-hidden': 'true' });
  track.append(el('span', { className: 'knob' }));
  toggle.append(track, el('span', {}, 'Coins follow the cursor'));
  node.append(toggle);
  return node;
}

// ---- editor ----
// One chip's actions. Built when it opens and only brought up to date after that, so the rename
// input is never replaced while somebody types in it.

function buildEditor() {
  const box = el('div', { className: 'set-editor' });
  const title = el('h2');
  const rename = button('Rename', 'btn sm', () => openRename(st.editor));
  const input = el('input', { type: 'text', maxLength: 200 });
  const err = el('p', { className: 'field-error' });
  err.id = 'settings-err';
  input.setAttribute('aria-describedby', err.id);
  input.addEventListener('input', () => {
    const r = st.rename;
    if (!r) return;
    const wasTyped = renameTyped();
    r.text = input.value;
    if (r.error) r.error = validateRename(lists(), r.list, r.value, input.value);
    // The bar's count and the chip's mark include typed rename text.
    if (wasTyped !== renameTyped()) render();
    else if (r.error !== err.textContent) syncEditor();
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); doneRename(); }
    // Escape drops the typed name and stays in the editor.
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelRename(); }
  });
  const renaming = el('div', { className: 'settings-rename' });
  renaming.append(input, button('Done', 'btn sm pri', doneRename), err);
  const active = button('', 'btn sm', () => {
    const r = findRow(lists(), st.editor);
    if (r) stage('list.update', { list: st.editor.list, value: st.editor.value, active: !isActiveRow(r) });
  });
  const earlier = button('← Move earlier', 'btn sm', () => move(-1));
  const later = button('Move later →', 'btn sm', () => move(1));
  const actions = el('div', { className: 'set-actions' });
  actions.append(rename, active, earlier, later);
  box.append(title, renaming, actions);
  return { box, title, rename, renaming, input, err, actions, active, earlier, later };
}

function move(dir) {
  const { list, value } = st.editor;
  const sort = moveTarget(lists(), list, value, dir);
  if (sort === null) return;
  stage('list.update', { list, value, sort });
  // At the end of the group the button goes off; keep the keyboard in the editor.
  const [used, other] = dir < 0 ? [ui.earlier, ui.later] : [ui.later, ui.earlier];
  if (used.disabled) (other.disabled ? ui.active : other).focus();
}

function syncEditor() {
  if (!st.editor || !ui) return;
  const rows = lists();
  const row = findRow(rows, st.editor);
  if (!row) return closeEditor();
  const { list, value } = st.editor;
  const g = listGroups(rows);
  const groups = [g.markets, g.strategies, ...g.namesByMarket.map((m) => m.rows)];
  const group = groups.find((rs) => rs.some((r) => r.list === list && r.value === value)) || [];
  const can = moveTargets(group.map((r) => r.value), value);
  const shown = isActiveRow(row);

  ui.title.textContent = value;
  if (!shown) ui.title.append(el('span', { className: 'settings-flag' }, ' (hidden)'));
  if (changed.has(changedKey(list, value))) {
    ui.title.append(el('span', { className: 'settings-flag settings-unsaved' }, ' (unsaved)'));
  }
  const renaming = st.rename?.list === list && st.rename.value === value;
  ui.renaming.hidden = !renaming;
  ui.actions.hidden = renaming;
  if (renaming) {
    if (ui.input.value !== st.rename.text) ui.input.value = st.rename.text;
    ui.input.setAttribute('aria-label', `New name for ${value}`);
    ui.input.setAttribute('aria-invalid', String(!!st.rename.error));
    ui.err.textContent = st.rename.error;
  }
  ui.active.textContent = shown ? 'Hide' : 'Show';
  ui.earlier.disabled = !can.earlier;
  ui.later.disabled = !can.later;
  place();
}

function openEditor({ list, value }) {
  closeEditor();
  const editor = { list, value, phone: isPhone() };
  st.editor = editor;
  ui = buildEditor();
  render(); // marks the chip as open, and fills the editor
  if (editor.phone) {
    openSheet(ui.box, {
      onClose: ({ byRoute }) => {
        // Closed because the window crossed to the laptop layout: renderSettings moves the editor.
        if (byRoute && editor.phone !== isPhone()) return;
        editorClosed(editor, { byRoute, refocus: !byRoute });
      },
    });
    return;
  }
  const pop = el('div', { className: 'set-pop', role: 'dialog', tabIndex: -1 });
  ui.title.id = 'set-pop-title';
  pop.setAttribute('aria-labelledby', ui.title.id);
  pop.append(ui.box);
  ui.pop = pop;
  // Tabbing out of the pop-over closes it. (A click elsewhere is watchPopover's.)
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    setTimeout(() => {
      if (ui?.pop !== pop || pop.contains(document.activeElement)) return;
      closeEditor(document.activeElement === document.body);
    });
  });
  page.append(pop);
  place();
  pop.scrollIntoView?.({ block: 'nearest' });
  (ui.actions.hidden ? ui.input : ui.rename).focus({ preventScroll: true });
}

// Dismisses the editor. Staged changes stay; so does a name typed but not yet Done.
// refocus: put focus back on the chip.
function closeEditor(refocus = false) {
  const editor = st.editor;
  if (!editor) return;
  if (editor.phone) closeSheet(); // runs editorClosed; already closed after a layout switch
  // No-op once editorClosed has run.
  editorClosed(editor, { refocus });
}

function editorClosed(editor, { byRoute = false, refocus = false } = {}) {
  if (st.editor !== editor) return;
  st.editor = null;
  ui?.pop?.remove();
  ui = null;
  // Nothing typed: there is nothing to keep. An error stays only until it has been seen.
  if (st.rename && !renameTyped()) st.rename = null;
  else if (st.rename && !byRoute) st.rename.error = '';
  const node = content && keyed(`chip:${editor.list}:${editor.value}`);
  node?.setAttribute('aria-expanded', 'false');
  if (refocus) node?.focus({ preventScroll: true });
}

// The pop-over sits under its chip, kept inside the page's width.
function place() {
  const pop = ui?.pop;
  if (!pop?.isConnected) return;
  const node = keyed(`chip:${st.editor.list}:${st.editor.value}`);
  if (!node) return;
  const chipBox = node.getBoundingClientRect();
  const pageBox = page.getBoundingClientRect();
  const left = Math.max(0, Math.min(chipBox.left - pageBox.left, pageBox.width - pop.offsetWidth));
  pop.style.left = `${left}px`;
  pop.style.top = `${chipBox.bottom - pageBox.top + 8}px`;
}

// Once: Escape and a click outside close the pop-over; a resize moves it with its chip.
function watchPopover() {
  const openPop = () => (ui?.pop?.isConnected ? ui.pop : null);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !openPop() || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    closeEditor(true);
  });
  let pressedInside = false; // a text selection dragged out of the pop-over is not a click outside
  document.addEventListener('pointerdown', (e) => { pressedInside = !!openPop()?.contains(e.target); }, true);
  // Capture: before the clicked control's own handler rebuilds the cards.
  document.addEventListener('click', (e) => {
    const pop = openPop();
    const inside = pressedInside;
    pressedInside = false;
    if (!pop || inside || pop.contains(e.target) || e.target.closest?.('dialog')) return;
    // The open chip closes it itself.
    if (e.target.closest?.('.set-chip[aria-expanded="true"]:not(.set-add)')) return;
    const lost = pop.contains(document.activeElement) || document.activeElement === document.body;
    closeEditor(lost);
  }, true);
  window.addEventListener('resize', place);
}

// ---- rename ----
// The box has no Save of its own: Done (or Enter) holds the new name with the other changes,
// Escape closes it. Opening another rename, or the page Save, does Done first.

function openRename({ list, value }) {
  if (st.rename && !commitRename()) return; // the open one has an error to fix first
  st.rename = { list, value, text: value, error: '' };
  render();
  ui.input.focus();
  ui.input.select();
}

// Drop the typed name and put focus back on Rename.
function cancelRename() {
  st.rename = null;
  render();
  ui?.rename.focus();
}

function doneRename() {
  if (!st.rename || !commitRename()) return;
  render();
  ui?.rename.focus();
}

// Hold the open rename as a change and close it (no render after that). False, with the error
// shown in its editor, when the new name is not allowed.
function commitRename() {
  const r = st.rename;
  if (!r) return true;
  const error = validateRename(lists(), r.list, r.value, r.text);
  if (error) {
    r.error = error;
    if (st.editor?.list === r.list && st.editor.value === r.value) render();
    else openEditor(r);
    ui?.input.focus();
    return false;
  }
  const next = r.text.trim();
  st.rename = null;
  if (next !== r.value) {
    st.pending.push({ action: 'list.update', payload: { list: r.list, value: r.value, new_value: next } });
    // The editor follows its item to the new name.
    if (st.editor?.list === r.list && st.editor.value === r.value) st.editor.value = next;
  }
  st.saved = false;
  return true;
}

// ---- add ----

function addBox({ key, list, parent = '', label }) {
  const state = st.adds[key];
  const box = el('div', { className: 'settings-add' });
  const input = focusKey(el('input', { type: 'text', value: state.text, maxLength: 200 }), `add-input:${key}`);
  input.setAttribute('aria-label', label || `Add to ${list === 'market' ? 'Markets' : 'Strategies'}`);
  input.setAttribute('aria-invalid', String(!!state.error));
  const err = el('p', { className: 'field-error' }, state.error);
  input.addEventListener('input', () => {
    state.text = input.value;
    if (state.error) {
      state.error = '';
      err.textContent = '';
      input.setAttribute('aria-invalid', 'false');
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    else if (e.key === 'Escape') { e.preventDefault(); showAdd(key, false); }
  });
  const add = () => {
    const value = state.text.trim();
    state.error = addError(list, value);
    if (state.error) return render();
    state.text = '';
    stage('list.add', list === 'instrument' ? { list, value, parent } : { list, value });
  };
  const row = el('div', { className: 'settings-add-row' });
  row.append(input, focusKey(button('Add', 'btn sm', add), `add:${key}`));
  box.append(row, err);
  return box;
}

// A hidden duplicate is fine: list.add shows it again.
function addError(list, value) {
  if (value === '') return 'Required';
  if (value.length > TEXT_MAX) return `Max ${TEXT_MAX} characters`;
  const key = value.toLowerCase();
  const shownDup = lists().some(
    (r) => r && r.list === list && String(r.value ?? '').trim().toLowerCase() === key && isActiveRow(r));
  return shownDup ? 'That name is already in the list' : '';
}
