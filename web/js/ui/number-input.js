import { padDecimals, parseNumber, pasteResult, reformatTyping } from '../format.js';

// Live thousands separators while typing; pads decimals on blur.
// Typing accepts up to maxDecimals; blur pads to decimals and never truncates (ruling R3).
// Negatives inside inputs are shown with ASCII '-' (parseNumber accepts '-' and U+2212).
export function bindNumberInput(input, { decimals = 2, maxDecimals = decimals, allowNegative = false } = {}) {
  const opts = { decimals: Math.max(decimals, maxDecimals), allowNegative };
  input.setAttribute('inputmode', opts.decimals > 0 ? 'decimal' : 'numeric');
  input.setAttribute('autocomplete', 'off');

  let prevText = input.value;
  input.addEventListener('focus', () => { prevText = input.value; });

  input.addEventListener('input', (e) => {
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') {
      // Never silently change a pasted value; invalid text stays raw and fails validation.
      const r = pasteResult(input.value, opts);
      if (r.ok && r.text !== input.value) input.value = r.text;
      prevText = input.value;
      return;
    }
    const caret = input.selectionStart ?? input.value.length;
    const out = reformatTyping(input.value, caret, { ...opts, inputType: e.inputType, prevText });
    if (out.text !== input.value) {
      input.value = out.text;
      input.setSelectionRange(out.caret, out.caret);
    }
    prevText = input.value;
  });

  input.addEventListener('blur', () => {
    const padded = padDecimals(input.value, decimals);
    if (padded !== null && padded !== input.value) input.value = padded;
  });

  input.numberValue = () => parseNumber(input.value);
}
