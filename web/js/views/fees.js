// Fee logging page. Laptop: this month's totals and the entries table, with the fee form beside
// them. Phone: totals and the entry list; the form is in a bottom sheet. Both work on one v.form.
// Same lifecycle as Trade logging (views/trades.js): the form is built once per route
// visit (and again when the window crosses the two layouts); later data only refreshes the
// position options, the hints, the totals and the entries.
import {
  FEE_TYPES, SHARED, emptyFee, rollFeeToToday, fromFee, positionOptions, validateFee, feeWarning, amountEcho, COUNTED_TWICE,
  toFeePayload, feeRows, feeTotals,
} from '../fees/model.js';
import { editSyncAction } from '../trades/model.js';
import { showNotice, clearNotice, NOTICE_COPY } from '../ui/notice.js';
import { bindNumberInput } from '../ui/number-input.js';
import { card, pill, seg, openSheet, closeSheet, toast } from '../ui/kit.js';
import { watchCards } from '../ui/motion.js';
import { isPhone } from '../ui/layout.js';
import { formatSigned } from '../format.js';
import { MONTHS } from '../dates.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const DRAFT_DELAY = 300;
const SAVED_MS = 3000;
const LIST = '#/fees';
const TYPE_LABELS = { funding: 'Funding', trading: 'Trading', both: 'Not sure' };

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
  // Moving between the list and an entry is still the same page: nothing behind it rises again.
  else fresh(root, mounted() && v.root === root ? { ...opts, animate: false } : opts);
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
  dismissSheet();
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
    phone: isPhone(), sheetOpen: false,
  };
  buildPage(ctx.animate);
  root.replaceChildren(v.container);
  watchCards(v.container, ctx.animate);
  if (id) openForm(); // no-op on the laptop, where the form is on the page
  if (flashNext) {
    flashNext = false;
    flashSaved();
  }
}

