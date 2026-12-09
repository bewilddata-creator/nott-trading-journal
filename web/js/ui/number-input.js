import { formatNumber, parseNumber, pasteResult, reformatTyping } from '../format.js';

// Live thousands separators while typing; pads decimals on blur.
// Negatives inside inputs are shown with ASCII '-' (parseNumber accepts '-' and U+2212).
export function bindNumberInput(input, { decimals = 2, allowNegative = false } = {}) {
  input.setAttribute('inputmode', decimals > 0 ? 'decimal' : 'numeric');
  input.setAttribute('autocomplete', 'off');

  let prevText = input.value;
  input.addEventListener('focus', () => { prevText = input.value; });

  input.addEventListener('input', (e) => {
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') {
      // Never silently change a pasted value; invalid text stays raw and fails validation.
      const r = pasteResult(input.value, { decimals, allowNegative });
      if (r.ok && r.text !== input.value) input.value = r.text;
      prevText = input.value;
      return;
    }
    const caret = input.selectionStart ?? input.value.length;
    const out = reformatTyping(input.value, caret, { decimals, allowNegative, inputType: e.inputType, prevText });
    if (out.text !== input.value) {
      input.value = out.text;
      input.setSelectionRange(out.caret, out.caret);
    }
    prevText = input.value;
  });

  input.addEventListener('blur', () => {
    const n = parseNumber(input.value);
    if (typeof n === 'number' && Number.isFinite(n)) {
      input.value = formatNumber(n, decimals).replace('−', '-');
    }
  });

  input.numberValue = () => parseNumber(input.value);
}
