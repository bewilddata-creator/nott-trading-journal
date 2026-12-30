import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, stepOfField, firstErrorStep, stepErrors, stepFacts } from '../../web/js/trades/steps.js';
import { emptyForm } from '../../web/js/trades/model.js';

test('four named steps', () => {
  assert.deepEqual(STEPS, ['Position', 'Sizes and result', 'Plan and feelings', 'Grade']);
});

test('each field of the form belongs to its step', () => {
  const steps = [
    ['market', 'instrument', 'type', 'status', 'date_opened'],
    ['sizes', 'sizes.2', 'entry_price', 'exit_price', 'total_vol', 'profit_loss', 'date_sold'],
    ['strategy', 'rule_break', 'feeling_before', 'feeling_during', 'feeling_after'],
    ['grade', 'grade_note'],
  ];
  steps.forEach((keys, step) => keys.forEach((k) => assert.equal(stepOfField(k), step, k)));
});

test('firstErrorStep is the lowest step with an error', () => {
  assert.equal(firstErrorStep({ grade_note: 'x', profit_loss: 'y' }), 1);
  assert.equal(firstErrorStep({}), null);
});

test('stepErrors keeps only that step', () => {
  assert.deepEqual(stepErrors({ market: 'a', grade: 'b' }, 0), { market: 'a' });
  assert.deepEqual(stepErrors({ sizes: 'a', 'sizes.1': 'a', grade: 'b' }, 1), { sizes: 'a', 'sizes.1': 'a' });
});

test('stepFacts sums up the form', () => {
  const form = { ...emptyForm('2026-12-30'), instrument: 'BTC', type: 'SHORT', strategy: 'Breakout',
    sizes: [{ date: '2026-12-30', size: '1,500.00' }, { date: '2026-12-30', size: '500' }] };
  assert.deepEqual(stepFacts(form), [
    ['Position', 'BTC · Short'], ['Total size', '2,000.00'], ['Strategy', 'Breakout'], ['Rule break', 'No'],
  ]);
});

test('stepFacts shows a dash for what is not filled in yet', () => {
  assert.deepEqual(stepFacts(emptyForm('2026-12-30')).slice(0, 3), [
    ['Position', 'Crypto · Long'], ['Total size', '—'], ['Strategy', '—'],
  ]);
});
