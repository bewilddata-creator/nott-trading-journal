// Dashboard page: period switch, the cards (CARDS, in order) and the two-click Review.
// Rebuilt on every data change; everything that must survive that (period, Review open,
// Edit groups draft) lives in `state` (main.js dashState), not in the DOM.
import { periodRange } from '../analytics/periods.js';
import { sizeGroups } from '../analytics/size-groups.js';
import { CARDS, reviewModel, rowList, pnlSpan, keyed, focusNext, takePendingFocus } from './dashboard-cards.js';
import { showNotice } from '../ui/notice.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month']];
const REVIEW_ASK = 'Open review? It shows win rate and year and all-time totals.';

export function renderDashboard(root, { data, today, save, store, navigate, state, setState }) {
  const focus = captureFocus(root);

  // Queue a write; false (with a notice) if the device could not store it.
  const enqueue = (action, payload) => {
    const before = store.queue().length;
    save(action, payload).catch(() => {});
    if (store.queue().length > before) return true;
    showNotice(STORE_FAILED);
    return false;
  };

  const period = PERIODS.some(([p]) => p === state.period) ? state.period : 'today';
  const range = periodRange(period, today);
  const groups = sizeGroups(data, data.config, today);
  const ctx = { data, today, period, range, groups, enqueue, navigate, state, setState };

  const page = el('div', { className: 'dashboard' });
  page.append(periodSwitch(period, setState));

  const grid = el('div', { className: 'dash-grid' });
  for (const c of CARDS) {
    const node = c.render(ctx);
    if (node) grid.append(node);
  }
  page.append(grid, review(data, today, state, setState));

  root.replaceChildren(page);
  const next = takePendingFocus();
  restoreFocus(root, next ? { key: next, caret: null } : focus);
}

function periodSwitch(period, setState) {
  const g = el('div', { className: 'toggle-group dash-period', role: 'group', 'aria-label': 'Period' });
  for (const [value, label] of PERIODS) {
    const b = keyed(button(label, 'toggle', () => setState({ period: value })), `period:${value}`);
    b.setAttribute('aria-pressed', String(value === period));
    g.append(b);
  }
  return g;
}

// ---- Review: two deliberate clicks; closed on reload and when leaving the Dashboard ----

function review(data, today, state, setState) {
  // Each step replaces the clicked button, so focus moves to the next step's main control.
  const go = (key, patch) => {
    focusNext(key);
    setState(patch);
  };
  const box = el('section', { className: 'dash-review' });
  if (state.reviewOpen) {
    const panel = el('div', { className: 'tile dash-review-panel' });
    panel.append(el('h2', {}, 'Review'));
    for (const s of reviewModel(data, today)) panel.append(reviewSection(s));
    panel.append(keyed(button('Close review', '', () => go('review', { reviewOpen: false, reviewAsk: false })), 'review-close'));
    box.append(panel);
    return box;
  }
  if (state.reviewAsk) {
    const ask = el('div', { className: 'tile dash-review-ask' });
    const actions = el('div', { className: 'dash-actions' });
    actions.append(
      keyed(button('Open review', 'primary', () => go('review-close', { reviewOpen: true, reviewAsk: false })), 'review-open'),
      keyed(button('Not now', '', () => go('review', { reviewAsk: false })), 'review-not-now'),
    );
    ask.append(el('p', {}, REVIEW_ASK), actions);
    box.append(ask);
    return box;
  }
  box.append(keyed(button('Review', '', () => go('review-open', { reviewAsk: true })), 'review'));
  return box;
}

function line(label, value, sign, className = 'dash-review-line') {
  const p = el('p', { className });
  p.append(el('span', { className: 'dash-label' }, label), pnlSpan(value, sign));
  return p;
}

function reviewSection(s) {
  const sec = el('div', { className: 'dash-review-section' });
  sec.append(
    el('h3', {}, s.title),
    line('Profit / loss', s.pl, s.plSign),
    line('of which carry fees', s.carry, s.carrySign),
  );
  for (const c of s.carryLines) sec.append(line(c.label, c.value, c.sign, 'dash-review-line dash-review-sub'));
  sec.append(
    el('p', { className: 'dash-review-line' }, s.winRate),
    line('Average win', s.avgWin, s.avgWinSign),
    line('Average loss', s.avgLoss, s.avgLossSign),
  );
  for (const b of s.breakdowns) {
    if (b.rows.length) sec.append(el('h4', {}, b.title), rowList(b.rows));
  }
  return sec;
}

// ---- focus across rebuilds (the Edit groups inputs; the Calendar reuses these) ----

export function captureFocus(root) {
  const a = document.activeElement;
  if (!a || !root.contains(a) || !a.dataset || !a.dataset.focus) return null;
  let caret = null;
  try { caret = [a.selectionStart, a.selectionEnd]; } catch { /* not a text input */ }
  return { key: a.dataset.focus, caret };
}

export function restoreFocus(root, focus) {
  if (!focus) return;
  const target = [...root.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === focus.key);
  if (!target) return;
  target.focus();
  if (focus.caret && focus.caret[0] != null) {
    try { target.setSelectionRange(focus.caret[0], focus.caret[1]); } catch { /* not a text input */ }
  }
}
