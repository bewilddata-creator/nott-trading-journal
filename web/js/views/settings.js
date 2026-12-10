// Settings page: the Lists section (markets, names, strategies).
// Rebuilt from data.lists on every render. What the user is typing (an open rename, the Add
// inputs) lives in `st`, not in the DOM, and focus and caret are put back after a rebuild,
// so a background refresh never loses half-typed text.
import { listGroups, moveTarget, validateRename } from '../settings/model.js';
import { isActiveRow } from '../trades/model.js';
import { showNotice } from '../ui/notice.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const HINT = 'Hidden values leave the dropdowns. Trades that already use them keep them. '
  + 'Renaming changes the dropdowns only; trades already logged keep the old name.';
const TEXT_MAX = 60;

let ctx = null;
let host = null;
// rename: { list, value, text, error } | null. adds: { [groupKey]: { text, error } }.
const st = { rename: null, adds: {} };

export function renderSettings(root, opts) {
  ctx = opts;
  host = root;
  render();
}

function render() {
  if (!host) return;
  const focus = captureFocus();
  const lists = ctx.data.lists || [];
  const g = listGroups(lists);
  // A rename whose row is gone (renamed or removed elsewhere) closes.
  if (st.rename && !lists.some((r) => r && r.list === st.rename.list && String(r.value ?? '').trim() === st.rename.value)) {
    st.rename = null;
  }

  const tile = el('section', { className: 'tile settings' });
  tile.append(
    el('h2', {}, 'Settings'),
    el('h3', { className: 'settings-section' }, 'Lists'),
    el('p', { className: 'hint' }, HINT),
    group('Markets', g.markets, { key: 'market', list: 'market' }),
    namesGroup(g.namesByMarket, g.markets),
    group('Strategies', g.strategies, { key: 'strategy', list: 'strategy' }),
  );
  host.replaceChildren(tile);
  restoreFocus(focus);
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
  const actions = el('div', { className: 'settings-actions' });
  const up = moveTarget(ctx.data.lists, r.list, r.value, -1);
  const down = moveTarget(ctx.data.lists, r.list, r.value, 1);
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
    if (target !== null) enqueue('list.update', { list: r.list, value: r.value, sort: target });
  }), key);
  b.setAttribute('aria-label', aria);
  b.disabled = target === null;
  return b;
}

function setActive(r, active) {
  enqueue('list.update', { list: r.list, value: r.value, active });
}

// ---- rename ----

function openRename(r) {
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
    st.rename.text = input.value;
    if (st.rename.error) {
      st.rename.error = validateRename(ctx.data.lists, r.list, r.value, input.value);
      err.textContent = st.rename.error;
      input.setAttribute('aria-invalid', String(!!st.rename.error));
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); saveRename(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeRename(); }
  });
  const actions = el('div', { className: 'settings-actions' });
  actions.append(
    focusKey(button('Save', 'small primary', saveRename), `rename-save:${id}`),
    focusKey(button('Cancel', 'small', () => closeRename()), `rename-cancel:${id}`),
  );
  box.append(input, actions, err);
  return box;
}

function saveRename() {
  const r = st.rename;
  if (!r) return;
  const error = validateRename(ctx.data.lists, r.list, r.value, r.text);
  if (error) {
    r.error = error;
    render();
    return;
  }
  const next = r.text.trim();
  if (next === r.value) return closeRename(); // unchanged: nothing to send
  // Close first: the save re-renders at once with the new name.
  st.rename = null;
  if (!enqueue('list.update', { list: r.list, value: r.value, new_value: next })) {
    st.rename = r;
    render();
    return;
  }
  st.rename = r;
  closeRename(next);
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
    const before = state.text;
    state.text = '';
    if (!enqueue('list.add', list === 'instrument' ? { list, value, parent } : { list, value })) state.text = before;
    render();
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
  const shownDup = (ctx.data.lists || []).some(
    (r) => r && r.list === list && String(r.value ?? '').trim().toLowerCase() === key && isActiveRow(r));
  return shownDup ? 'That name is already in the list' : '';
}
