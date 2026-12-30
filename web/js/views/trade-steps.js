// The phone's Log trade: the same controls as the laptop form (trade-form.js), in four steps with a
// Back / Next dock. All four steps are built at once and only shown or hidden, so nothing typed is
// ever rebuilt by moving between them or by new data. The step is v.step.
import { TRADE_RULES, validateTrade, openPositions, nameKey, typeLabel } from '../trades/model.js';
import { STEPS, firstErrorStep, stepErrors, stepFacts } from '../trades/steps.js';
import { el, button } from '../ui/dom.js';
import { card, chips, seg, placeThumb } from '../ui/kit.js';
import {
  bindView, refreshSelects, pickValue, field, textInput, choice, addControl, addParts,
  sizeControls, numberFields, feelingFields, gradeNoteField, statusChoice, draftNote,
} from './trade-form.js';
import { editHash } from './trades-panel.js';

const STEP_GUARD_MS = 400;

export function mountSteps(v) {
  bindView(v);
  const box = (className, ...children) => {
    const node = el('div', { className });
    node.append(...children);
    return node;
  };

  // 1: Position
  const open = openChips(v);
  const position = [
    open,
    field('Market', marketSwitch(v), 'market', null, addControl('market', '+ Add')),
    listChips(v, 'instrument', 'Name'),
    field('Type', choice('type', [['LONG', 'Long'], ['SHORT', 'Short']]), 'type'),
    field('Status', statusChoice(), 'status'),
    field('Date opened', textInput('date_opened', 'date'), 'date_opened'),
  ];

  // 2: Sizes and result
  const sizes = sizeControls();
  const sizesTitle = box('sizes-title', el('span', {}, 'Size (USDT)'), v.sizeSummary);
  const n = numberFields();
  const result = [box('field', sizesTitle, ...sizes), box('pair', n.entry, n.exit), n.coin, n.pl, n.sold, n.partialHint];

  // 3: Plan and feelings
  const feelings = feelingFields();
  for (const f of feelings) f.querySelector('label').append(el('small', {}, ' optional'));
  const plan = [
    listChips(v, 'strategy', 'Strategy'),
    field('Rule break', choice('rule_break', TRADE_RULES.rule_break), 'rule_break'),
    ...feelings,
  ];

  // 4: Grade
  const facts = el('div', { className: 'facts' });
  v.paintFacts = () => facts.replaceChildren(...stepFacts(v.form).map(([label, value]) =>
    box('', el('span', {}, label), el('b', {}, value))));
  v.paintFacts();
  const grade = [field('How well did you trade it?', gradeButtons(v), 'grade'), gradeNoteField(), facts];

  const sections = [position, result, plan, grade].map((nodes) => box('step', ...nodes));
  const stepCard = card();
  stepCard.append(...sections);

  const bars = box('steps', ...STEPS.map(() => el('i')));
  bars.setAttribute('aria-hidden', 'true');
  const count = el('p', { 'aria-live': 'polite' });
  v.draftEl = el('span', { className: 'draft-note' }, draftNote(v));
  v.savedEl = el('span', { className: 'saved', role: 'status' });
  const head = box('step-head', count, button('Cancel', 'link', v.onCancel), box('step-note', v.draftEl, v.savedEl));

  const back = button('Back', 'btn back', () => go(v.step - 1));
  // A double tap on the last Next would land on Save: taps right after a step change are ignored.
  let steppedAt = -Infinity;
  const next = button('', 'btn pri', () => {
    if (performance.now() - steppedAt < STEP_GUARD_MS) return;
    if (v.step < STEPS.length - 1) forward();
    else v.onSave();
  });
  const remove = v.form.isNew ? null : button('Delete trade', 'btn danger', v.onDelete);
  v.saveButton = next;
  v.actionMsgEl = el('p', { className: 'form-alert alert-text', role: 'alert' });

  function paint() {
    const last = v.step === STEPS.length - 1;
    sections.forEach((s, i) => { s.hidden = i !== v.step; });
    [...bars.children].forEach((bar, i) => bar.classList.toggle('done', i <= v.step));
    count.replaceChildren(`Step ${v.step + 1} of ${STEPS.length} · `, el('b', {}, STEPS[v.step]));
    back.hidden = v.step === 0;
    next.textContent = !last ? 'Next' : v.form.isNew ? 'Save trade' : 'Save changes';
    if (remove) remove.hidden = !last;
    v.actionMsgEl.textContent = '';
    v.panel.hidden = v.step !== 0; // "Logged on" belongs to the first step
    // A switch that was hidden takes its place without sliding there.
    for (const group of sections[v.step].querySelectorAll('.seg')) placeThumb(group, true);
  }

  function go(step) {
    sections[step].classList.toggle('back', step < v.step);
    v.step = step;
    steppedAt = performance.now();
    paint();
    window.scrollTo(0, 0);
  }

  function focusError() {
    const first = [...sections[v.step].querySelectorAll('.field-error')].find((p) => p.textContent);
    const control = v.focusEls[first?.dataset.key];
    control?.focus({ preventScroll: true });
    control?.closest('.field, .size-row')?.scrollIntoView({ block: 'center' });
  }

  // Next stays on a step with something missing, and says what.
  function forward() {
    const errors = Object.keys(stepErrors(validateTrade(v.form), v.step));
    if (!errors.length) return go(v.step + 1);
    for (const key of errors) v.touched.add(key.startsWith('sizes') ? 'sizes' : key);
    v.renderErrors();
    focusError();
  }

  // Save with something missing: to the first step that needs it.
  v.showErrors = (errors) => {
    const step = firstErrorStep(errors);
    if (step !== v.step) go(step);
    focusError();
  };

  v.formHost.replaceChildren(bars, head, stepCard);
  v.dock.replaceChildren(v.actionMsgEl, box('dock', back, next, ...(remove ? [remove] : [])));
  paint();
  refreshSelects(v);
  v.renderErrors();
}

