// Settings page: the Lists section (markets, names, strategies).
// Changes wait in `st.pending` (queue items, in order) and show as a preview until Save sends
// them all, or Cancel drops them. Rebuilt from data.lists plus the pending items on every render. What the user is typing (an open rename, the Add
// inputs) lives in `st`, not in the DOM, and focus and caret are put back after a rebuild,
// so a background refresh never loses half-typed text.
import { listGroups, moveTarget, validateRename, changedKeys, changedKey, pendingLabel } from '../settings/model.js';
import { applyItems } from '../store.js';
import { isActiveRow } from '../trades/model.js';
import { showNotice } from '../ui/notice.js';
import { accountInfo } from '../ui/shell.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const HINT = 'Hidden values leave the dropdowns. Trades that already use them keep them. '
  + 'Renaming changes the dropdowns only; trades already logged keep the old name.';
const TEXT_MAX = 60;
const SAVED_MS = 2500;

let ctx = null;
let host = null;
// rename: { list, value, text, error } | null. adds: { [groupKey]: { text, error } }.
// pending: unsaved queue items. saved: show "Saved" in the bar for a moment.
const st = { rename: null, adds: {}, pending: [], saved: false };
let savedTimer = null;
let listening = false;

export function renderSettings(root, opts) {
  ctx = opts;
  host = root;
  if (!listening) {
    listening = true;
    // Closing or reloading the page with unsaved changes: the browser asks first.
    window.addEventListener('beforeunload', (e) => {
      if (!settingsPending()) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }
  render();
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
  st.pending = [];
  st.rename = null;
  st.adds = {};
  st.saved = false;
  if (host && host.isConnected) render();
}

function render() {
  if (!host) return;
  const focus = captureFocus();
  const rows = lists();
  const g = listGroups(rows);
  // A rename whose row is gone (renamed or removed elsewhere) closes.
  if (st.rename && !rows.some((r) => r && r.list === st.rename.list && String(r.value ?? '').trim() === st.rename.value)) {
    st.rename = null;
  }
  changed = changedKeys(st.pending);

  const tile = el('section', { className: 'tile settings' });
  tile.append(
    el('h2', {}, 'Settings'),
    el('h3', { className: 'settings-section' }, 'Lists'),
    el('p', { className: 'hint' }, HINT),
    group('Markets', g.markets, { key: 'market', list: 'market' }),
    namesGroup(g.namesByMarket, g.markets),
    group('Strategies', g.strategies, { key: 'strategy', list: 'strategy' }),
    // Temporary until the Account card: the header no longer has a Sign out.
    focusKey(button('Sign out', 'sign-out', () => accountInfo().onSignOut()), 'sign-out'),
    saveBar(),
  );
  host.replaceChildren(tile);
  restoreFocus(focus);
}

let changed = new Set();

// ---- save bar ----

function saveBar() {
  const n = pendingCount();
  const bar = el('div', { className: 'settings-bar' + (n ? ' has-changes' : '') });
  const status = el('span', { className: 'settings-bar-status', role: 'status' },
    n ? pendingLabel(n) : st.saved ? 'Saved' : 'No unsaved changes');
  const save = focusKey(button('Save', 'primary', () => saveSettings()), 'bar-save');
  const cancel = focusKey(button('Cancel', '', () => discardSettings()), 'bar-cancel');
  save.disabled = cancel.disabled = n === 0;
  const actions = el('div', { className: 'settings-actions' });
  actions.append(save, cancel);
  bar.append(status, actions);
  return bar;
}

// ---- focus across rebuilds ----

function captureFocus() {
  const a = document.activeElement;
  if (!a || !host.contains(a) || !a.dataset.focus) return null;
  const caret = typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  return { key: a.dataset.focus, caret };
}

function restoreFocus(focus) {
  if (!focus) return;
  const target = [...host.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === focus.key);
  if (!target || target.disabled) return;
  target.focus();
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

// ---- groups ----

function group(title, rows, add) {
  const wrap = el('div', { className: 'settings-group' });
  wrap.append(el('h4', { className: 'settings-group-title' }, title), rowList(rows), addBox(add));
  return wrap;
}

function namesGroup(subs, marketRows) {
  const wrap = el('div', { className: 'settings-group' });
  wrap.append(el('h4', { className: 'settings-group-title' }, 'Names'));
  const markets = new Set(marketRows.map((m) => m.value.toLowerCase()));
  for (const { market, rows } of subs) {
    const sub = el('div', { className: 'settings-sub' });
    sub.append(el('h5', { className: 'settings-sub-title' }, market || '(no market)'), rowList(rows));
    // Names can be added only under a listed market (the backend needs a parent).
    if (markets.has(market.toLowerCase())) {
      sub.append(addBox({ key: `instrument:${market}`, list: 'instrument', parent: market, label: `Add a name under ${market}` }));
    }
    wrap.append(sub);
  }
  return wrap;
}

function rowList(rows) {
  const ul = el('ul', { className: 'settings-list' });
  for (const r of rows) ul.append(rowItem(r));
  return ul;
}

function rowItem(r) {
  const shown = isActiveRow(r);
  const li = el('li', { className: 'settings-row' + (shown ? '' : ' is-hidden') });
  const id = `${r.list}:${r.value}`;
  const editing = st.rename && st.rename.list === r.list && st.rename.value === r.value;
  if (editing) {
    li.append(renameBox(r, id));
    return li;
  }
  const name = el('span', { className: 'settings-value' }, r.value);
  if (!shown) name.append(el('span', { className: 'settings-flag' }, ' (hidden)'));
  if (changed.has(changedKey(r.list, r.value))) {
    li.classList.add('is-changed');
    name.append(el('span', { className: 'settings-flag settings-unsaved' }, ' (unsaved)'));
  }
  const actions = el('div', { className: 'settings-actions' });
  const up = moveTarget(lists(), r.list, r.value, -1);
  const down = moveTarget(lists(), r.list, r.value, 1);
  actions.append(
    focusKey(button('Rename', 'small', () => openRename(r)), `rename:${id}`),
    focusKey(button(shown ? 'Hide' : 'Show', 'small', () => setActive(r, !shown)), `active:${id}`),
    moveButton('↑', `Move ${r.value} up`, up, r, `up:${id}`),
    moveButton('↓', `Move ${r.value} down`, down, r, `down:${id}`),
  );
  li.append(name, actions);
  return li;
}

function moveButton(label, aria, target, r, key) {
  const b = focusKey(button(label, 'small', () => {
    if (target !== null) stage('list.update', { list: r.list, value: r.value, sort: target });
  }), key);
  b.setAttribute('aria-label', aria);
  b.disabled = target === null;
  return b;
}

function setActive(r, active) {
  stage('list.update', { list: r.list, value: r.value, active });
}

// ---- rename ----
// The box has no Save of its own: Done (or Enter) holds the new name with the other changes,
// Escape closes it. Opening another rename, or the page Save, does Done first.

function openRename(r) {
  if (st.rename && !commitRename()) return; // the open one has an error to fix first
  st.rename = { list: r.list, value: r.value, text: r.value, error: '' };
  render();
  const input = host.querySelector('.settings-rename input');
  if (input) {
    input.focus();
    input.select();
  }
}

// Close the rename and put focus back on the row's Rename button (under `value`, its name now).
function closeRename(value = st.rename && st.rename.value) {
  const list = st.rename && st.rename.list;
  st.rename = null;
  render();
  if (!list) return;
  [...host.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === `rename:${list}:${value}`)?.focus();
}

function renameBox(r, id) {
  const box = el('div', { className: 'settings-rename' });
  const input = focusKey(el('input', { type: 'text', value: st.rename.text, maxLength: 200 }), `rename-input:${id}`);
  input.setAttribute('aria-label', `New name for ${r.value}`);
  const err = el('p', { className: 'field-error' }, st.rename.error);
  err.id = `settings-err-${r.list}`;
  input.setAttribute('aria-describedby', err.id);
  input.setAttribute('aria-invalid', String(!!st.rename.error));
  input.addEventListener('input', () => {
    const wasTyped = renameTyped();
    st.rename.text = input.value;
    if (st.rename.error) {
      st.rename.error = validateRename(lists(), r.list, r.value, input.value);
      err.textContent = st.rename.error;
      input.setAttribute('aria-invalid', String(!!st.rename.error));
    }
    // The bar's count includes typed rename text.
    if (wasTyped !== renameTyped()) refreshBar();
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); doneRename(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeRename(); }
  });
  const actions = el('div', { className: 'settings-actions' });
  actions.append(focusKey(button('Done', 'small', doneRename), `rename-done:${id}`));
  box.append(input, actions, err);
  return box;
}

function refreshBar() {
  host.querySelector('.settings-bar')?.replaceWith(saveBar());
}

function doneRename() {
  const r = st.rename;
  if (!r || !commitRename()) return;
  st.rename = r;
  closeRename(r.text.trim() || r.value);
}

// Hold the open rename as a change and close it (no render). False, with the error shown,
// when the new name is not allowed.
function commitRename() {
  const r = st.rename;
  if (!r) return true;
  const error = validateRename(lists(), r.list, r.value, r.text);
  if (error) {
    r.error = error;
    render();
    host.querySelector('.settings-rename input')?.focus();
    return false;
  }
  const next = r.text.trim();
  st.rename = null;
  if (next !== r.value) st.pending.push({ action: 'list.update', payload: { list: r.list, value: r.value, new_value: next } });
  st.saved = false;
  return true;
}

// ---- add ----

function addBox({ key, list, parent = '', label }) {
  const state = st.adds[key] || (st.adds[key] = { text: '', error: '' });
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
    if (e.isComposing || e.key !== 'Enter') return;
    e.preventDefault();
    add();
  });
  const add = () => {
    const value = state.text.trim();
    state.error = addError(list, value);
    if (state.error) return render();
    state.text = '';
    stage('list.add', list === 'instrument' ? { list, value, parent } : { list, value });
  };
  const row = el('div', { className: 'settings-add-row' });
  row.append(input, focusKey(button('Add', 'small', add), `add:${key}`));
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