// Fills the page in its layout, from v.form.
function buildPage(animate) {
  const head = el('header', { className: 'hello' });
  const sub = 'Funding and trading fees that are not already inside a trade’s profit / loss.';
  const words = el('div');
  words.append(el('h1', {}, 'Fee logging'), el('p', {}, sub));
  head.append(words);
  const month = v.ctx.today.slice(0, 7);
  const title = `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
  v.totalsHost = el('div', { className: 'fee-totals' });
  v.countEl = el('small');
  v.entriesHost = el('div');
  v.drawn = null;
  v.slide = !!animate;
  const entries = card({ title: 'Fee entries', className: 'fee-entries' });
  entries.querySelector('h2').append(v.countEl);
  entries.append(v.entriesHost);

  if (v.phone) {
    v.formHost = el('div', { className: 'fee-form' });
    renderEntries();
    v.container.replaceChildren(
      head, v.totalsHost, button('+ Log a fee', 'btn pri wide', openForm), entries);
  } else {
    const totals = card({ title });
    totals.append(v.totalsHost);
    v.formHost = card({ className: 'fee-form' });
    renderEntries();
    const left = el('div', { className: 'stack' });
    left.append(totals, entries);
    const cols = el('div', { className: 'cols' });
    cols.append(left, v.formHost);
    v.container.replaceChildren(head, cols);
  }
  mountForm();
}

// The window was resized across the two layouts mid-entry: the same form, arranged anew.
function switchLayout() {
  const { touched, showAll } = v;
  dismissSheet();
  v.phone = !v.phone;
  buildPage(false);
  Object.assign(v, { touched, showAll });
  renderErrors();
  watchCards(v.container, false);
  // What was being typed stays in front.
  if (v.id || v.dirty) openForm();
}

// ---- the phone's sheet ----

function openForm() {
  if (!v.phone) return;
  const view = v;
  view.sheetOpen = true;
  openSheet(view.formHost, {
    // Dismissed by the person (shade, Escape): an edit goes back where it came from, keeping the
    // draft, as a stray tap must not lose typing. Only the Cancel button drops it.
    // A change of route closes it too, and must not send them anywhere else.
    onClose: ({ byRoute } = {}) => {
      if (v !== view || !view.sheetOpen) return;
      view.sheetOpen = false;
      if (!byRoute && !view.form.isNew) view.ctx.navigate(returnTo());
    },
  });
}

// Close our sheet from code: nothing is cancelled.
function dismissSheet() {
  if (!v?.sheetOpen) return;
  v.sheetOpen = false;
  closeSheet();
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
  if (v.phone !== isPhone()) switchLayout();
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
  renderEntries();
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
  const type = seg(FEE_TYPES.map(([value]) => [value, TYPE_LABELS[value]]), f.fee_type, (value) => {
    v.form.fee_type = value;
    touch('fee_type');
    changed();
  }, { label: 'Fee type', wide: true });

  // bindNumberInput first, so its reformatting runs before our input listener reads the value.
  const amount = el('input', { type: 'text', value: f.amount ?? '', placeholder: 'e.g. −12.40', className: 'num' });
  bindNumberInput(amount, { decimals: 2, maxDecimals: 2, allowNegative: true });
  listen(amount, 'amount');
  // Runs after bindNumberInput's own blur, which pads the decimals.
  amount.addEventListener('blur', () => {
    if (v.form.amount !== amount.value) { v.form.amount = amount.value; scheduleDraft(); }
  });

  const note = el('textarea', { rows: 2, value: f.note ?? '', placeholder: 'e.g. Two nights of funding' });
  listen(note, 'note');

  const row = el('div', { className: 'fee-pair' });
  row.append(field('Date', date, 'date'), field('Amount (USDT)', amount, 'amount', v.echoEl));

  const actions = el('div', { className: 'fee-actions' });
  if (!f.isNew) actions.append(button('Delete', 'btn danger', onDelete));
  v.savedEl = el('span', { className: 'saved', role: 'status' });
  actions.append(v.savedEl, button('Cancel', 'btn', onCancel), button(f.isNew ? 'Save fee' : 'Save changes', 'btn pri', onSave));

  v.formHost.replaceChildren(
    // In the sheet the title carries the id that names the dialog, also after a remount.
    el('h2', { className: 'form-title', id: v.phone ? 'bsheet-title' : '' }, f.isNew ? 'Log a fee' : 'Edit fee'),
    row,
    v.warningEl,
    el('p', { className: 'field-hint' }, 'A minus for a fee you paid, a plus for one you received.'),
    group('Fee type', type, 'fee_type'),
    field('Position', v.positionSel, 'position'),
    field('Note', note, 'note'),
    actions);
  refreshPositions();
  renderHints();
  renderErrors();
}

function field(label, control, key, hintEl) {
  control.id = `ff-${key}`;
  return fieldWrap(el('label', { htmlFor: control.id }, label), control, key, hintEl, control);
}

// A field whose control is a row of buttons (it names itself; errors and focus go to a button).
const group = (label, control, key) =>
  fieldWrap(el('span', { className: 'label' }, label), control, key, null, control.querySelector('button'));

function fieldWrap(label, control, key, hintEl, focusEl) {
  const wrap = el('div', { className: 'field' });
  wrap.append(label, control);
  if (hintEl) wrap.append(hintEl);
  const err = el('p', { className: 'field-error' });
  err.dataset.key = key;
  v.errEls[key] = err;
  wrap.append(err);
  v.focusEls[key] = focusEl;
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
  if (v.phone) return toast('Saved'); // the form's own line is in the closed sheet
  clearTimeout(v.savedTimer);
  const target = v.savedEl;
  target.textContent = 'Saved';
  v.savedTimer = setTimeout(() => { target.textContent = ''; }, SAVED_MS);
}

// ---- totals and entries ----

const TILES = [['month', 'This month'], ['funding', 'Funding'], ['trading', 'Trading'], ['notSure', 'Not sure']];

const signTone = (n) => (n < 0 ? ' neg' : n > 0 ? ' pos' : '');
const entryCount = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
const typePill = (r) => pill(TYPE_LABELS[r.feeType] || r.type, r.feeType === 'funding' ? 'b' : 'n');
const entryHash = (id) => `${LIST}/${encodeURIComponent(id)}`;

function tile([key, label], { cents, count }) {
  const node = el('div', { className: 'fee-stat' });
  const figure = el('b', { className: `mid${signTone(cents)}` }, formatSigned(cents / 100));
  Object.assign(figure.dataset, { count: cents / 100, kind: 'pl' });
  node.append(el('span', {}, label), figure, el('span', {}, entryCount(count)));
  return node;
}

// Redrawn only when something shown changed, so a refresh never restarts the rows' slide.
function renderEntries() {
  const { data, today } = v.ctx;
  const totals = feeTotals(data, today);
  const rows = feeRows(data, today);
  const sig = JSON.stringify([totals, rows]);
  if (sig === v.drawn) return;
  if (v.drawn !== null) v.slide = false;
  v.drawn = sig;

  v.totalsHost.replaceChildren(...TILES
    .filter(([key]) => key !== 'notSure' || totals.notSure.count)
    .map((t) => tile(t, totals[t[0]])));
  v.countEl.textContent = rows.length ? entryCount(rows.length) : '';
  if (!rows.length) v.entriesHost.replaceChildren(el('p', { className: 'hint' }, 'No fee entries yet'));
  else v.entriesHost.replaceChildren(v.phone ? entryList(rows) : entryTable(rows));
}

function entryTable(rows) {
  const table = el('table', { className: v.slide ? 'fee-table slide' : 'fee-table' });
  const head = el('tr');
  for (const [text, className] of [['Date'], ['Fee type'], ['Amount', 'num'], ['Position'], ['Note'], ['']]) {
    head.append(el('th', { className: className || '', scope: 'col' }, text));
  }
  const body = el('tbody');
  rows.forEach((r, i) => {
    const tr = el('tr');
    tr.style.animationDelay = `${Math.min(i, 16) * 70}ms`;
    const cell = (className, ...children) => {
      const td = el('td', { className });
      td.append(...children);
      tr.append(td);
    };
    cell('nowrap', r.date);
    cell('', typePill(r));
    cell(r.amountSign ? `num amount ${r.amountSign}` : 'num amount', r.amount);
    cell('fee-position', r.position);
    cell('fee-note', el('span', { title: r.note }, r.note));
    cell('num', el('a', { className: 'btn sm', href: entryHash(r.id), 'aria-label': `Edit the fee of ${r.date}, ${r.amount}` }, 'Edit'));
    body.append(tr);
  });
  const thead = el('thead');
  thead.append(head);
  table.append(thead, body);
  const scroll = el('div', { className: 'fee-scroll' });
  scroll.append(table);
  return scroll;
}

function entryList(rows) {
  const list = el('ul', { className: 'list fee-list' });
  for (const r of rows) {
    const open = button('', 'li', () => {
      if (v.id === r.id) openForm();
      else v.ctx.navigate(entryHash(r.id));
    });
    const name = el('span', { className: 'nm' }, r.position);
    name.append(el('small', {}, r.note ? `${r.date} · ${r.note}` : r.date));
    const tone = r.amountSign ? ` ${r.amountSign}` : '';
    open.append(typePill(r), name, el('span', { className: `end${tone}` }, r.amount));
    const li = el('li');
    li.append(open);
    list.append(li);
  }
  return list;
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
    renderEntries();
    if (v.phone) {
      dismissSheet();
      toast('Fee saved');
    } else flashSaved();
  } else {
    const to = returnTo();
    flashNext = to === LIST;
    dismissSheet();
    v.ctx.navigate(to);
  }
}

// An edit goes back to the page it was opened from (the Sheet, Calendar or Dashboard), else the list.
const returnTo = () => v.ctx.returnTo || LIST;

function onCancel() {
  if (!v.form.isNew) {
    dismissSheet();
    return leaveEdit();
  }
  dropDraft();
  v.form = emptyFee(v.ctx.today);
  v.dirty = false;
  mountForm();
  dismissSheet();
}

function leaveEdit() {
  dropDraft();
  v.ctx.navigate(returnTo());
}

function onDelete() {
  if (!confirm('Delete this fee entry?')) return;
  if (!enqueue('fee.delete', { id: v.form.id, base_updated_at: v.form.base_updated_at })) return;
  dismissSheet();
  leaveEdit();
}
