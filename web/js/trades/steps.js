// The phone's Log trade in four steps: which field sits on which step, and the summary on the last.
import { sizeTotal, typeLabel, nameKey } from './model.js';
import { formatNumber } from '../format.js';

export const STEPS = ['Position', 'Sizes and result', 'Plan and feelings', 'Grade'];

const FIELD_STEPS = {
  market: 0, instrument: 0, type: 0, status: 0, date_opened: 0,
  sizes: 1, entry_price: 1, exit_price: 1, total_vol: 1, profit_loss: 1, date_sold: 1,
  strategy: 2, rule_break: 2, feeling_before: 2, feeling_during: 2, feeling_after: 2,
  grade: 3, grade_note: 3,
};

// key: a validateTrade key; 'sizes.2' counts as sizes. Anything unlisted shows on the first step.
export const stepOfField = (key) => FIELD_STEPS[String(key).split('.')[0]] ?? 0;

export function firstErrorStep(errors) {
  const steps = Object.keys(errors).map(stepOfField);
  return steps.length ? Math.min(...steps) : null;
}

export const stepErrors = (errors, step) =>
  Object.fromEntries(Object.entries(errors).filter(([key]) => stepOfField(key) === step));

// [label, value] pairs.
export function stepFacts(form) {
  const total = sizeTotal(form.sizes);
  return [
    ['Position', `${nameKey(form)} · ${typeLabel(form.type)}`],
    ['Total size', total ? formatNumber(total, 2) : '—'],
    ['Strategy', form.strategy || '—'],
    ['Rule break', form.rule_break],
  ];
}