// Open positions as chips; a tap opens that trade. Redrawn (by v.paintOpen) only when they change.
function openChips(v) {
  const list = el('div');
  const wrap = el('div', { className: 'field' });
  wrap.append(el('span', { className: 'lb label' }, 'Close an open position'), list);
  let drawn = null;
  v.paintOpen = () => {
    const options = openPositions(v.ctx.data, v.ctx.today).map(({ trade, daysHeld }) =>
      [trade.id, `${nameKey(trade)} · ${typeLabel(trade.type)} · ${daysHeld}d`]);
    const sig = JSON.stringify(options);
    if (sig === drawn) return;
    drawn = sig;
    if (!options.length) {
      list.replaceChildren(el('p', { className: 'field-hint' }, 'No open positions'));
      return;
    }
    const group = chips(options, v.id, (id) => v.ctx.navigate(editHash(id)));
    group.setAttribute('aria-label', 'Open positions');
    list.replaceChildren(group);
  };
  v.paintOpen();
  return wrap;
}

// A list value as chips (all of them shown, wrapping) with "+ Add" as the last one.
function listChips(v, key, label) {
  const group = el('div', { className: 'chips wrap', role: 'group' });
  const { toggle, box } = addParts(key, '+ Add', 'add-chip');
  let drawn = null;
  group._fill = (values, current) => {
    const sig = JSON.stringify(values);
    if (sig !== drawn) {
      drawn = sig;
      group.replaceChildren(...chips(values, current, (value) => pickValue(key, value)).children, toggle);
      v.focusEls[key] = group.firstElementChild;
      // The new button takes over the error state of the one it replaces.
      v.focusEls[key].setAttribute('aria-invalid', String(!!v.errEls[key]?.textContent));
    }
    [...group.children].forEach((b, i) => {
      if (b !== toggle) b.setAttribute('aria-pressed', String(values[i] === current));
    });
  };
  v.selects[key] = group;
  return field(label, group, key, null, box);
}

// The market as a sliding switch, rebuilt when the list of markets changes.
function marketSwitch(v) {
  const host = el('div', { className: 'seg-host', role: 'group' });
  let drawn = null;
  host._fill = (values, current) => {
    const sig = JSON.stringify([values, current]);
    if (sig === drawn) return;
    const same = drawn && JSON.stringify(values) === JSON.stringify(JSON.parse(drawn)[0]);
    drawn = sig;
    if (same) {
      const buttons = host.querySelectorAll('button');
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(values[i] === current)));
      placeThumb(host.firstElementChild);
      return;
    }
    host.replaceChildren(seg(values, current, (value) => pickValue('market', value)));
    v.focusEls.market = host.querySelector('button');
  };
  v.selects.market = host;
  return host;
}

// Three big buttons; tapping the picked one clears the grade.
function gradeButtons(v) {
  const options = [['green', 'Good'], ['yellow', 'Medium'], ['red', 'Bad']];
  const group = chips(options, v.form.grade, (value) => {
    v.form.grade = value;
    v.changed('grade');
  }, { clearable: true });
  group.className = 'grades';
  [...group.children].forEach((b, i) => { b.dataset.v = options[i][1]; });
  v.focusEls.grade = group.firstElementChild;
  return group;
}
