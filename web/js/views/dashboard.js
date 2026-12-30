// Dashboard page: period switch, the cards (CARDS, in order) and the two-click Review.
// Rebuilt on every data change; everything that must survive that (period, Review open,
// Edit groups draft) lives in `state` (main.js dashState), not in the DOM.
import { periodRange, quickRange, withCustomDate, customLabel, QUICK_PICKS } from '../analytics/periods.js';
import { sizeGroups } from '../analytics/size-groups.js';
import { CARDS, reviewModel, rowList, donut, donutKey, donutModel, streaksTile } from './dashboard-cards.js';
import { runningChart, monthBars } from './charts.js';
import { runningPnl, monthlyPnl } from '../analytics/insights.js';
import { showNotice } from '../ui/notice.js';
import { hideTip } from '../ui/tip.js';
import { keyed, focusNext, captureFocus, restoreAfterRender } from '../ui/focus.js';
import { pnlSpan } from '../ui/pnl.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']];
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
  const groups = sizeGroups(data, data.config, today);
  const cardGrid = () => {
    const range = periodRange(period, today, state.custom);
    const ctx = { data, today, period, range, groups, enqueue, navigate, state, setState };
    const node = el('div', { className: 'dash-grid' });
    for (const c of CARDS) {
      const card = c.render(ctx);
      if (card) node.append(card);
    }
    return node;
  };

  const page = el('div', { className: 'dashboard' });
  const switcher = periodSwitch(period, today, data, state, setState);
  page.append(switcher);
  let grid = cardGrid();
  if (period === 'custom' && state.customOpen) {
    // A typed or picked date redraws only the button text and the cards: rebuilding the date input
    // would throw the keyboard back to its first segment and close a phone's date wheel.
    page.append(customRow(today, data, state, setState, () => {
      nameCustomButton(switcher.lastElementChild, periodRange('custom', today, state.custom), today);
      const next = cardGrid();
      hideTip();
      grid.replaceWith(next);
      grid = next;
    }));
  }
  page.append(grid, review(data, today, state, setState));

  root.replaceChildren(page);
  restoreAfterRender(root, focus);
}

function periodSwitch(period, today, data, state, setState) {
  const g = el('div', { className: 'toggle-group dash-period', role: 'group', 'aria-label': 'Period' });
  // Custom opens its From / To row when chosen; tapping it again closes or reopens the row.
  const choose = (value) => {
    if (value !== 'custom') return setState({ period: value, customOpen: false });
    return setState({
      period: value,
      customOpen: period !== 'custom' || !state.customOpen,
      custom: state.custom || quickRange('last30', today, data),
    });
  };
  for (const [value, label] of PERIODS) {
    const b = keyed(button(label, 'toggle', () => choose(value)), `period:${value}`);
    b.setAttribute('aria-pressed', String(value === period));
    if (value === 'custom' && period === 'custom') {
      b.setAttribute('aria-expanded', String(!!state.customOpen));
      nameCustomButton(b, periodRange('custom', today, state.custom), today);
    }
    g.append(b);
  }
  return g;
}

// While selected, the Custom button shows its range.
function nameCustomButton(b, range, today) {
  const text = customLabel(range, today);
  b.textContent = text;
  b.setAttribute('aria-label', `Custom period, ${text}`);
}

function customRow(today, data, state, setState, redraw) {
  const row = el('div', { className: 'dash-custom', role: 'group', 'aria-label': 'Custom period' });
  const dates = el('div', { className: 'dash-custom-dates' });
  for (const [field, label] of [['from', 'From'], ['to', 'To']]) {
    const id = `dash-custom-${field}`;
    const input = keyed(el('input', { type: 'date', id, value: state.custom[field] }), `custom:${field}`);
    input.addEventListener('input', () => {
      const next = withCustomDate(state.custom, field, input.value);
      if (next === state.custom) return;
      state.custom = next;
      redraw();
    });
    // A date left blank shows the value still in use.
    input.addEventListener('blur', () => { input.value = state.custom[field]; });
    const box = el('div', { className: 'field' });
    box.append(el('label', { htmlFor: id }, label), input);
    dates.append(box);
  }
  const picks = el('div', { className: 'dash-custom-picks' });
  for (const [id, label] of QUICK_PICKS) {
    picks.append(keyed(button(label, 'small', () => setState({ custom: quickRange(id, today, data) })), `pick:${id}`));
  }
  row.append(dates, picks);
  return row;
}

// ---- Review: two deliberate clicks; closed on reload and when leaving the Dashboard ----

function review(data, today, state, setState) {
  // Each step replaces the clicked button, so focus moves on to the next step. The ask focuses
  // Not now (a held or repeated Enter must not open Review); the panel focuses its heading so
  // Review opens at its start.
  const go = (key, patch) => {
    focusNext(key);
    setState(patch);
  };
  const box = el('section', { className: 'dash-review' });
  if (state.reviewOpen) {
    const panel = el('div', { className: 'tile dash-review-panel' });
    panel.append(keyed(el('h2', { tabIndex: -1 }, 'Review'), 'review-heading'));
    const charts = el('div', { className: 'dash-review-charts' });
    charts.append(
      chartTile('Running P/L', 'All your trades: your total after each one', runningChart(runningPnl(data))),
      chartTile('P/L by month', 'Each month’s total, from the 0 line', monthBars(monthlyPnl(data, today))),
    );
    panel.append(charts, streaksTile(data));
    for (const s of reviewModel(data, today)) panel.append(reviewSection(s));
    panel.append(keyed(button('Close review', '', () => go('review', { reviewOpen: false, reviewAsk: false })), 'review-close'));
    box.append(panel);
    return box;
  }
  if (state.reviewAsk) {
    const ask = el('div', { className: 'tile dash-review-ask' });
    const actions = el('div', { className: 'dash-actions' });
    actions.append(
      keyed(button('Open review', 'primary', () => go('review-heading', { reviewOpen: true, reviewAsk: false })), 'review-open'),
      keyed(button('Not now', '', () => go('review', { reviewAsk: false })), 'review-not-now'),
    );
    ask.append(el('p', {}, REVIEW_ASK), actions);
    box.append(ask);
    return box;
  }
  box.append(keyed(button('Review', '', () => go('review-not-now', { reviewAsk: true })), 'review'));
  return box;
}

function chartTile(title, subtitle, chart) {
  const tile = el('div', { className: 'tile dash-chart' });
  tile.append(el('h3', {}, title), el('p', { className: 'dash-range' }, subtitle), chart);
  return tile;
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
  const d = donutModel(s.wins, s.losses);
  if (d) {
    sec.append(
      donut(d, s.winPct, 'win rate', s.winRate),
      donutKey([['Wins', s.wins, '', 'donut-pos'], ['Losses', s.losses, '', 'donut-neg']]),
    );
  } else {
    sec.append(el('p', { className: 'dash-review-line' }, s.winRate));
  }
  sec.append(
    line('Average win', s.avgWin, s.avgWinSign),
    line('Average loss', s.avgLoss, s.avgLossSign),
  );
  for (const b of s.breakdowns) {
    if (b.rows.length) sec.append(el('h4', {}, b.title), rowList(b.rows));
  }
  return sec;
}
