import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMin, formatNumber, formatSigned, fromCents, padDecimals, toCents, parseNumber, pasteResult, reformatTyping } from '../../web/js/format.js';

test('formatNumber groups and fixes decimals', () => {
  assert.equal(formatNumber(55524, 2), '55,524.00');
  assert.equal(formatNumber(0.25, 4), '0.2500');
  assert.equal(formatNumber(20000, 0), '20,000');
  assert.equal(formatNumber('', 2), '');
  assert.equal(formatNumber(null, 2), '');
  assert.equal(formatNumber(-684.07, 2), '−684.07');
  assert.equal(formatNumber(-1234.5, 2), '−1,234.50');
});

test('formatSigned', () => {
  assert.equal(formatSigned(25.555), '+25.56');
  assert.equal(formatSigned(-684.07), '−684.07');
  assert.equal(formatSigned(0), '0.00');
  assert.equal(formatSigned(-0.001), '0.00');
  assert.equal(formatSigned(1234.5), '+1,234.50');
  assert.equal(formatSigned(''), '');
  assert.equal(formatSigned(null), '');
});

test('parseNumber accepts valid input', () => {
  assert.equal(parseNumber('14,000'), 14000);
  assert.equal(parseNumber('1,234,567.5'), 1234567.5);
  assert.equal(parseNumber('-3.20'), -3.2);
  assert.equal(parseNumber('−684.07'), -684.07);
  assert.equal(parseNumber('14000'), 14000);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('   '), null);
});

test('parseNumber rejects invalid input', () => {
  for (const bad of ['14 000', '$1,000', '1,2,3', '1.2.3', 'abc', '-', '1,00', '12,3456']) {
    assert.ok(Number.isNaN(parseNumber(bad)), bad);
  }
});

test('reformatTyping regroups and tracks the caret', () => {
  const o = { decimals: 2 };
  assert.deepEqual(reformatTyping('14000', 5, o), { text: '14,000', caret: 6 });
  assert.equal(reformatTyping('1234.567', 8, o).text, '1,234.56');
  assert.equal(reformatTyping('-5', 2, { decimals: 2, allowNegative: false }).text, '5');
  assert.equal(reformatTyping('14000.', 6, o).text, '14,000.');
});

test('reformatTyping re-inserts a deleted comma, caret after the same digit', () => {
  // '14,000' with the comma deleted, caret between 4 and 0
  assert.deepEqual(reformatTyping('14000', 2, { decimals: 2 }), { text: '14,000', caret: 2 });
  // '1,234,567' with a digit typed after '1'
  assert.deepEqual(reformatTyping('19,234,567', 2, { decimals: 0 }), { text: '19,234,567', caret: 2 });
});

test('reformatTyping handles signs and stray characters', () => {
  const neg = { decimals: 2, allowNegative: true };
  assert.equal(reformatTyping('-1234', 5, neg).text, '-1,234');
  assert.equal(reformatTyping('−684.07', 7, neg).text, '-684.07'); // R2: U+2212 -> ASCII
  assert.equal(reformatTyping('−684.07', 7, { decimals: 2, allowNegative: false }).text, '684.07');
  assert.equal(reformatTyping('-', 1, neg).text, '-');
  assert.equal(reformatTyping('1-2', 3, neg).text, '12');
  assert.equal(reformatTyping('1.2.3', 5, { decimals: 4 }).text, '1.23');
  assert.equal(reformatTyping('$1a', 3, { decimals: 2 }).text, '1');
  assert.equal(reformatTyping('', 0, { decimals: 2 }).text, '');
  assert.equal(reformatTyping('12345', 5, { decimals: 0 }).text, '12,345');
  assert.equal(reformatTyping('1.5', 3, { decimals: 0 }).text, '1');
});

