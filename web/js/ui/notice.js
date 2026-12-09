// One notice line under the header, for problems only. Created on first use, reused after.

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

function button(label, className, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.onclick = onclick;
  return b;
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
