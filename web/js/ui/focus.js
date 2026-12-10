// Keyboard focus across view rebuilds (Dashboard and Calendar).
// Every control carries a data-focus key so the view can put focus back after a rebuild.
// When a step replaces the focused control, focusNext names the control to focus instead.
// main.js clears a pending key whenever the page changes, so it never reaches another page.

let pendingFocus = null;

export function focusNext(key) {
  pendingFocus = key;
}

export function takePendingFocus() {
  const key = pendingFocus;
  pendingFocus = null;
  return key;
}

export function clearPendingFocus() {
  pendingFocus = null;
}

export function keyed(node, key) {
  node.dataset.focus = key;
  return node;
}

export function captureFocus(root) {
  const a = document.activeElement;
  if (!a || !root.contains(a) || !a.dataset || !a.dataset.focus) return null;
  let caret = null;
  try { caret = [a.selectionStart, a.selectionEnd]; } catch { /* not a text input */ }
  return { key: a.dataset.focus, caret };
}

export function restoreFocus(root, focus) {
  if (!focus) return;
  const target = [...root.querySelectorAll('[data-focus]')].find((n) => n.dataset.focus === focus.key);
  if (!target) return;
  target.focus();
  if (focus.caret && focus.caret[0] != null) {
    try { target.setSelectionRange(focus.caret[0], focus.caret[1]); } catch { /* not a text input */ }
  }
}

// After a rebuild: the pending key if a step named one, otherwise what had focus before.
export function restoreAfterRender(root, captured) {
  const next = takePendingFocus();
  restoreFocus(root, next ? { key: next, caret: null } : captured);
}
