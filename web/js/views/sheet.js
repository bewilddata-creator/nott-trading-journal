// Sheet page: the filter bar and a read-only table of trades.
// The filter bar is built once per visit. Later data and filter changes only rebuild the
// count line and the table body (and refresh select options in place), so typing in the
// search box never loses focus or caret.
import { sheetRows, sheetYears } from '../sheet/model.js';
import { listOptions } from '../trades/model.js';
import { formatNumber } from '../format.js';
import { el } from '../ui/dom.js';

const COLUMNS = [
  'Name', 'Date sold', 'Type', 'Sizes', 'Total size', 'Total vol', 'Strategy', 'Rule break?', 'Entry (avg)', 'Exit',
  'Profit / loss', 'Carry fees', 'Net', 'Before going in', 'During the position', 'After closing', 'Grade', 'Edit',
];
const NUMERIC = new Set([3, 4, 5, 8, 9, 10, 11, 12]);
const GRADE_WORD = { green: 'Good', yellow: 'Medium', red: 'Bad' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const GRADES = [['', 'All'], ['green', 'Green'], ['yellow', 'Yellow'], ['red', 'Red'], ['none', 'No grade']];
const TYPES = [['', 'All'], ['LONG', 'LONG'], ['SHORT', 'SHORT']];

let v = null; // the mounted view

export function renderSheet(root, { data, state, setState }) {
  if (!v || v.root !== root || !v.bar.isConnected) build(root);
  v.data = data;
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
  const search = el('input', { type: 'search', placeholder: 'Search trades', autocomplete: 'off' });
  search.setAttribute('aria-label', 'Search trades');
  search.oninput = () => v.setState({ search: search.value });

  const bar = el('div', { className: 'sheet-filters' });
  bar.append(
    labelled('Year', sel.year), labelled('Search', search), labelled('Market', sel.market), labelled('Name', sel.instrument),
    labelled('Grade', sel.grade), labelled('Type', sel.type), labelled('Month', sel.month),
  );

  const count = el('p', { className: 'sheet-count hint' });
  const tbody = el('tbody');
  const thead = el('thead');
  const hr = el('tr');
  COLUMNS.forEach((c, i) => hr.append(el('th', { scope: 'col', className: NUMERIC.has(i) ? 'num' : '' }, c)));
  thead.append(hr);
  const table = el('table', { className: 'sheet-table' });
  table.append(thead, tbody);
  const box = el('div', { className: 'sheet-scroll' });
  box.append(table);

  const tile = el('section', { className: 'tile sheet' });
  tile.append(el('h2', {}, 'Sheet'), bar, count, box);
  root.replaceChildren(tile);
  v = { root, bar, sel, search, count, tbody, data: null, state: null, setState: null };
}

function refresh() {
  const { data, state, sel } = v;
  const years = sheetYears(data, state.year);
  fillOptions(sel.year, years.map((y) => [String(y), String(y)]), String(state.year));
  fillOptions(sel.market, [['', 'All'], ...marketValues(data).map((m) => [m, m])], state.market);
  fillOptions(sel.instrument, [['', 'All'], ...nameValues(data, state.market).map((n) => [n, n])], state.instrument);
  fillOptions(sel.grade, GRADES, state.grade);
  fillOptions(sel.type, TYPES, state.type);
  fillOptions(sel.month, [['', 'All'], ...MONTHS.map((m, i) => [String(i + 1), m])], state.month === '' ? '' : String(state.month));
  if (v.search.value !== state.search) v.search.value = state.search;

  const rows = sheetRows(data, state);
  v.count.textContent = `${formatNumber(rows.length, 0)} ${rows.length === 1 ? 'trade' : 'trades'}`;
  if (rows.length === 0) {
    const td = el('td', { colSpan: COLUMNS.length, className: 'sheet-empty' }, 'No trades match');
    const tr = el('tr');
    tr.append(td);
    v.tbody.replaceChildren(tr);
    return;
  }
  v.tbody.replaceChildren(...rows.map(rowEl));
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

function pnlCell(text, sign) {
  return textCell(text, 'num pnl' + (sign === 'pos' ? ' pnl-pos' : sign === 'neg' ? ' pnl-neg' : ''));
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

function rowEl(r) {
  const tr = el('tr', { className: r.status === 'open' ? 'is-open' : '' });
  const edit = el('td', {});
  edit.append(el('a', { className: 'button-link', href: `#/trades/${encodeURIComponent(r.id)}` }, 'Edit'));
  tr.append(
    textCell(r.name, 'name'), textCell(r.dateSold, 'nowrap'), textCell(r.type), textCell(r.sizes, 'num nowrap'),
    textCell(r.totalSize, 'num'), textCell(r.totalVol, 'num'), textCell(r.strategy), textCell(r.ruleBreak),
    textCell(r.entry, 'num'), textCell(r.exit, 'num'),
    pnlCell(r.pl, r.plSign), pnlCell(r.carryFees, r.carrySign), pnlCell(r.net, r.netSign),
    clipCell(r.before), clipCell(r.during), clipCell(r.after), gradeCell(r), edit,
  );
  return tr;
}
