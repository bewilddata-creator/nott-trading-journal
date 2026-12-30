// Form controls of the Trade logging page. Every builder works on the view being mounted
// (module-level v, set by mountForm); changes go back through the view's hooks
// (v.changed, v.touch, v.renderErrors, v.enqueue, v.onSave, v.onCancel, v.onDelete).
import {
  TRADE_RULES, sizeLabel, sizeSummary, listOptions, findListValue, instrumentBelongs, isActiveRow, pnlInputSign,
} from '../trades/model.js';
import { bindNumberInput } from '../ui/number-input.js';
import { el, button } from '../ui/dom.js';
import { card, seg } from '../ui/kit.js';

const NUM = {
  entry_price: { decimals: 2, maxDecimals: 10 },
  exit_price: { decimals: 2, maxDecimals: 10 },
  total_vol: { decimals: 4, maxDecimals: 10 },
  // Money is stored at 2 decimals.
  profit_loss: { decimals: 2, maxDecimals: 2, allowNegative: true },
};
const SIZE_NUM = { decimals: 0, maxDecimals: 2 };

let v = null;

export function mountForm(view) {
  v = view;
  const f = v.form;
  Object.assign(v, { touched: new Set(), showAll: false, errEls: {}, focusEls: {}, selects: {}, lastOpenDate: f.date_opened });
  const section = (title, side, ...children) => {
    const node = card({ title, side });
    node.append(...children);
    return node;
  };
  const group = (className, ...children) => {
    const node = el('div', { className });
    node.append(...children);
    return node;
  };

  // Position
  const market = listSelect('market');
  const name = listSelect('instrument');
  const type = choice('type', [['LONG', 'Long'], ['SHORT', 'Short']]);
  const status = choice('status', [['closed', 'Closed today'], ['open', 'Still open']], { onPick: () => showClosedFields() });
  const position = section('Position', null,
    group('g3',
      field('Market', market, 'market', null, addControl('market', '+ Add')),
      field('Name', name, 'instrument', null, addControl('instrument', '+ Add')),
      field('Date opened', textInput('date_opened', 'date'), 'date_opened')),
    group('g2', field('Type', type, 'type'), field('Status', status, 'status')));

  // Size
  v.sizesHost = el('div', { className: 'size-rows' });
  v.sizeSummary = el('small', { className: 'size-summary' });
  v.addSize = button('+ Add size', 'btn sm add-size', () => {
    v.form.sizes.push({ date: v.ctx.today, size: '' });
    renderSizes();
    v.changed('sizes');
    v.focusEls[`sizes.${v.form.sizes.length - 1}`]?.focus();
  });
  const sizes = section('Size (USDT)', null, v.sizesHost, errEl('sizes'), v.addSize);
  sizes.querySelector('h2').append(v.sizeSummary);
  renderSizes();

  // Numbers (Nott's order, 29 Dec 2026): Entry | Exit, then Total coin, Profit/loss, Date sold.
  // Exit, Profit/loss, Date sold and the partial-close hint show only for a closed trade.
  const pl = numberInput('profit_loss');
  const paintPl = () => { pl.dataset.sign = pnlInputSign(pl.value); };
  pl.addEventListener('input', paintPl);
  pl.addEventListener('blur', paintPl);
  paintPl();
  const closedOnly = (node) => { node.classList.add('closed-only'); return node; };
  const entry = numberInput('entry_price');
  const exit = numberInput('exit_price');
  const coin = numberInput('total_vol');
  entry.placeholder = 'e.g. 96,420.00';
  exit.placeholder = 'e.g. 97,105.50';
  coin.placeholder = 'e.g. 0.0207';
  pl.placeholder = 'e.g. −146.50';
  v.closedEls = [
    closedOnly(field('Exit price', exit, 'exit_price')),
    closedOnly(field('Profit / loss', pl, 'profit_loss', 'Fees already included')),
    closedOnly(field('Date sold', textInput('date_sold', 'date'), 'date_sold')),
    closedOnly(el('p', { className: 'field-hint' }, 'Partial close? Log the closed part as a separate trade')),
  ];
  const [exitF, plF, soldF, partialHint] = v.closedEls;
  const numbers = section('Prices and result', null,
    group('g3',
      field('Entry price (avg)', entry, 'entry_price'), exitF,
      field('Total coin', coin, 'total_vol', 'Amount of coin received')),
    group('g2', plF, soldF),
    partialHint);
  showClosedFields();

  // Plan
  const plan = section('Plan', null, group('g2',
    field('Strategy', listSelect('strategy'), 'strategy', null, addControl('strategy', '+ New')),
    field('Rule break', choice('rule_break', TRADE_RULES.rule_break), 'rule_break')));

  // Feelings
  const feelings = section('Feelings', 'optional',
    field('Before going in', textArea('feeling_before', 'e.g. Calm, waited for the retest'), 'feeling_before'),
    field('During the position', textArea('feeling_during', 'e.g. Nervous when it dipped under entry'), 'feeling_during'),
    field('After closing', textArea('feeling_after', 'e.g. Glad I kept to the plan'), 'feeling_after'));

  // Grade: tapping the picked grade again clears it.
  const grades = choice('grade', [['green', 'Good'], ['yellow', 'Medium'], ['red', 'Bad']], { clearable: true });
  const gradeNote = textInput('grade_note');
  gradeNote.placeholder = 'e.g. Followed every rule';
  const gradeField = field('Grade', grades, 'grade');
  gradeField.classList.add('grade-field'); // the card's title already says it
  const grade = section('Grade', 'optional', gradeField, field('Grade note', gradeNote, 'grade_note'));

  // Floating save bar, with messages about its buttons (e.g. why Delete was refused) under it.
  v.draftEl = el('span', { className: 'draft-note' }, draftNote());
  v.savedEl = el('span', { className: 'saved', role: 'status' });
  v.saveButton = button(f.isNew ? 'Save trade' : 'Save changes', 'btn pri', v.onSave);
  const bar = group('savebar',
    group('savebar-text', v.draftEl, v.savedEl),
    button('Cancel', 'btn', v.onCancel),
    v.saveButton);
  if (!f.isNew) bar.append(button('Delete trade', 'btn danger', v.onDelete));
  v.actionMsgEl = el('p', { className: 'form-alert alert-text', role: 'alert' });

  v.formHost.replaceChildren(position, sizes, numbers, plan, feelings, grade, group('savewrap', bar, v.actionMsgEl));
  refreshSelects();
  v.renderErrors();
}

