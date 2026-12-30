// Fee logging page: the fee form (left) and the fee entries list (right).
// Same lifecycle as Trade logging (views/trades.js): the form is built once per route
// visit; later data only refreshes the position options, the hints and the list.
import {
  FEE_TYPES, SHARED, emptyFee, rollFeeToToday, fromFee, positionOptions, validateFee, feeWarning, amountEcho, COUNTED_TWICE,
  toFeePayload, feeRows, monthTotal,
} from '../fees/model.js';
import { editSyncAction } from '../trades/model.js';
import { showNotice, clearNotice, NOTICE_COPY } from '../ui/notice.js';
import { bindNumberInput } from '../ui/number-input.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const DRAFT_DELAY = 300;
const SAVED_MS = 3000;
const LIST = '#/fees';

let v = null; // the mounted view
let flashNext = false; // show "Saved" on the next fresh render (after an edit is saved)
let listening = false;

export function renderFees(root, opts) {
  if (!listening) {
    listening = true;
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushDraft();
    });
  }
  if (mounted() && v.root === root && v.id === opts.id) update(opts);
  else fresh(root, opts);
}

// The page is going away (another route, no data, sign-out): save the draft, drop our notice.
export function leaveFees() {
  teardown();
  v = null;
}

// sync rejected a queued write. Runs before the data that follows it, so update() sees it.
export function feesRejected(item, code) {
  if (!mounted() || !v.id || !/^fee\./.test(item?.action) || item?.payload?.id !== v.id) return;
  v.awaitingOwn = false; // our write did not land; never adopt what the server now has
  if (code === 'conflict') v.rejectedConflict = true;
}

const mounted = () => !!(v && v.mode === 'form' && v.container.isConnected);

// ---- drafts ----

const draftKey = (id) => (id ? `fee:${id}` : 'fee:new');

function writeDraft(view) {
  if (!view || !view.draftPending) return;
  clearTimeout(view.draftTimer);
  view.draftPending = false;
  try {
    view.ctx.store.saveDraft(view.key, view.form);
  } catch {
    // A full storage quota must not break typing; the queue is what matters.
  }
}

function flushDraft() {
  writeDraft(v);
}

function scheduleDraft() {
  const view = v;
  view.draftPending = true;
  clearTimeout(view.draftTimer);
  view.draftTimer = setTimeout(() => writeDraft(view), DRAFT_DELAY);
}

function dropDraft() {
  clearTimeout(v.draftTimer);
  v.draftPending = false;
  v.ctx.store.clearDraft(v.key);
}

const usableDraft = (d) => d && typeof d === 'object' && typeof d.id === 'string';

function initialForm({ data, id, today, store }, fee) {
  const key = draftKey(id);
  const draft = store.loadDraft(key);
  if (fee) {
    const base = fromFee(fee);
    if (usableDraft(draft) && draft.id === id && draft.base_updated_at === base.base_updated_at) {
      return { form: { ...base, ...draft, isNew: false }, restored: true };
    }
    if (draft) store.clearDraft(key);
    return { form: base, restored: false };
  }
  if (usableDraft(draft) && !(data.fees || []).some((f) => f.id === draft.id)) {
    const form = { ...emptyFee(today), ...draft, isNew: true };
    rollFeeToToday(form, today); // a draft from an earlier day: its default date becomes today
    return { form, restored: true };
  }
  if (draft) store.clearDraft(key);
  return { form: emptyFee(today), restored: false };
}

// ---- view lifecycle ----

const hasQueued = (store, id) => store.queue().some((i) => i.payload && i.payload.id === id && /^fee\./.test(i.action));

function teardown() {
  flushDraft();
  if (v && v.noticeToken) clearNotice(v.noticeToken);
}

function fresh(root, ctx) {
  teardown();
  const { data, id } = ctx;
  const fee = id ? (data.fees || []).find((f) => f.id === id) : null;
  if (id && !fee) return renderNotFound(root);
  const { form, restored } = initialForm(ctx, fee);
  v = {
    mode: 'form', root, id, ctx, key: draftKey(id), form, dirty: restored,
    awaitingOwn: !!id && hasQueued(ctx.store, id), rejectedConflict: false, conflictFor: null, noticeToken: null,
    container: el('div', { className: 'fees-page' }),
    formHost: el('section', { className: 'tile fee-form' }),
    panel: el('aside', { className: 'fees-panel' }),
  };
  v.container.append(v.formHost, v.panel);
  mountForm();
  renderList();
  root.replaceChildren(v.container);
  if (flashNext) {
    flashNext = false;
    flashSaved();
  }
}

function renderNotFound(root) {
  teardown();
  v = { mode: 'missing', root };
  const tile = el('section', { className: 'tile' });
  tile.append(
    el('h2', {}, 'Fee logging'),
    el('p', {}, 'This fee entry was not found.'),
    el('a', { href: LIST }, 'Back to Fee logging'),
  );
  root.replaceChildren(tile);
}

