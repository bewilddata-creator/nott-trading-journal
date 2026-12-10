const MINUS = '−';

// Round half away from zero at d decimals, avoiding binary-float artefacts (25.555 -> 25.56).
export function roundAbs(abs, d) {
  if (String(abs).includes('e')) return Number(abs.toFixed(d));
  return Number(Math.round(abs + 'e' + d) + 'e-' + d);
}

// Whole cents, rounded half away from zero exactly as formatNumber does (1.005 -> 101).
// Non-finite input gives null.
export function toCents(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return Math.round(roundAbs(Math.abs(v), 2) * 100) * Math.sign(v) || 0;
}

export function fromCents(c) {
  return c / 100;
}

function group(intDigits) {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatNumber(n, decimals = 2) {
  if (n === '' || n === null || n === undefined) return '';
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  const r = roundAbs(Math.abs(v), decimals);
  const fixed = r.toFixed(decimals);
  const [i, f] = fixed.split('.');
  const body = group(i) + (f ? '.' + f : '');
  return v < 0 && r !== 0 ? MINUS + body : body;
}

export function formatSigned(n) {
  if (n === '' || n === null || n === undefined) return '';
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  const r = roundAbs(Math.abs(v), 2);
  if (r === 0) return '0.00';
  return (v < 0 ? MINUS : '+') + formatNumber(r, 2);
}

const NUMBER_RE = /^[-−]?(?:\d+|\d{1,3}(?:,\d{3})+)?(?:\.\d*)?$/;

// '' -> null; invalid -> NaN; otherwise the number.
export function parseNumber(text) {
  if (typeof text === 'number') return text;
  const t = String(text ?? '').trim();
  if (t === '') return null;
  if (!NUMBER_RE.test(t) || !/\d/.test(t)) return NaN;
  return Number(t.replace(/,/g, '').replace(MINUS, '-'));
}

// Live reformat while typing. Caret stays after the same count of kept characters.
// Optional inputType + prevText (the text before the edit): when a Delete/Backspace removed
// only a thousands comma, the adjacent digit in that direction is removed too, so the key
// is not swallowed by the comma being re-inserted.
export function reformatTyping(raw, caret, { decimals = 2, allowNegative = false, inputType, prevText } = {}) {
  if (prevText && (inputType === 'deleteContentForward' || inputType === 'deleteContentBackward')
      && prevText.length === raw.length + 1) {
    let i = 0;
    while (i < raw.length && raw[i] === prevText[i]) i++;
    if (prevText[i] === ',' && prevText.slice(0, i) + prevText.slice(i + 1) === raw) {
      const at = inputType === 'deleteContentForward' ? i : i - 1;
      if (at >= 0 && raw[at] >= '0' && raw[at] <= '9') {
        raw = raw.slice(0, at) + raw.slice(at + 1);
        caret = at;
      }
    }
  }
  const kept = []; // { ch, idx } for every character that survives
  let seenDot = false;
  let decCount = 0;
  for (let idx = 0; idx < raw.length; idx++) {
    const c = raw[idx];
    if (idx === 0 && (c === '-' || c === MINUS)) {
      if (allowNegative) kept.push({ ch: '-', idx });
    } else if (c >= '0' && c <= '9') {
      if (seenDot) {
        if (decCount >= decimals) continue;
        decCount++;
      }
      kept.push({ ch: c, idx });
    } else if (c === '.' && !seenDot) {
      seenDot = true; // with 0 decimals the dot (and anything after it) is dropped
      if (decimals > 0) kept.push({ ch: '.', idx });
    }
  }
  const neg = kept.length > 0 && kept[0].ch === '-';
  const rest = neg ? kept.slice(1) : kept;
  const dotAt = rest.findIndex((k) => k.ch === '.');
  const intPart = (dotAt === -1 ? rest : rest.slice(0, dotAt)).map((k) => k.ch).join('');
  const fracPart = dotAt === -1 ? null : rest.slice(dotAt + 1).map((k) => k.ch).join('');
  const text = (neg ? '-' : '') + group(intPart) + (fracPart === null ? '' : '.' + fracPart);

  const n = kept.filter((k) => k.idx < caret).length;
  let pos = 0;
  let seen = 0;
  while (seen < n && pos < text.length) {
    if (text[pos] !== ',') seen++;
    pos++;
  }
  return { text, caret: pos };
}

// Pasted/dropped text must not be silently reinterpreted. ok only when the text is a valid
// number and reformatting keeps its value exactly (no dropped characters, no truncated decimals).
// Otherwise the raw text is returned untouched so validation can flag it (numberValue() is NaN).
export function pasteResult(raw, opts = {}) {
  const v = parseNumber(raw);
  if (typeof v === 'number' && Number.isFinite(v)) {
    const { text } = reformatTyping(raw, raw.length, opts);
    const negative = /^[-\u2212]/.test(raw.trim());
    if (parseNumber(text) === v && (!negative || opts.allowNegative)) {
      return { text, ok: true };
    }
  }
  return { text: raw, ok: false };
}

// Blur formatting for inputs (ruling R3): pads the typed decimals up to `decimals` but never
// rounds or drops any, working on the text so no float noise appears. Negatives use ASCII '-'.
// Returns null for text that is not a valid number, so the caller can leave it untouched.
export function padDecimals(text, decimals = 2) {
  const v = parseNumber(text);
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (typeof text === 'number') text = String(text);
  const t = String(text).trim().replace(/,/g, '');
  const neg = t[0] === '-' || t[0] === MINUS;
  const body = neg ? t.slice(1) : t;
  let [i, f = ''] = body.split('.');
  i = i.replace(/^0+(?=\d)/, '') || '0';
  if (f.length < decimals) f = f.padEnd(decimals, '0');
  const zero = /^0*$/.test(i + f);
  return (neg && !zero ? '-' : '') + group(i) + (f ? '.' + f : '');
}

// Format with at least `min` decimals, or the value's own decimals if more (cap 10), so a stored number is never rounded away.
export function formatMin(v, min = 2) {
  if (v === '' || v == null) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  const frac = Math.abs(n).toFixed(10).split('.')[1].replace(/0+$/, '');
  return formatNumber(n, Math.min(10, Math.max(min, frac.length)));
}