// What the save bar says about the draft: nothing until there is something to keep.
export function draftNote(view = v) {
  return view.dirty ? 'Draft kept on this device' : '';
}

function field(label, control, key, hint, extra) {
  const wrap = el('div', { className: 'field' });
  const isGroup = control.getAttribute('role') === 'group';
  if (isGroup) {
    const id = `tf-${key}-label`;
    wrap.append(el('span', { className: 'label', id }, label));
    control.setAttribute('aria-labelledby', id);
  } else {
    control.id = `tf-${key}`;
    wrap.append(el('label', { htmlFor: control.id }, label));
  }
  if (extra) {
    const line = el('div', { className: 'with-add' });
    line.append(control, extra);
    wrap.append(line);
  } else {
    wrap.append(control);
  }
  if (hint) wrap.append(el('p', { className: 'field-hint' }, hint));
  wrap.append(errEl(key));
  return wrap;
}

function errEl(key) {
  const p = el('p', { className: 'field-error' });
  p.dataset.key = key;
  v.errEls[key] = p;
  return p;
}

function textInput(key, type = 'text') {
  const i = el('input', { type, value: v.form[key] ?? '' });
  i.addEventListener('input', () => { v.form[key] = i.value; v.changed(key); });
  i.addEventListener('blur', () => v.touch(key));
  v.focusEls[key] = i;
  return i;
}

function numberInput(key, opts = NUM[key], get = () => v.form[key], set = (x) => { v.form[key] = x; }, errKey = key) {
  const i = el('input', { type: 'text', value: get() ?? '' });
  bindNumberInput(i, opts);
  i.addEventListener('input', () => { set(i.value); v.changed(errKey); });
  // Runs after bindNumberInput's own blur, which pads the decimals.
  i.addEventListener('blur', () => {
    if (get() !== i.value) { set(i.value); v.scheduleDraft(); }
    v.touch(errKey);
  });
  v.focusEls[errKey] = i;
  return i;
}

function textArea(key, placeholder) {
  const t = el('textarea', { rows: 2, value: v.form[key] ?? '', placeholder });
  t.addEventListener('input', () => { v.form[key] = t.value; v.changed(key); });
  t.addEventListener('blur', () => v.touch(key));
  v.focusEls[key] = t;
  return t;
}

function showClosedFields() {
  for (const node of v.closedEls ?? []) node.hidden = v.form.status !== 'closed';
}

// A sliding switch bound to one form value. Each button carries its value as a class (pick-LONG),
// for the colour of the pressed one.
function choice(key, options, { onPick, clearable = false } = {}) {
  const g = seg(options, v.form[key], (value) => {
    v.form[key] = value;
    onPick?.();
    v.changed(key);
  }, { clearable });
  const buttons = g.querySelectorAll('button');
  buttons.forEach((b, i) => {
    const option = options[i];
    b.classList.add(`pick-${String(Array.isArray(option) ? option[0] : option).replaceAll(' ', '-')}`);
  });
  g.classList.add(`seg-${key}`);
  v.focusEls[key] = buttons[0];
  return g;
}

