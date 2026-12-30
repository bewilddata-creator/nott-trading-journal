// Dashboard page: page head with the period switch, the cards (CARDS, in order) and Review (always
// open on the laptop, two clicks on the phone). Under 700px the cards are views/dashboard-phone.js.
// Rebuilt on every data change; everything that must survive that (period, Review open,
// Edit groups draft) lives in `state` (main.js dashState), not in the DOM.
import { periodRange, quickRange, withCustomDate, customLabel, QUICK_PICKS } from '../analytics/periods.js';
import { sizeGroups } from '../analytics/size-groups.js';
import { CARDS, reviewGrid, showByType } from './dashboard-cards.js';
import { periodSummary } from '../analytics/pnl.js';
import { showNotice } from '../ui/notice.js';
import { hideTip, hoverCapable } from '../ui/tip.js';
import { keyed, focusNext, captureFocus, restoreAfterRender } from '../ui/focus.js';
import { plural } from '../ui/pnl.js';
import { seg, placeThumb } from '../ui/kit.js';
import { isPhone } from '../ui/layout.js';
import { phoneBody, showPickedBars } from './dashboard-phone.js';
import { watchCards } from '../ui/motion.js';
import { el, button } from '../ui/dom.js';

const STORE_FAILED = 'This change could not be stored on this device. Try again.';
const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']];
// The phone's switch has no room for "This …", and its Custom button keeps its name.
const PHONE_PERIODS = [['today', 'Today'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['custom', 'Custom']];
const REVIEW_ASK = 'Open review? It shows win rate and year and all-time totals.';

export function renderDashboard(root, { data, today, save, store, navigate, state, setState, animate }) {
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
  const phone = isPhone();
  const groups = sizeGroups(data, data.config, today);
  const rangeNow = () => periodRange(period, today, state.custom);
  const cardGrid = () => {
    const ctx = { data, today, period, range: rangeNow(), groups, enqueue, navigate, state, setState };
    if (phone) return phoneBody(ctx);
    const node = el('div', { className: 'grid dash-grid' });
    for (const c of CARDS) {
      if (c.id === 'by-type' && !showByType({ phone, hover: hoverCapable() })) continue;
      const card = c.render(ctx);
      if (card) node.append(card);
    }
    return node;
  };

  const page = el('div', { className: phone ? 'dashboard phone-dash' : 'dashboard' });
  const sub = el('p');
  const writeSub = () => {
    const range = rangeNow();
    const label = period === 'custom' ? customLabel(range, today) : PERIODS.find(([p]) => p === period)[1];
    const { trades } = periodSummary(data, range.from, range.to);
    sub.replaceChildren(el('b', {}, label), ` · ${plural(trades.length, 'trade', 'trades')}`);
  };
  writeSub();
  const switcher = periodSwitch(period, today, data, state, setState, phone);
  if (phone) {
    const stick = el('div', { className: 'stick' });
    stick.append(switcher);
    page.append(stick);
  } else page.append(...head(sub, switcher));
  let grid = cardGrid();
  if (period === 'custom' && state.customOpen) {
    // A typed or picked date redraws only the button text, the sub line and the cards: rebuilding the
    // date input would throw the keyboard back to its first segment and close a phone's date wheel.
    page.append(customRow(today, data, state, setState, () => {
      page.classList.remove('opening'); // the new tiles do not pop in again
      nameCustomButton(switcher.lastElementChild, rangeNow(), today, phone);
      writeSub();
      const next = cardGrid();
      hideTip();
      grid.replaceWith(next);
      grid = next;
      watchCards(next, false);
      showPickedBars(next);
    }));
  }
  page.append(grid, phone ? phoneReview(data, today, state, setState) : laptopReview(data, today));

  if (phone && animate) page.classList.add('opening'); // the stat tiles pop in
  // The same visit redrawn: strips scrolled sideways stay where they were.
  const scrolled = phone && !animate ? stripScrolls(root) : null;
  root.replaceChildren(page);
  slideThumb(switcher, lastPeriod, period);
  lastPeriod = period;
  restoreAfterRender(root, focus);
  watchCards(page, animate);
  showPickedBars(page);
  if (scrolled) stripScrolls(page, scrolled);
}

const STRIPS = ['.dash-strip', '.mbars.wide', '.stick .seg', '.dash-where .chips'];

// Reads how far each sideways strip is scrolled, or, given that, puts it back.
function stripScrolls(root, saved) {
  return STRIPS.map((selector, i) => {
    const node = root.querySelector?.(selector);
    if (node && saved?.[i] != null) node.scrollLeft = saved[i];
    return node?.scrollLeft;
  });
}

// The page is rebuilt on every change, so the thumb of the new switch starts under the period shown
// before and slides to the chosen one.
let lastPeriod = null;
function slideThumb(group, from, to) {
  if (!from || from === to) return;
  const press = (value) => {
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.focus === `period:${value}`));
  };
  press(from);
  placeThumb(group, true);
  press(to);
  placeThumb(group);
}

