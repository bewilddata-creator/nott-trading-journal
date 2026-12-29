// Shell helpers. statusText is pure; DOM functions are added to this file later.

export function statusText({ state, pending }) {
  if (state === 'saving') return 'Saving…';
  if (state === 'pending') {
    return `${pending} ${pending === 1 ? 'change' : 'changes'} not sent — Retry`;
  }
  return 'Saved';
}

export const NAV = [
  { page: 'dashboard', label: 'Dashboard' },
  { page: 'calendar', label: 'Calendar' },
  { page: 'trades', label: 'Trade logging' },
  { page: 'fees', label: 'Fee logging' },
  { page: 'sheet', label: 'Sheet' },
];

let els = null;
let retryHandler = () => {};

function el(tag, props = {}, text) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  if (text !== undefined) node.textContent = text;
  return node;
}

// Builds the shell into root and returns the <main> element for page content.
// dev: the app talks to the dev backend, so a DEV badge sits next to the app name.
export function renderShell(root, { email, onSignOut, onRetry, dev = false }) {
  retryHandler = onRetry;
  root.replaceChildren();

  const header = el('header', { className: 'topbar' });
  header.append(el('span', { className: 'dot' }), el('h1', {}, 'Trading Journal'));
  header.firstChild.setAttribute('aria-hidden', 'true');
  if (dev) header.append(el('span', { className: 'dev-badge', title: 'Using the dev backend' }, 'DEV'));

  const nav = el('nav', { className: 'nav' });
  nav.setAttribute('aria-label', 'Pages');
  const links = {};
  for (const { page, label } of NAV) {
    links[page] = el('a', { href: `#/${page}` }, label);
    nav.append(links[page]);
  }

  const status = el('span', { className: 'status', id: 'status' });
  status.setAttribute('role', 'status');
  const account = el('div', { className: 'account' });
  // Settings sits with the account controls, not in the main nav, but is marked the same way.
  links.settings = el('a', { href: '#/settings', className: 'settings-link' }, 'Settings');
  account.append(
    status,
    el('span', { className: 'email' }, email || ''),
    links.settings,
    Object.assign(el('button', { type: 'button' }, 'Sign out'), { onclick: onSignOut }),
  );

  header.append(nav, account);
  const main = el('main', { id: 'page' });
  root.append(header, main);
  els = { links, status, main };
  setStatus({ state: 'saved', pending: 0 });
  return main;
}

export function setActiveNav(page) {
  if (!els) return;
  for (const [name, link] of Object.entries(els.links)) {
    if (name === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

export function setStatus(status) {
  if (!els) return;
  const text = statusText(status);
  els.status.replaceChildren();
  els.status.dataset.state = status.state;
  const marker = ' — Retry';
  if (status.state === 'pending' && text.endsWith(marker)) {
    const retry = el('button', { type: 'button', className: 'link' }, 'Retry');
    retry.onclick = () => retryHandler();
    els.status.append(document.createTextNode(`${text.slice(0, -marker.length)} — `), retry);
  } else {
    els.status.textContent = text;
  }
}
