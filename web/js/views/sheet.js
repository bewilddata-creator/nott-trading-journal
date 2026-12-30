// Sheet page: the filter bar and a read-only table of trades.
// The filter bar is built once per visit. Later data and filter changes only rebuild the
// count line and the table body (and refresh select options in place), so typing in the
// search box never loses focus or caret.
import { sheetRows, sheetYears, periodInvalid } from '../sheet/model.js';
import { listOptions } from '../trades/model.js';
import { formatNumber } from '../format.js';
import { el } from '../ui/dom.js';
import { attachTip, tipLine } from '../ui/tip.js';
import { svgEl } from './charts.js';

const COLUMNS = [
  'Name', 'Date sold', 'Type', 'Total size', 'Qty', 'Total coin', 'Days held', 'Net P&L', 'Profit / loss', 'Carry fees',
  'Strategy', 'Rule break?', 'Entry (avg)', 'Exit', 'Before going in', 'During the position', 'After closing', 'Grade', 'Edit',
];
const NUMERIC = new Set([3, 4, 5, 6, 7, 8, 9, 12, 13]);
const NET_COL = 7; // Net stands out: bold, its own faint column; P/L and Carry fees are secondary
const PERIODS = [['year', 'Year'], ['month', 'Month'], ['range', 'Date range'], ['all', 'All time']];
const GRADE_WORD = { green: 'Good', yellow: 'Medium', red: 'Bad' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GRADES = [['', 'All'], ['green', 'Green'], ['yellow', 'Yellow'], ['red', 'Red'], ['none', 'No grade']];
const TYPES = [['', 'All'], ['LONG', 'LONG'], ['SHORT', 'SHORT']];

let v = null; // the mounted view
const openIds = new Set(); // trade ids whose sizes are unfolded; kept across refreshes

export function renderSheet(root, { data, today, state, setState }) {
  if (!v || v.root !== root || !v.bar.isConnected) build(root);
  v.data = data;
  v.today = today;
  v.state = state;
  v.setState = setState;
  refresh();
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
  wrap.append(el('label', {}, text), control);
  return wrap;
}

function build(root) {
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

  const bar = el('div', { className: 'sheet-filters' });
  bar.append(
    labelled('Period', sel.period), labelled('Year', sel.year), labelled('Month', sel.month),
    labelled('From', fromIn), labelled('To', toIn), labelled('Search', search), labelled('Market', sel.market),
    labelled('Name', sel.instrument), labelled('Grade', sel.grade), labelled('Type', sel.type),
  );
  const fields = { year: sel.year.parentNode, month: sel.month.parentNode, from: fromIn.parentNode, to: toIn.parentNode };
  fields.year.className = fields.month.className = fields.from.className = fields.to.className = 'field';
  search.parentNode.classList.add('search-field');

  const count = el('p', { className: 'sheet-count hint' });
  const tbody = el('tbody');
  const thead = el('thead');
  const hr = el('tr');
  COLUMNS.forEach((c, i) => hr.append(el('th', { scope: 'col', className: (NUMERIC.has(i) ? 'num' : '') + (i === NET_COL ? ' net-col' : '') }, c)));
  thead.append(hr);
  const table = el('table', { className: 'sheet-table' });
  table.append(thead, tbody);
  const box = el('div', { className: 'sheet-scroll' });
  box.append(table);

  const tile = el('section', { className: 'tile sheet' });
  tile.append(el('h2', {}, 'Sheet'), bar, count, box);
  root.replaceChildren(tile);
  v = { root, bar, sel, fields, fromIn, toIn, search, count, tbody, data: null, today: '', state: null, setState: null };
}

function refresh() {
  const { data, state, sel } = v;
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

  const rows = sheetRows(data, state, v.today);
  v.count.textContent = periodInvalid(state)
    ? 'From is after To'
    : `${formatNumber(rows.length, 0)} ${rows.length === 1 ? 'trade' : 'trades'}`;
  if (rows.length === 0) {
    const td = el('td', { colSpan: COLUMNS.length, className: 'sheet-empty' }, 'No trades match');
    const tr = el('tr');
    tr.append(td);
    v.tbody.replaceChildren(tr);
    return;
  }
  v.tbody.replaceChildren(...rows.flatMap((r) => (openIds.has(r.id) && r.qty >= 2 ? [rowEl(r), ...sizeLineEls(r)] : [rowEl(r)])));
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

function gradeCell(r) {
  const td = el('td', { className: 'clip grade-cell' });
  if (!GRADE_WORD[r.grade]) return td;
  const text = r.gradeNote ? String(r.gradeNote) : GRADE_WORD[r.grade];
  td.classList.add('graded');
  td.style.background = `var(--grade-${r.grade})`;
  const inner = el('div', { className: 'clamp' }, text);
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

function rowEl(r) {
  const tr = el('tr', { className: r.status === 'open' ? 'is-open' : '' });
  const edit = el('td', {});
  edit.append(el('a', { className: 'button-link', href: `#/trades/${encodeURIComponent(r.id)}` }, 'Edit'));
  tr.append(
    nameCell(r), textCell(r.dateSold, 'nowrap'), textCell(r.type), textCell(r.totalSize, 'num'), textCell(r.qty, 'num'),
    textCell(r.totalVol, 'num'), textCell(r.daysHeld, 'num'),
    pnlCell(r.net, r.netSign, 'net-col'), pnlCell(r.pl, r.plSign, 'secondary'), pnlCell(r.carryFees, r.carrySign, 'secondary'),
    textCell(r.strategy), textCell(r.ruleBreak), textCell(r.entry, 'num'), textCell(r.exit, 'num'),
    clipCell(r.before), clipCell(r.during), clipCell(r.after), gradeCell(r), edit,
  );
  return tr;
}