function reloadFromStored() {
  if (!mounted()) return; // a notice left over from a page that is gone
  dropDraft();
  if (v.noticeToken) clearNotice(v.noticeToken);
  v.noticeToken = null;
  fresh(v.root, v.ctx);
}

// Later data for the same route visit: options, hints and list only, plus edit-conflict checks.
function update(ctx) {
  v.ctx = ctx;
  const { data, store, id } = ctx;
  if (id) {
    const queued = hasQueued(store, id);
    const fee = (data.fees || []).find((f) => f.id === id);
    const stored = (fee && fee.updated_at) || '';
    const action = editSyncAction({
      queued, exists: !!fee, stored, base: v.form.base_updated_at,
      dirty: v.dirty, awaitingOwn: v.awaitingOwn, rejectedConflict: v.rejectedConflict,
    });
    const rejected = v.rejectedConflict;
    v.rejectedConflict = false;
    // Stays set until our write shows up (adopt) or is refused (feesRejected).
    if (queued) v.awaitingOwn = true;
    else if (action !== 'keep') v.awaitingOwn = false;
    if (action === 'notFound') {
      const lost = v.dirty;
      dropDraft();
      renderNotFound(v.root);
      if (lost) showNotice(NOTICE_COPY.feeDeletedElsewhere);
      return;
    }
    if (action === 'reload') return reloadFromStored(); // nothing typed yet: show the latest
    if (action === 'adopt') {
      // Our own queued save was confirmed: build on its version.
      v.form.base_updated_at = stored;
      scheduleDraft();
    }
    if (action === 'conflict' && (rejected || v.conflictFor !== stored)) {
      v.conflictFor = stored;
      v.noticeToken = showNotice(NOTICE_COPY.conflict, { actionLabel: 'Reload', onAction: reloadFromStored });
    }
  }
  // Back on a new fee after the trading day changed: a default date moves to today.
  if (!id && rollFeeToToday(v.form, ctx.today)) {
    mountForm();
    if (v.dirty) scheduleDraft();
  }
  refreshPositions();
  renderHints();
  renderList();
}

// Queue a write; false (with a notice) if the device could not store it.
function enqueue(action, payload) {
  const { store, save } = v.ctx;
  const before = store.queue().length;
  save(action, payload).catch(() => {});
  if (store.queue().length > before) return true;
  showNotice(STORE_FAILED);
  return false;
}

// ---- form ----

function mountForm() {
  const f = v.form;
  Object.assign(v, { touched: new Set(), showAll: false, errEls: {}, focusEls: {} });

  v.positionSel = select('position');
  v.warningEl = el('p', { className: 'field-hint' });
  v.echoEl = el('p', { className: 'field-hint' });
  const date = input('date', 'date');
  const type = select('fee_type');
  fillSelect(type, FEE_TYPES.map(([value, label]) => ({ value, label })), f.fee_type);

  // bindNumberInput first, so its reformatting runs before our input listener reads the value.
  const amount = el('input', { type: 'text', value: f.amount ?? '' });
  bindNumberInput(amount, { decimals: 2, maxDecimals: 2, allowNegative: true });
  listen(amount, 'amount');
  // Runs after bindNumberInput's own blur, which pads the decimals.
  amount.addEventListener('blur', () => {
    if (v.form.amount !== amount.value) { v.form.amount = amount.value; scheduleDraft(); }
  });

  const note = el('textarea', { rows: 3, value: f.note ?? '' });
  listen(note, 'note');

  const row = el('div', { className: 'field-row' });
  row.append(field('Date', date, 'date', v.warningEl), field('Fee type', type, 'fee_type'));

  const actions = el('div', { className: 'form-actions' });
  actions.append(button(f.isNew ? 'Save fee' : 'Save changes', 'primary', onSave), button('Cancel', '', onCancel));
  if (!f.isNew) actions.append(button('Delete', 'danger', onDelete));
  v.savedEl = el('span', { className: 'saved', role: 'status' });
  actions.append(v.savedEl);

  v.formHost.replaceChildren(
    el('h2', { className: 'form-title' }, f.isNew ? 'Log a fee' : 'Edit fee'),
    field('Position', v.positionSel, 'position'),
    row,
    field('Amount (USDT)', amount, 'amount', v.echoEl),
    field('Note', note, 'note'),
    actions);
  refreshPositions();
  renderHints();
  renderErrors();
}

function field(label, control, key, hintEl) {
  const wrap = el('div', { className: 'field' });
  control.id = `ff-${key}`;
  wrap.append(el('label', { htmlFor: control.id }, label), control);
  if (hintEl) wrap.append(hintEl);
  const err = el('p', { className: 'field-error' });
  err.dataset.key = key;
  v.errEls[key] = err;
  wrap.append(err);
  v.focusEls[key] = control;
  return wrap;
}

function listen(control, key) {
  control.addEventListener('input', () => {
    v.form[key] = control.value;
    if (key === 'date') v.form.datePicked = true;
    changed();
  });
  control.addEventListener('blur', () => touch(key));
}

