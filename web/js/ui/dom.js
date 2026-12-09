// Tiny DOM helpers. textContent only, never innerHTML.

export function el(tag, props = {}, text) {
  const node = document.createElement(tag);
  for (const [k, val] of Object.entries(props)) {
    if (k.startsWith('aria-') || k === 'role') node.setAttribute(k, val);
    else node[k] = val;
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(label, className, onclick) {
  const b = el('button', { type: 'button', className }, label);
  if (onclick) b.onclick = onclick;
  return b;
}
