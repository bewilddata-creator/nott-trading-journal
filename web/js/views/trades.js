// Trade logging page. Laptop: the trade form beside the side panel. Phone: the same form in four
// steps (trade-steps.js). Both work on one v.form and draft.
// The page is built once per route visit (and again when the window crosses the two layouts);
// later data only refreshes the panel and the list-backed choices, so nothing the user is typing
// is ever rebuilt underneath them.
import {
  emptyForm, rollToToday, fromTrade, validateTrade, toPayload, sizeSummary, editSyncAction, followOpenDate as followDates, linkedFeeCount,
  positionName,
} from '../trades/model.js';
import { showNotice, clearNotice, NOTICE_COPY } from '../ui/notice.js';
import { el } from '../ui/dom.js';
import { watchCards } from '../ui/motion.js';
import { burst } from '../ui/coins.js';
import { isPhone } from '../ui/layout.js';
import { renderTradesPanel, renderLogged } from './trades-panel.js';
import { mountForm, refreshSelects, renderSizes, draftNote } from './trade-form.js';
import { mountSteps } from './trade-steps.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const DRAFT_DELAY = 300;
const SAVED_MS = 3000;
const BURST_COINS = 26;

let v = null; // the mounted view
let flashNext = false; // show "Saved" on the next fresh render (after an edit is saved)
let listening = false;

