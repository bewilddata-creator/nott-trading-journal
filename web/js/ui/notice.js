// One notice, floating near the bottom (app.css), for problems only. Created on first use, reused after.
import { button } from './dom.js';

// Global notice copy, shared by main.js and the views.
export const NOTICE_COPY = {
  conflict: 'This was changed on another device. Reload to see the latest.',
  has_fees: 'This trade has fee entries. Delete them or move them to another position first.',
  hasFeesCount: (n) => `This trade has ${n} fee ${n === 1 ? 'entry' : 'entries'}. Delete ${n === 1 ? 'it' : 'them'} or move ${n === 1 ? 'it' : 'them'} to another position first.`,
  deletedElsewhere: 'This trade was deleted on another device. Your unsaved changes were not kept.',
  feeDeletedElsewhere: 'This fee entry was deleted on another device. Your unsaved changes were not kept.',
  invalid: (field) => `A change could not be saved (${field || 'unknown field'}).`,
};

let box = null;
let current = 0;

function ensureBox() {
  if (box && box.isConnected) return box;
  box = document.createElement('div');
  box.className = 'notice';
  box.setAttribute('role', 'alert');
  box.hidden = true;
  const header = document.querySelector('header.topbar');
  if (header) header.after(box);
  else document.getElementById('app')?.prepend(box);
  return box;
}

// Returns a token; clearNotice(token) clears only if this notice is still the one showing.
export function showNotice(text, { actionLabel, onAction } = {}) {
  const el = ensureBox();
  const token = ++current;
  const msg = document.createElement('span');
  msg.textContent = text;
  el.replaceChildren(msg);
  if (actionLabel && onAction) el.append(button(actionLabel, 'link', () => onAction()));
  el.append(button('Dismiss', 'link dismiss', () => clearNotice()));
  el.hidden = false;
  return token;
}

export function clearNotice(token) {
  if (token !== undefined && token !== current) return;
  if (!box) return;
  box.replaceChildren();
  box.hidden = true;
}