// Laptop head: the period switch on the left stays under the header while the page scrolls;
// the page title sits on the right of the same row (Nott, 30 Dec 2026).
function head(sub, switcher) {
  const bar = el('div', { className: 'dash-bar' });
  bar.append(switcher);
  const title = el('div', { className: 'hello dash-head' });
  const words = el('div');
  words.append(el('h1', {}, 'Dashboard'), sub);
  title.append(words);
  return [bar, title];
}

function periodSwitch(period, today, data, state, setState, phone) {
  // Custom opens its From / To row when chosen; tapping it again closes or reopens the row.
  const choose = (value) => {
    // Another period starts with its own latest bar picked.
    const fresh = value === period ? {} : { pickedBar: null };
    if (value !== 'custom') return setState({ ...fresh, period: value, customOpen: false });
    return setState({
      ...fresh,
      period: value,
      customOpen: period !== 'custom' || !state.customOpen,
      custom: state.custom || quickRange('last30', today, data),
    });
  };
  const group = seg(phone ? PHONE_PERIODS : PERIODS, period, choose, { label: 'Period', wide: true });
  group.querySelectorAll('button').forEach((b, i) => {
    const [value] = PERIODS[i];
    keyed(b, `period:${value}`);
    if (value === 'custom' && period === 'custom') {
      b.setAttribute('aria-expanded', String(!!state.customOpen));
      nameCustomButton(b, periodRange('custom', today, state.custom), today, phone);
    }
  });
  return group;
}

// While selected, the Custom button shows its range.
function nameCustomButton(b, range, today, phone) {
  const text = customLabel(range, today);
  if (!phone) b.textContent = text;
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
    picks.append(keyed(button(label, 'small', () => setState({ custom: quickRange(id, today, data), pickedBar: null })), `pick:${id}`));
  }
  row.append(dates, picks);
  return row;
}

// ---- Review: always open on the laptop ----

function sectionHead(heading) {
  const box = el('div', { className: 'sect' });
  box.append(heading, el('p', {}, 'All your trades, whatever period is picked above'));
  return box;
}

function laptopReview(data, today) {
  const box = el('section', { className: 'dash-review' });
  box.append(sectionHead(el('h2', {}, 'Review')), reviewGrid(data, today));
  return box;
}

// ---- Review on the phone: two deliberate clicks; closed on reload and when leaving the Dashboard ----

function phoneReview(data, today, state, setState) {
  // Each step replaces the clicked button, so focus moves on to the next step. The ask focuses
  // Not now (a held or repeated Enter must not open Review); the panel focuses its heading so
  // Review opens at its start.
  const go = (key, patch) => {
    focusNext(key);
    setState(patch);
  };
  const box = el('section', { className: 'dash-review' });
  if (state.reviewOpen) {
    box.append(
      sectionHead(keyed(el('h2', { tabIndex: -1 }, 'Review'), 'review-heading')),
      reviewGrid(data, today),
      keyed(button('Close review', '', () => go('review', { reviewOpen: false, reviewAsk: false })), 'review-close'),
    );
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