export function renderTrades(root, opts) {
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
export function leaveTrades() {
  teardown();
  v = null;
}

// sync rejected a queued write. Runs before the data that follows it, so update() sees it.
export function tradesRejected(item, code) {
  if (!mounted() || !v.id || item?.payload?.id !== v.id) return;
  v.awaitingOwn = false; // our write did not land; never adopt what the server now has
  if (code === 'conflict') v.rejectedConflict = true;
}

const mounted = () => !!(v && v.mode === 'form' && v.container.isConnected);

// ---- drafts ----

const draftKey = (id) => (id ? `trade:${id}` : 'trade:new');

function writeDraft(view) {
  if (!view || !view.draftPending) return;
  clearTimeout(view.draftTimer);
  view.draftPending = false;
  try {
    view.ctx.store.saveDraft(view.key, view.form);
    view.draftKept = true;
  } catch {
    // A full storage quota must not break typing; the queue is what matters.
    view.draftKept = false;
  }
  if (view.draftEl) view.draftEl.textContent = draftNote(view);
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
  v.draftKept = false;
  v.ctx.store.clearDraft(v.key);
}

const usableDraft = (d) => d && typeof d === 'object' && typeof d.id === 'string'
  && Array.isArray(d.sizes) && d.sizes.length > 0 && d.sizes.every((s) => s && typeof s === 'object');

function initialForm({ data, id, today, store }, trade) {
  const key = draftKey(id);
  const draft = store.loadDraft(key);
  if (trade) {
    const base = fromTrade(trade, (data.sizes || []).filter((s) => s.trade_id === id));
    if (usableDraft(draft) && draft.id === id && draft.base_updated_at === base.base_updated_at) {
      return { form: { ...base, ...draft, isNew: false }, restored: true };
    }
    if (draft) store.clearDraft(key);
    return { form: base, restored: false };
  }
  if (usableDraft(draft) && !(data.trades || []).some((t) => t.id === draft.id)) {
    const form = { ...emptyForm(today), ...draft, isNew: true };
    rollToToday(form, today); // a draft from an earlier day: its default dates become today
    return { form, restored: true };
  }
  if (draft) store.clearDraft(key);
  return { form: emptyForm(today), restored: false };
}

// ---- view lifecycle ----

const hasQueued = (store, id) => store.queue().some((i) => i.payload && i.payload.id === id && /^trade\./.test(i.action));

function teardown() {
  flushDraft();
  if (v && v.noticeToken) clearNotice(v.noticeToken);
}

function fresh(root, ctx, step = 0) {
  teardown();
  const { data, id } = ctx;
  const trade = id ? (data.trades || []).find((t) => t.id === id) : null;
  if (id && !trade) return renderNotFound(root);
  const { form, restored } = initialForm(ctx, trade);
  v = {
    mode: 'form', root, id, ctx, key: draftKey(id), form, dirty: restored, draftKept: restored,
    awaitingOwn: !!id && hasQueued(ctx.store, id), rejectedConflict: false, conflictFor: null, noticeToken: null,
    container: el('div', { className: 'trades-page' }),
    phone: isPhone(), step, trade,
    changed, touch, renderErrors, enqueue, scheduleDraft, onSave, onCancel, onDelete,
  };
  buildPage();
  root.replaceChildren(v.container);
  watchCards(v.container, ctx.animate);
  if (flashNext) {
    flashNext = false;
    flashSaved();
  }
}

function pageHead(trade, today) {
  const head = el('header', { className: 'hello' });
  const words = el('div');
  words.append(
    el('h1', {}, trade ? 'Edit trade' : 'Trade logging'),
    el('p', {}, trade ? positionName(trade, today) : 'Log a new trade, or pick an open position to close it.'));
  head.append(words);
  return head;
}

// Fills the page in its layout, from v.form.
function buildPage() {
  v.formHost = el('section', { className: v.phone ? 'stack trade-form trade-steps' : 'stack trade-form' });
  v.panel = el('aside', { className: 'stack trades-panel' });
  const head = pageHead(v.trade, v.ctx.today);
  if (v.phone) {
    v.dock = el('div', { className: 'dockwrap' });
    v.container.replaceChildren(head, v.formHost, v.panel, v.dock);
    mountSteps(v);
  } else {
    const cols = el('div', { className: 'cols' });
    cols.append(v.formHost, v.panel);
    v.container.replaceChildren(head, cols);
    mountForm(v);
  }
  renderPanel();
}

// The window was resized across the two layouts mid-entry: the same form, arranged anew.
function switchLayout() {
  const { touched, showAll } = v;
  const typing = rememberTyping();
  v.phone = !v.phone;
  buildPage();
  Object.assign(v, { touched, showAll });
  v.renderErrors();
  watchCards(v.container, false);
  restoreTyping(typing);
}

// What a rebuild would lose: the focused field, and text in an open "+ Add" box (not in v.form yet).
const fieldKey = (node) => node.id || node.getAttribute('aria-label');

function rememberTyping() {
  const a = document.activeElement;
  return {
    focus: v.formHost.contains(a) && a.matches('input, textarea, select') ? fieldKey(a) : null,
    adds: [...v.formHost.querySelectorAll('.add-box:not([hidden]) input')].map((i) => [fieldKey(i), i.value]),
  };
}

function restoreTyping({ focus, adds }) {
  const find = (key) => [...v.formHost.querySelectorAll('input, textarea, select')].find((n) => fieldKey(n) === key);
  for (const [key, value] of adds) {
    const input = find(key);
    if (!input) continue;
    input.value = value;
    input.closest('.add-box').hidden = false;
  }
  const target = focus && find(focus);
  if (!target) return;
  target.focus();
  // Caret at the end; date inputs and selects have none.
  if (typeof target.selectionStart === 'number') target.setSelectionRange(target.value.length, target.value.length);
}

// The form again (blank after a save or Cancel, or on a new day). Its cards are already seen,
// so they show at once.
function remountForm() {
  (v.phone ? mountSteps : mountForm)(v);
  watchCards(v.formHost, false);
}

function renderNotFound(root) {
  teardown();
  v = { mode: 'missing', root };
  const tile = el('section', { className: 'tile' });
  tile.append(
    el('h2', {}, 'Trade logging'),
    el('p', {}, 'Trade not found'),
    el('a', { href: '#/trades' }, 'Back to Trade logging'),
  );
  root.replaceChildren(tile);
}

function reloadFromStored() {
  if (!mounted()) return; // a notice left over from a page that is gone
  dropDraft();
  if (v.noticeToken) clearNotice(v.noticeToken);
  v.noticeToken = null;
  fresh(v.root, { ...v.ctx, animate: false }, v.step);
}

// Later data for the same route visit: panel and selects only, plus edit-conflict checks.
function update(ctx) {
  v.ctx = ctx;
  const { data, store, id } = ctx;
  if (v.phone !== isPhone()) switchLayout();
  if (id) {
    const queued = hasQueued(store, id);
    const trade = (data.trades || []).find((t) => t.id === id);
    const stored = (trade && trade.updated_at) || '';
    const action = editSyncAction({
      queued, exists: !!trade, stored, base: v.form.base_updated_at,
      dirty: v.dirty, awaitingOwn: v.awaitingOwn, rejectedConflict: v.rejectedConflict,
    });
    const rejected = v.rejectedConflict;
    v.rejectedConflict = false;
    // Stays set until our write shows up (adopt) or is refused (tradesRejected): a refresh
    // of a different item can land in between with the old version.
    if (queued) v.awaitingOwn = true;
    else if (action !== 'keep') v.awaitingOwn = false;
    if (action === 'notFound') {
      const lost = v.dirty;
      dropDraft();
      renderNotFound(v.root);
      if (lost) showNotice(NOTICE_COPY.deletedElsewhere);
      return;
    }
    if (action === 'reload') return reloadFromStored(); // nothing typed yet: show the latest (R4)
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
  // Back on a new trade after the trading day changed: default dates move to today.
  if (!id && rollToToday(v.form, ctx.today)) {
    remountForm();
    if (v.dirty) scheduleDraft();
  }
  refreshSelects(v);
  renderPanel();
}

function renderPanel() {
  const f = v.form;
  const date = f.status === 'closed' && /^\d{4}-\d{2}-\d{2}$/.test(f.date_sold) ? f.date_sold : v.ctx.today;
  const opts = { data: v.ctx.data, today: v.ctx.today, date, navigate: v.ctx.navigate };
  if (v.phone) {
    renderLogged(v.panel, opts);
    v.paintOpen();
  } else {
    renderTradesPanel(v.panel, opts);
  }
  // A redraw of a visit already on screen: no motion. (The first draw is not on the page yet.)
  if (v.panel.isConnected) watchCards(v.panel, false);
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

// ---- changes and errors ----

function changed(key) {
  v.dirty = true;
  v.draftEl.textContent = draftNote(v);
  if (key === 'date_opened' || key === 'date_sold') v.form.datesPicked = true;
  scheduleDraft();
  if (key === 'date_opened') followOpenDate();
  if (String(key).startsWith('sizes')) v.sizeSummary.textContent = sizeSummary(v.form.sizes);
  renderErrors();
  v.paintFacts?.();
  if (key === 'date_sold' || key === 'status') renderPanel();
}

// The first entry (and a new trade's date sold) follow the open date while still unchanged.
function followOpenDate() {
  const moved = followDates(v.form, v.lastOpenDate);
  v.lastOpenDate = v.form.date_opened;
  if (moved.sizes) renderSizes(v);
  if (moved.date_sold) {
    if (v.focusEls.date_sold) v.focusEls.date_sold.value = v.form.date_sold;
    renderPanel();
  }
}

function touch(key) {
  v.touched.add(String(key).startsWith('sizes') ? 'sizes' : key);
  renderErrors();
}

function renderErrors() {
  const errs = validateTrade(v.form);
  const rowErr = Object.keys(errs).some((k) => k.startsWith('sizes.'));
  for (const [k, p] of Object.entries(v.errEls)) {
    const group = k.startsWith('sizes') ? 'sizes' : k;
    let msg = errs[k] || '';
    if (k === 'sizes' && rowErr) msg = ''; // shown on the row itself
    p.textContent = v.showAll || v.touched.has(group) ? msg : '';
    v.focusEls[k]?.setAttribute('aria-invalid', String(!!p.textContent));
  }
  return errs;
}

function flashSaved() {
  clearTimeout(v.savedTimer);
  const target = v.savedEl;
  target.textContent = 'Saved';
  v.savedTimer = setTimeout(() => { target.textContent = ''; }, SAVED_MS);
}

// ---- buttons ----

function onSave() {
  v.showAll = true;
  const errs = renderErrors();
  if (Object.keys(errs).length) return v.showErrors(errs);
  const f = v.form;
  const from = v.saveButton.getBoundingClientRect(); // before the form is replaced
  if (!enqueue('trade.save', toPayload(f))) return;
  dropDraft();
  if (f.isNew) {
    v.form = emptyForm(v.ctx.today, { market: f.market, instrument: f.instrument, date_opened: f.date_opened, datesPicked: f.datesPicked });
    v.dirty = false;
    v.step = 0;
    remountForm();
    renderPanel();
    flashSaved();
    if (v.phone) window.scrollTo(0, 0);
    burst(from, BURST_COINS);
  } else {
    const to = returnTo();
    flashNext = to === '#/trades';
    v.ctx.navigate(to);
  }
}

// An edit goes back to the page it was opened from (the Sheet, Calendar or Dashboard), else the list.
const returnTo = () => v.ctx.returnTo || '#/trades';

function onCancel() {
  dropDraft();
  if (v.form.isNew) {
    v.form = emptyForm(v.ctx.today);
    v.dirty = false;
    v.step = 0;
    remountForm();
    renderPanel();
  } else {
    v.ctx.navigate(returnTo());
  }
}

function onDelete() {
  const n = linkedFeeCount(v.ctx.data, v.form.id);
  if (n > 0) {
    v.actionMsgEl.textContent = NOTICE_COPY.hasFeesCount(n);
    return;
  }
  if (!confirm('Delete this trade?')) return;
  if (!enqueue('trade.delete', { id: v.form.id, base_updated_at: v.form.base_updated_at })) return;
  dropDraft();
  v.ctx.navigate(returnTo());
}