test('pasteResult never silently changes a pasted value', () => {
  const o = { decimals: 2, allowNegative: true };
  for (const bad of ['1,2,3', '1.2.3', '1,5', '12abc', '1e5', '5-3', '$1,000', '14 000']) {
    assert.deepEqual(pasteResult(bad, o), { text: bad, ok: false }, bad);
  }
  assert.deepEqual(pasteResult('14000', o), { text: '14,000', ok: true });
  assert.equal(pasteResult('-3.2', o).ok, true);
  assert.deepEqual(pasteResult('-3.2', { decimals: 2, allowNegative: false }), { text: '-3.2', ok: false });
  assert.deepEqual(pasteResult('1234.567', { decimals: 2 }), { text: '1234.567', ok: false });
});

test('Delete before a comma also removes the digit after it', () => {
  // '1|,000' + Delete -> raw '1000', caret 1
  assert.deepEqual(
    reformatTyping('1000', 1, { decimals: 2, inputType: 'deleteContentForward', prevText: '1,000' }),
    { text: '100', caret: 1 });
});

test('Backspace after a comma also removes the digit before it', () => {
  assert.deepEqual(
    reformatTyping('1000', 1, { decimals: 2, inputType: 'deleteContentBackward', prevText: '1,000' }),
    { text: '000', caret: 0 });
  assert.deepEqual(
    reformatTyping('12345', 2, { decimals: 2, inputType: 'deleteContentBackward', prevText: '12,345' }),
    { text: '1,345', caret: 1 });
});

test('deleting a digit (not a comma) is unaffected by prevText', () => {
  assert.deepEqual(
    reformatTyping('1,00', 4, { decimals: 2, inputType: 'deleteContentBackward', prevText: '1,000' }),
    { text: '100', caret: 3 });
});

test('padDecimals pads but never rounds or truncates (ruling R3)', () => {
  assert.equal(padDecimals('55524', 2), '55,524.00');
  assert.equal(padDecimals('55,524.5', 2), '55,524.50');
  assert.equal(padDecimals('0.000012345', 2), '0.000012345');
  assert.equal(padDecimals('123456789.1234567891', 2), '123,456,789.1234567891');
  assert.equal(padDecimals('0.25', 4), '0.2500');
  assert.equal(padDecimals('14,000', 0), '14,000');
  assert.equal(padDecimals('14000.5', 0), '14,000.5');
  assert.equal(padDecimals('14000.', 0), '14,000');
  assert.equal(padDecimals('5.', 2), '5.00');
  assert.equal(padDecimals('.5', 2), '0.50');
  assert.equal(padDecimals('007', 2), '7.00');
  assert.equal(padDecimals('-684.07', 2), '-684.07');
  assert.equal(padDecimals('−684.1', 2), '-684.10');
  assert.equal(padDecimals('-0', 2), '0.00');
  assert.equal(padDecimals(' 12 ', 2), '12.00');
});

test('padDecimals leaves invalid text alone', () => {
  for (const t of ['', '-', '14 000', '$1,000', '1,2,3', '1.2.3', 'abc']) {
    assert.equal(padDecimals(t, 2), null, t);
  }
});

test('formatMin keeps own decimals', () => {
  assert.equal(formatMin(0.0000123, 2), '0.0000123');
  assert.equal(formatMin(55524, 2), '55,524.00');
  assert.equal(formatMin(0.5, 0), '0.5');
  assert.equal(formatMin(1e-7, 2), '0.0000001');
});

test('toCents rounds half away from zero in whole cents', () => {
  assert.equal(toCents(1.005), 101);
  assert.equal(toCents(-1.005), -101);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(0), 0);
  assert.equal(Object.is(toCents(-0.001), 0), true);
  assert.equal(toCents(NaN), null);
  assert.equal(toCents(Infinity), null);
});

test('fromCents divides by 100', () => {
  assert.equal(fromCents(101), 1.01);
  assert.equal(fromCents(-1240), -12.4);
  assert.equal(fromCents(0), 0);
});
