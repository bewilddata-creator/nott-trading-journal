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

// The phone's bottom bar; the + in the middle is the new-trade form.
export const TABS = [
  { page: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { page: 'calendar', label: 'Calendar', icon: 'calendar' },
  { page: 'trades', label: 'Log trade', icon: 'plus' },
  { page: 'fees', label: 'Fee', icon: 'fee' },
  { page: 'sheet', label: 'Sheet', icon: 'sheet' },
];

// Stroke icons on a 24×24 grid.
const rect = (x, y, width, height, rx) => ['rect', { x, y, width, height, rx }];
const path = (d) => ['path', { d }];
const circle = (cx, cy, r) => ['circle', { cx, cy, r }];
const ICONS = {
  dashboard: [rect(3, 3, 7, 9, 1.5), rect(14, 3, 7, 5, 1.5), rect(14, 12, 7, 9, 1.5), rect(3, 16, 7, 5, 1.5)],
  calendar: [rect(3, 5, 18, 16, 2), path('M3 10h18M8 3v4M16 3v4')],
  fee: [circle(12, 12, 9), path('M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6.5v11')],
  sheet: [rect(3, 4, 18, 16, 2), path('M3 9h18M3 14h18M9 9v11')],
  plus: [path('M12 5v14M5 12h14')],
  gear: [circle(12, 12, 3), path('M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z')],
};

let els = null;
let retryHandler = () => {};

function el(tag, props = {}, text) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const svg = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const root = svg('svg', { viewBox: '0 0 24 24', class: `icon icon-${name}`, 'aria-hidden': 'true', focusable: 'false' });
  root.append(...ICONS[name].map(([tag, attrs]) => svg(tag, attrs)));
  return root;
}

function tabBar() {
  const bar = el('nav', { className: 'tabbar' });
  bar.setAttribute('aria-label', 'Pages');
  const links = {};
  for (const { page, label, icon: name } of TABS) {
    const plus = name === 'plus';
    const link = el('a', { href: `#/${page}`, className: plus ? 'tab tab-plus' : 'tab' });
    let picture = icon(name);
    if (plus) {
      const round = el('span', { className: 'tab-circle' });
      round.append(picture);
      picture = round;
    }
    link.append(picture, el('span', { className: 'tab-label' }, label));
    links[page] = link;
    bar.append(link);
  }
  return { bar, links };
}

function setMenu(open) {
  els.menu.hidden = !open;
  els.gear.setAttribute('aria-expanded', String(open));
}

// Once per page: the menu closes on a tap outside it, on Escape and on Back/Forward.
let menuWatched = false;
function watchMenu() {
  if (menuWatched) return;
  menuWatched = true;
  // pointerdown: iPhone Safari sends no click to the document for taps on plain content.
  document.addEventListener('pointerdown', (e) => {
    if (!els.menu.hidden && !els.menu.contains(e.target) && !els.gear.contains(e.target)) setMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || els.menu.hidden) return;
    setMenu(false);
    els.gear.focus();
  });
  globalThis.window?.addEventListener('hashchange', () => setMenu(false));
  // The header sticks to the top; a line under it once the page has scrolled.
  globalThis.window?.addEventListener('scroll', () => els.header.classList.toggle('stuck', window.scrollY > 0), { passive: true });
}

// The phone's gear button and the small menu under it (email, Settings, Sign out).
function accountMenu(email, onSignOut) {
  const gear = el('button', { type: 'button', className: 'gear' });
  gear.setAttribute('aria-label', 'Settings and account');
  gear.setAttribute('aria-expanded', 'false');
  gear.append(icon('gear'));
  const menu = el('div', { className: 'account-menu', hidden: true });
  const settings = el('a', { href: '#/settings', className: 'menu-item' }, 'Settings');
  settings.onclick = () => setMenu(false);
  const signOut = el('button', { type: 'button', className: 'menu-item' }, 'Sign out');
  signOut.onclick = () => {
    setMenu(false);
    onSignOut();
  };
  menu.append(el('span', { className: 'menu-email' }, email), settings, signOut);
  gear.onclick = () => setMenu(menu.hidden);
  return { gear, menu, settings };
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
    links[page] = [el('a', { href: `#/${page}` }, label)];
    nav.append(...links[page]);
  }

  const status = el('span', { className: 'status', id: 'status' });
  status.setAttribute('role', 'status');
  const account = el('div', { className: 'account' });
  // Settings sits with the account controls, not in the main nav, but is marked the same way.
  const settingsLink = el('a', { href: '#/settings', className: 'settings-link' }, 'Settings');
  account.append(
    status,
    el('span', { className: 'email' }, email || ''),
    settingsLink,
    Object.assign(el('button', { type: 'button' }, 'Sign out'), { onclick: onSignOut }),
  );

  // Phones hide the top nav and account controls in favour of the bottom bar and the gear.
  const { gear, menu, settings } = accountMenu(email || '', onSignOut);
  const tabs = tabBar();
  for (const [page, link] of Object.entries(tabs.links)) links[page].push(link);
  links.settings = [settingsLink, settings];

  header.append(nav, account, gear, menu);
  const main = el('main', { id: 'page' });
  root.append(header, main, tabs.bar);
  els = { header, links, status, main, gear, menu };
  watchMenu();
  setStatus({ state: 'saved', pending: 0 });
  return main;
}

export function setActiveNav(page) {
  if (!els) return;
  for (const [name, links] of Object.entries(els.links)) {
    for (const link of links) {
      if (name === page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
  els.gear.dataset.active = String(page === 'settings');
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