function input(key, type) {
  const i = el('input', { type, value: v.form[key] ?? '' });
  listen(i, key);
  return i;
}

function select(key) {
  const sel = el('select');
  sel.addEventListener('change', () => {
    v.form[key] = sel.value;
    touch(key);
    changed();
  });
  return sel;
}

// Options are rebuilt only when they change, so an open dropdown is left alone.
function fillSelect(sel, options, current) {
  const sig = JSON.stringify(options);
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.replaceChildren(
      el('option', { value: '' }, 'Choose…'),
      ...options.map((o) => el('option', { value: o.value }, o.label)));
  }
  if (sel.value !== current) sel.value = current;
}

function refreshPositions() {
  const { data, today } = v.ctx;
  const keep = v.form.position === SHARED ? '' : v.form.position;
  const options = positionOptions(data, today, keep);
  // A position that no longer exists stays visible rather than silently showing "Choose…".
  if (keep && !options.some((o) => o.value === keep)) options.push({ value: keep, label: '(deleted position)' });
  fillSelect(v.positionSel, options, v.form.position);
}

function renderHints() {
  const warning = feeWarning(v.form, v.ctx.data);
  if (warning.endsWith(COUNTED_TWICE)) {
    v.warningEl.replaceChildren(warning.slice(0, -COUNTED_TWICE.length), el('span', { className: 'alert-text' }, COUNTED_TWICE));
  } else {
    v.warningEl.textContent = warning;
  }
  v.echoEl.textContent = amountEcho(v.form.amount);
}

// ---- changes and errors ----

function changed() {
  v.dirty = true;
  scheduleDraft();
  renderHints();
  renderErrors();
}

function touch(key) {
  v.touched.add(key);
  renderErrors();
}

function renderErrors() {
  const errs = validateFee(v.form, v.ctx.data);
  for (const [k, p] of Object.entries(v.errEls)) {
    p.textContent = v.showAll || v.touched.has(k) ? errs[k] || '' : '';
    v.focusEls[k].setAttribute('aria-invalid', String(!!p.textContent));
  }
  return errs;
}

function flashSaved() {
  clearTimeout(v.savedTimer);
  const target = v.savedEl;
  target.textContent = 'Saved';
  v.savedTimer = setTimeout(() => { target.textContent = ''; }, SAVED_MS);
}

// ---- list ----

function renderList() {
  const { data, today } = v.ctx;
  const tile = el('section', { className: 'tile panel-block' });
  tile.append(el('h2', {}, 'Fee entries'), el('p', { className: 'hint' }, `This month: ${monthTotal(data, today)}`));
  const rows = feeRows(data, today);
  if (!rows.length) tile.append(el('p', { className: 'hint' }, 'No fee entries yet'));
  else {
    const list = el('ul', { className: 'fee-list' });
    for (const r of rows) {
      const li = el('li');
      const head = el('div', { className: 'fee-row-head' });
      head.append(
        el('span', { className: 'fee-date' }, r.date),
        el('span', { className: 'pnl' + (r.amountSign ? ` pnl-${r.amountSign}` : '') }, r.amount));
      li.append(head, el('div', { className: 'fee-meta' }, `${r.position} · ${r.type}`));
      if (r.note) li.append(el('div', { className: 'fee-note' }, r.note));
      li.append(el('a', { href: `#/fees/${encodeURIComponent(r.id)}` }, 'Edit'));
      list.append(li);
    }
    tile.append(list);
  }
  v.panel.replaceChildren(tile);
}

// ---- buttons ----

function onSave() {
  v.showAll = true;
  const errs = renderErrors();
  if (Object.keys(errs).length) {
    const first = [...v.formHost.querySelectorAll('.field-error')].find((p) => p.textContent);
    v.focusEls[first?.dataset.key]?.focus();
    return;
  }
  const f = v.form;
  if (!enqueue('fee.save', toFeePayload(f))) return;
  dropDraft();
  if (f.isNew) {
    v.form = emptyFee(v.ctx.today, { position: f.position, date: f.date, fee_type: f.fee_type, datePicked: f.datePicked });
    v.dirty = false;
    mountForm();
    renderList();
    flashSaved();
  } else {
    const to = returnTo();
    flashNext = to === LIST;
    v.ctx.navigate(to);
  }
}

// An edit goes back to the page it was opened from (the Sheet, Calendar or Dashboard), else the list.
const returnTo = () => v.ctx.returnTo || LIST;

function onCancel() {
  dropDraft();
  if (v.form.isNew) {
    v.form = emptyFee(v.ctx.today);
    v.dirty = false;
    mountForm();
  } else {
    v.ctx.navigate(returnTo());
  }
}

function onDelete() {
  if (!confirm('Delete this fee entry?')) return;
  if (!enqueue('fee.delete', { id: v.form.id, base_updated_at: v.form.base_updated_at })) return;
  dropDraft();
  v.ctx.navigate(returnTo());
}