function listSelect(key) {
  const sel = el('select');
  sel.addEventListener('change', () => {
    v.form[key] = sel.value;
    if (key === 'market' && !instrumentBelongs(v.ctx.data.lists, v.form.instrument, v.form.market)) v.form.instrument = '';
    if (key === 'market') refreshSelects();
    v.touch(key);
    v.changed(key);
  });
  v.selects[key] = sel;
  v.focusEls[key] = sel;
  return sel;
}

// Options are rebuilt only when they change, so an open dropdown is left alone.
function fillSelect(sel, values, current) {
  const sig = JSON.stringify(values);
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    const opts = [el('option', { value: '' }, 'Choose…')];
    for (const val of values) opts.push(el('option', { value: val }, val));
    sel.replaceChildren(...opts);
  }
  if (sel.value !== current) sel.value = current;
}

export function refreshSelects(view = v) {
  v = view;
  const lists = v.ctx.data.lists;
  const f = v.form;
  fillSelect(v.selects.market, listOptions(lists, 'market', { keep: f.market }), f.market);
  fillSelect(v.selects.instrument, listOptions(lists, 'instrument', { parent: f.market, keep: f.instrument }), f.instrument);
  fillSelect(v.selects.strategy, listOptions(lists, 'strategy', { keep: f.strategy }), f.strategy);
}

// "+ Add" / "+ New": an inline text input that adds a value to the list and selects it.
function addControl(list, label) {
  const wrap = el('div', { className: 'add-control' });
  const box = el('div', { className: 'add-box', hidden: true });
  const input = el('input', { type: 'text', maxLength: TRADE_RULES.textMax, 'aria-label': `New ${list === 'instrument' ? 'name' : list}` });
  const add = () => {
    const value = input.value.trim();
    if (!value) return;
    const parent = list === 'instrument' ? String(v.form.market || '').trim() : '';
    if (list === 'instrument' && !parent) {
      v.errEls.instrument.textContent = 'Pick a market first';
      return;
    }
    const lists = v.ctx.data.lists;
    const existing = findListValue(lists, list, value);
    const chosen = existing ? String(existing.value).trim() : value;
    v.form[list] = chosen;
    if (list === 'market' && !instrumentBelongs(lists, v.form.instrument, chosen)) v.form.instrument = '';
    // The backend dedupes case-insensitively and re-activates an inactive value.
    if (!existing || !isActiveRow(existing)) {
      if (!v.enqueue('list.add', { list, value: chosen, parent })) return;
    }
    input.value = '';
    box.hidden = true;
    refreshSelects();
    v.changed(list);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    if (e.key === 'Escape') box.hidden = true;
  });
  box.append(input, button('Add', 'btn sm', add));
  wrap.append(button(label, 'link', () => {
    box.hidden = !box.hidden;
    if (!box.hidden) input.focus();
  }), box);
  return wrap;
}

export function renderSizes(view = v) {
  v = view;
  for (const k of Object.keys(v.errEls)) if (k.startsWith('sizes.')) delete v.errEls[k];
  for (const k of Object.keys(v.focusEls)) if (k.startsWith('sizes.')) delete v.focusEls[k];
  const rows = v.form.sizes.map((s, i) => {
    const row = el('div', { className: 'size-row' });
    const date = el('input', { type: 'date', value: s.date ?? '', 'aria-label': `${sizeLabel(i)} date` });
    date.addEventListener('input', () => { s.date = date.value; v.form.datesPicked = true; v.changed('sizes'); });
    date.addEventListener('blur', () => v.touch('sizes'));
    const size = numberInput(null, SIZE_NUM, () => s.size, (x) => { s.size = x; }, `sizes.${i}`);
    size.setAttribute('aria-label', `${sizeLabel(i)} size`);
    row.append(el('span', { className: 'size-label' }, sizeLabel(i)), date, size);
    if (v.form.sizes.length > 1) {
      row.append(button('Remove', 'btn sm', () => {
        v.form.sizes.splice(i, 1);
        renderSizes();
        v.changed('sizes');
      }));
    }
    row.append(errEl(`sizes.${i}`));
    return row;
  });
  v.sizesHost.replaceChildren(...rows);
  v.addSize.hidden = v.form.sizes.length >= TRADE_RULES.sizesMax;
  v.sizeSummary.textContent = sizeSummary(v.form.sizes);
}
