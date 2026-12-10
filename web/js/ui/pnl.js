// Signed P/L text and its colour class. Only pnl-pos / pnl-neg colour P/L; nothing is tinted.
import { fromCents, formatSigned } from '../format.js';
import { el } from './dom.js';

export const signOf = (c) => (c > 0 ? 'pos' : c < 0 ? 'neg' : '');
export const signed = (c) => formatSigned(fromCents(c));
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function pnlSpan(text, sign, extra = '') {
  return el('span', { className: `pnl${sign ? ` pnl-${sign}` : ''}${extra ? ` ${extra}` : ''}` }, text);
}
