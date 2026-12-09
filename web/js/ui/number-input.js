import { formatNumber, parseNumber, reformatTyping } from '../format.js';

// Live thousands separators while typing; pads decimals on blur.
// Negatives inside inputs are shown with ASCII '-' (parseNumber accepts '-' and U+2212).
export function bindNumberInput(input, { decimals = 2, allowNegative = false } = {}) {
  input.setAttribute('inputmode', decimals > 0 ? 'decimal' : 'numeric');
  input.setAttribute('autocomplete', 'off');

  input.addEventListener('input', () => {
    const caret = input.selectionStart ?? input.value.length;
    const out = reformatTyping(input.value, caret, { decimals, allowNegative });
    if (out.text !== input.value) {
      input.value = out.text;
      input.setSelectionRange(out.caret, out.caret);
    }
  });

  input.addEventListener('blur', () => {
    const n = parseNumber(input.value);
    if (typeof n === 'number' && Number.isFinite(n)) {
      input.value = formatNumber(n, decimals).replace('−', '-');
    }
  });

  input.numberValue = () => parseNumber(input.value);
}
