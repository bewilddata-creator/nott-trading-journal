// Sheet page. Laptop: the filters in a card and a read-only table of trades under it.
// Phone (under 700px): search and quick chips that stay on top, the other filters in a bottom
// sheet, and a list of trades; tapping one opens its details.
// The filters are built once per visit (and again when the window crosses the two layouts). Later
// data and filter changes only rebuild the count line and the rows (and refresh select options in
// place), so typing in the search box never loses focus or caret.
import {
  sheetRows, sheetYears, periodInvalid, GRADE_WORD, QUICK_CHIPS, chipPatch, activeChip, setChips,
} from '../sheet/model.js';
import { listOptions } from '../trades/model.js';
import { formatNumber } from '../format.js';
import { el, button } from '../ui/dom.js';
import { attachTip, tipLine } from '../ui/tip.js';
import { card, chips, pill, sideTag, sideTone, gradePillTone, openSheet, closeSheet } from '../ui/kit.js';
import { watchCards, reducedMotion } from '../ui/motion.js';
import { isPhone } from '../ui/layout.js';
import { pnlSpan, signOf, signed } from '../ui/pnl.js';
import { openTradeDetails } from './trade-details.js';
import { svgEl } from './charts.js';

const COLUMNS = [
  'Name', 'Date sold', 'Type', 'Total size', 'Qty', 'Total coin', 'Days held', 'Net P&L', 'Profit / loss', 'Carry fees',
  'Strategy', 'Rule break?', 'Entry (avg)', 'Exit', 'Before going in', 'During the position', 'After closing', 'Grade', 'Edit',
];
const NUMERIC = new Set([3, 4, 5, 6, 7, 8, 9, 12, 13]);
const NET_COL = 7; // Net stands out: bold, its own faint column; P/L and Carry fees are secondary
const PERIODS = [['year', 'Year'], ['month', 'Month'], ['range', 'Date range'], ['all', 'All time']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GRADES = [['', 'All'], ['green', 'Good'], ['yellow', 'Medium'], ['red', 'Bad'], ['none', 'No grade']];
const TYPES = [['', 'All'], ['LONG', 'Long'], ['SHORT', 'Short']];
const PAGE = 30; // trades the phone list adds at a time
const SLIDE_STEP_MS = 35;
const SLIDE_MAX = 16; // rows after this one start together

let v = null; // the mounted view
const openIds = new Set(); // trade ids whose sizes are unfolded; kept across refreshes

export function renderSheet(root, { data, today, state, setState, animate = false }) {
  const phone = isPhone();
  const fresh = !v || v.root !== root || v.phone !== phone || !v.page.isConnected;
  if (fresh) build(root, phone);
  v.data = data;
  v.today = today;
  v.state = state;
  v.setState = setState;
  const slide = fresh && animate && !reducedMotion();
  refresh(slide);
  if (fresh && !phone) watchCards(root, animate);
}

const distinct = (arr) => [...new Set(arr.filter((s) => typeof s === 'string' && s !== ''))];

function marketValues(data) {
  const fromTrades = (data.trades || []).map((t) => t.market);
  return distinct([...listOptions(data.lists, 'market'), ...fromTrades]).sort((a, b) => a.localeCompare(b));
}

function nameValues(data, market) {
  const trades = (data.trades || []).filter((t) => !market || t.market === market);
  return distinct(trades.map((t) => t.instrument)).sort((a, b) => a.localeCompare(b));
}

// Rebuild a select's options in place, keeping the selection (added if it is no longer listed).
function fillOptions(select, options, selected) {
  const opts = options.some(([val]) => val === selected) || selected === '' ? options : [...options, [selected, selected]];
  select.replaceChildren(...opts.map(([val, label]) => el('option', { value: val }, label)));
  select.value = selected;
}

function labelled(text, control) {
  const wrap = el('div', { className: 'field' });
  const label = el('label', {}, text);
  wrap.append(label, control);
  control.id ||= `sheet-${text.toLowerCase()}`;
  label.htmlFor = control.id;
  return wrap;
}

// Every filter control, the same on both layouts.
function controls() {
  const mk = (onchange) => {
    const s = el('select');
    s.onchange = () => onchange(s.value);
    return s;
  };
  const sel = {
    period: mk((x) => {
      if (x === 'month' && v.state.month === '') v.setState({ period: x, month: Number(String(v.today).slice(5, 7)) });
      else v.setState({ period: x });
    }),
    year: mk((x) => v.setState({ year: Number(x) })),
    market: mk((x) => {
      const keep = nameValues(v.data, x).includes(v.state.instrument);
      v.setState(keep ? { market: x } : { market: x, instrument: '' });
    }),
    instrument: mk((x) => v.setState({ instrument: x })),
    grade: mk((x) => v.setState({ grade: x })),
    type: mk((x) => v.setState({ type: x })),
    month: mk((x) => v.setState({ month: x === '' ? '' : Number(x) })),
  };
  const fromIn = el('input', { type: 'date' });
  const toIn = el('input', { type: 'date' });
  fromIn.onchange = () => v.setState({ from: fromIn.value });
  toIn.onchange = () => v.setState({ to: toIn.value });
  const search = el('input', { type: 'search', placeholder: 'Search trades', autocomplete: 'off' });
  search.setAttribute('aria-label', 'Search trades');
  search.oninput = () => v.setState({ search: search.value });

  const period = [
    labelled('Period', sel.period), labelled('Year', sel.year), labelled('Month', sel.month),
    labelled('From', fromIn), labelled('To', toIn),
  ];
  const fields = { year: period[1], month: period[2], from: period[3], to: period[4] };
  const what = [labelled('Market', sel.market), labelled('Name', sel.instrument), labelled('Grade', sel.grade)];
  return { sel, fields, fromIn, toIn, search, period, what };
}

function build(root, phone) {
  if (v?.filtersOpen) closeSheet({ byRoute: true }); // the other layout has no use for it
  const c = controls();
  v = { ...c, root, phone, data: null, today: '', state: null, setState: null };
  if (phone) buildPhone(c);
  else buildLaptop(c);
  root.replaceChildren(v.page);
}

function buildLaptop({ sel, search, period, what }) {
  const searchField = labelled('Search', search);
  searchField.classList.add('search-field');
  const bar = el('div', { className: 'sheet-filters' });
  bar.append(...period, searchField, ...what, labelled('Type', sel.type));
  const filters = card({ className: 'sheet-filter-card' });
  filters.append(bar);

  const hello = el('div', { className: 'hello' });
  const words = el('div');
  words.append(el('h1', {}, 'Sheet'), el('p', {}, 'Every trade in one table. Scroll sideways for the rest of the columns.'));
  hello.append(words);

  const tbody = el('tbody');
  const thead = el('thead');
  const hr = el('tr');
  COLUMNS.forEach((col, i) => hr.append(el('th', { scope: 'col', className: (NUMERIC.has(i) ? 'num' : '') + (i === NET_COL ? ' net-col' : '') }, col)));
  thead.append(hr);
  const table = el('table', { className: 'sheet-table' });
  table.append(thead, tbody);
  const box = el('div', { className: 'sheet-scroll' });
  box.append(table);

  const trades = card({ title: 'Trades', className: 'sheet-trades' });
  const count = el('small', { className: 'sheet-count', 'aria-live': 'polite' });
  trades.querySelector('h2').append(count);
  trades.append(box);

  const page = el('div', { className: 'sheet-page' });
  page.append(hello, filters, trades);
  Object.assign(v, { page, count, tbody });
}

function buildPhone({ search, period, what }) {
  search.placeholder = 'Search name, strategy';
  const filtersBtn = button('Filters', 'btn', () => {
    const title = el('h2', { id: 'bsheet-title' }, 'Filters');
    const bar = el('div', { className: 'sheet-filters' });
    bar.append(...period, ...what);
    v.filtersOpen = true;
    openSheet([title, bar, button('Done', 'btn pri wide', () => closeSheet())], { onClose: () => { v.filtersOpen = false; } });
  });
  const top = el('div', { className: 'sheet-search' });
  top.append(search, filtersBtn);
  // Tapping the pressed chip again goes back to All.
  const quick = chips(QUICK_CHIPS, 'All', (chip) => v.setState(chipPatch(chip === activeChip(v.state) ? 'All' : chip)));
  const stick = el('div', { className: 'sheet-stick' });
  stick.append(top, quick);

  const count = el('p', { className: 'sheet-count', 'aria-live': 'polite' });
  const list = el('ul', { className: 'list' });
  const more = button('', 'btn sm wide', () => {
    v.limit += PAGE;
    refresh();
  });
  // Not a .card: a card this tall would never come far enough into view to show.
  const box = el('div', { className: 'sheet-list' });
  box.append(list, more);

  const page = el('div', { className: 'sheet-page' });
  page.append(stick, count, box);
  Object.assign(v, { page, count, list, more, quick, limit: PAGE, filterKey: '' });
}

// The count and the total net of what is listed (open trades have none).
function fillCount(rows) {
  if (periodInvalid(v.state)) {
    v.count.textContent = 'From is after To';
    return;
  }
  const total = rows.reduce((sum, r) => sum + (r.netCents ?? 0), 0);
  const parts = [`${formatNumber(rows.length, 0)} ${rows.length === 1 ? 'trade' : 'trades'} · `, pnlSpan(signed(total), signOf(total))];
  if (v.phone) {
    // When no chip says what is filtered, the line names the filters.
    if (activeChip(v.state) === null) {
      const names = setChips(v.state);
      if (v.state.grade === 'none') names.push('No grade');
      parts.push(` · ${names.join(', ')}`);
    }
  }
  v.count.replaceChildren(...parts);
}

function slideIn(node, i) {
  node.classList.add('slide');
  node.style.animationDelay = `${Math.min(i, SLIDE_MAX) * SLIDE_STEP_MS}ms`;
}

function refresh(slide = false) {
  const { data, state, sel, phone } = v;
  const period = state.period || 'year';
  fillOptions(sel.period, PERIODS, period);
  v.fields.year.hidden = !(period === 'year' || period === 'month');
  v.fields.month.hidden = period !== 'month';
  v.fields.from.hidden = v.fields.to.hidden = period !== 'range';
  if (v.fromIn.value !== (state.from || '')) v.fromIn.value = state.from || '';
  if (v.toIn.value !== (state.to || '')) v.toIn.value = state.to || '';
  const years = sheetYears(data, state.year);
  fillOptions(sel.year, years.map((y) => [String(y), String(y)]), String(state.year));
  fillOptions(sel.market, [['', 'All'], ...marketValues(data).map((m) => [m, m])], state.market);
  fillOptions(sel.instrument, [['', 'All'], ...nameValues(data, state.market).map((n) => [n, n])], state.instrument);
  fillOptions(sel.grade, GRADES, state.grade);
  fillOptions(sel.type, TYPES, state.type);
  fillOptions(sel.month, [...MONTHS.map((m, i) => [String(i + 1), m])], state.month === '' ? '' : String(state.month));
  if (v.search.value !== state.search) v.search.value = state.search;

  // Wins / Losses is the phone's filter alone: the laptop has no control that would show it.
  const rows = sheetRows(data, phone ? state : { ...state, result: '' }, v.today);
  fillCount(rows);
  if (phone) fillList(rows, slide);
  else fillTable(rows, slide);
}

function fillTable(rows, slide) {
  if (rows.length === 0) {
    const td = el('td', { colSpan: COLUMNS.length, className: 'sheet-empty' }, 'No trades match');
    const tr = el('tr');
    tr.append(td);
    v.tbody.replaceChildren(tr);
    return;
  }
  const trs = rows.flatMap((r) => (openIds.has(r.id) && r.qty >= 2 ? [rowEl(r), ...sizeLineEls(r)] : [rowEl(r)]));
  if (slide) trs.forEach(slideIn);
  v.tbody.replaceChildren(...trs);
}

function fillList(rows, slide) {
  const chip = activeChip(v.state);
  [...v.quick.children].forEach((b, i) => b.setAttribute('aria-pressed', String(QUICK_CHIPS[i] === chip)));
  // A change of filter starts the list from the top again.
  const key = JSON.stringify(v.state);
  if (key !== v.filterKey) v.limit = PAGE;
  v.filterKey = key;

  const items = rows.slice(0, v.limit).map((r, i) => {
    const b = button('', 'li', () => openTradeDetails(r.trade, v.data, v.today));
    b.dataset.id = String(r.id);
    const name = el('span', { className: 'nm' }, String(r.name ?? ''));
    const when = r.status === 'open' ? 'Open' : r.dateSold;
    name.append(el('small', {}, [when, r.strategy, GRADE_WORD[r.grade]].filter(Boolean).join(' · ')));
    const end = el('span', { className: 'end' });
    if (r.net) end.append(pnlSpan(r.net, r.netSign));
    b.append(sideTag(String(r.type ?? '').toUpperCase()), name, end);
    const li = el('li');
    li.append(b);
    if (slide) slideIn(li, i);
    return li;
  });
  if (!items.length) items.push(el('li', { className: 'sheet-empty' }, 'No trades match'));
  // New rows replace the old ones: a focused row keeps the focus on its successor.
  const focused = v.list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  v.list.replaceChildren(...items);
  if (focused) v.list.querySelector(`button[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  const left = rows.length - items.length;
  v.more.hidden = left <= 0;
  v.more.textContent = `Show ${Math.min(PAGE, left)} more`;
}

function textCell(text, className = '') {
  const s = text == null ? '' : String(text);
  const td = el('td', { className }, s);
  return td;
}

function clipCell(text) {
  const s = text == null ? '' : String(text);
  const td = el('td', { className: 'clip' });
  const inner = el('div', { className: 'clamp' }, s);
  if (s) inner.title = s;
  td.append(inner);
  return td;
}

function pnlCell(text, sign, extra = '') {
  return textCell(text, 'num pnl' + (sign === 'pos' ? ' pnl-pos' : sign === 'neg' ? ' pnl-neg' : '') + (extra ? ` ${extra}` : ''));
}

// The grade's pill; a note, when there is one, is what the pill says.
function gradeCell(r) {
  const td = el('td', { className: 'clip grade-cell' });
  if (!GRADE_WORD[r.grade]) return td;
  const text = r.gradeNote ? String(r.gradeNote) : GRADE_WORD[r.grade];
  const inner = el('div', { className: `clamp pill ${gradePillTone(r.grade)}` }, text);
  inner.title = text;
  td.append(inner);
  return td;
}

function nameCell(r) {
  const td = el('td', { className: 'name' });
  if (r.qty >= 2) {
    const open = openIds.has(r.id);
    const b = el('button', { type: 'button', className: 'fold' }, open ? '\u25be' : '\u25b8');
    b.dataset.id = String(r.id);
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', open ? 'Hide sizes' : 'Show sizes');
    b.onclick = () => {
      if (openIds.has(r.id)) openIds.delete(r.id);
      else openIds.add(r.id);
      refresh();
      v.tbody.querySelector(`.fold[data-id="${CSS.escape(String(r.id))}"]`)?.focus();
    };
    td.append(b);
  }
  td.append(document.createTextNode(r.name == null ? '' : String(r.name)));
  if (r.held) td.append(' ', heldButton(r.held));
  return td;
}

// Clock and days, for a trade held at least one night; the pop-up gives the dates.
function heldButton(held) {
  const b = el('button', { type: 'button', className: 'held', 'aria-label': held.text });
  const icon = svgEl('svg', { viewBox: '0 0 16 16', width: 12, height: 12, class: 'held-icon', 'aria-hidden': 'true', focusable: 'false' });
  icon.append(svgEl('circle', { cx: 8, cy: 8, r: 6.25 }), svgEl('path', { d: 'M8 4.5V8l2.5 1.5' }));
  b.append(icon, el('span', { className: 'held-days' }, held.label));
  attachTip(b, () => tipLine(held.text.split(' · ')));
  return b;
}

function sizeLineEls(r) {
  return (r.sizeLines || []).map((l) => {
    const tr = el('tr', { className: 'size-line' });
    COLUMNS.forEach((_, i) => {
      tr.append(i === 1 ? textCell(l.date, 'nowrap') : i === 3 ? textCell(l.size, 'num') : textCell('', i === NET_COL ? 'net-col' : ''));
    });
    return tr;
  });
}

function typeCell(type) {
  const td = el('td');
  const tone = sideTone(type);
  if (tone) td.append(pill(tone === 'lg' ? 'Long' : 'Short', tone === 'lg' ? 'b' : 'o'));
  else td.textContent = type ?? '';
  return td;
}

function rowEl(r) {
  const tr = el('tr', { className: r.status === 'open' ? 'is-open' : '' });
  const edit = el('td', {});
  edit.append(el('a', { className: 'btn sm', href: `#/trades/${encodeURIComponent(r.id)}` }, 'Edit'));
  tr.append(
    nameCell(r), textCell(r.dateSold, 'nowrap'), typeCell(r.type), textCell(r.totalSize, 'num'), textCell(r.qty, 'num'),
    textCell(r.totalVol, 'num'), textCell(r.daysHeld, 'num'),
    pnlCell(r.net, r.netSign, 'net-col'), pnlCell(r.pl, r.plSign, 'secondary'), pnlCell(r.carryFees, r.carrySign, 'secondary'),
    textCell(r.strategy), textCell(r.ruleBreak), textCell(r.entry, 'num'), textCell(r.exit, 'num'),
    clipCell(r.before), clipCell(r.during), clipCell(r.after), gradeCell(r), edit,
  );
  return tr;
}
