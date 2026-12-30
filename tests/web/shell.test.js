import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText, TABS, NAV, PAGE_TITLES, pageTitle, accountInfo, renderShell, setActiveNav } from '../../web/js/ui/shell.js';

test('statusText covers saved, saving and pending', () => {
  assert.equal(statusText({ state: 'saved', pending: 0 }), 'Saved');
  assert.equal(statusText({ state: 'saving', pending: 1 }), 'Saving…');
  assert.equal(statusText({ state: 'pending', pending: 1 }), '1 change not sent — Retry');
  assert.equal(statusText({ state: 'pending', pending: 3 }), '3 changes not sent — Retry');
});

test('the phone bottom bar has five slots with Log trade in the middle', () => {
  assert.deepEqual(TABS.map((t) => [t.page, t.label]), [
    ['dashboard', 'Dashboard'],
    ['calendar', 'Calendar'],
    ['trades', 'Log trade'],
    ['fees', 'Fee'],
    ['sheet', 'Sheet'],
  ]);
});

test('the laptop nav lists the seven pages in order', () => {
  assert.deepEqual(NAV.map((n) => [n.page, n.label]), [
    ['dashboard', 'Dashboard'],
    ['calendar', 'Calendar'],
    ['trades', 'Trade logging'],
    ['fees', 'Fee logging'],
    ['sheet', 'Sheet'],
    ['fortune', 'Good fortune'],
    ['settings', 'Settings'],
  ]);
});

test('page titles for the phone top bar; an edit says so', () => {
  assert.deepEqual(PAGE_TITLES, {
    dashboard: 'Dashboard', calendar: 'Calendar', trades: 'Log trade', fees: 'Fees',
    sheet: 'Sheet', fortune: 'Good fortune', settings: 'Settings',
  });
  assert.equal(pageTitle('trades', null), 'Log trade');
  assert.equal(pageTitle('trades', 'x'), 'Edit trade');
  assert.equal(pageTitle('fees', null), 'Fees');
  assert.equal(pageTitle('fees', 'x'), 'Edit fee');
  assert.equal(pageTitle('fortune'), 'Good fortune');
  assert.equal(pageTitle('calendar', '2026-12-05'), 'Calendar');
});

// Just enough DOM for renderShell: a tree of nodes with attributes.
function fakeDocument() {
  const node = (tag) => ({
    tag, children: [], attrs: {}, dataset: {}, hidden: false, className: '',
    append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
  });
  return {
    createElement: node,
    createElementNS: (ns, tag) => node(tag),
    createTextNode: (text) => Object.assign(node('#text'), { textContent: text }),
  };
}

const all = (node) => [node, ...node.children.flatMap(all)];

function shell(options = {}) {
  globalThis.document ??= fakeDocument();
  const root = document.createElement('div');
  renderShell(root, { email: 'a@b.c', onSignOut: () => {}, onRetry: () => {}, ...options });
  const nodes = all(root);
  const byClass = (name) => nodes.find((n) => n.className.split(' ').includes(name));
  return { root, nodes, byClass };
}

const current = (nodes) => nodes.filter((n) => n.getAttribute('aria-current') === 'page').map((n) => n.href);

test('the current page is marked in the top nav and the bottom bar', () => {
  const { nodes } = shell();
  setActiveNav('fees');
  assert.deepEqual(current(nodes), ['#/fees', '#/fees']);
  setActiveNav('dashboard');
  assert.deepEqual(current(nodes), ['#/dashboard', '#/dashboard']);
});

test('the phone gear is a link to Settings, marked current there', () => {
  const { nodes, byClass } = shell();
  const gear = byClass('gear');
  assert.equal(gear.href, '#/settings');
  setActiveNav('settings');
  assert.equal(gear.getAttribute('aria-current'), 'page');
  assert.deepEqual(current(nodes), ['#/settings', '#/settings']);
});

test('the phone title follows the page; the coin leads to Good fortune', () => {
  const { byClass } = shell();
  setActiveNav('trades', 'x');
  assert.equal(byClass('page-title').textContent, 'Edit trade');
  setActiveNav('sheet', null);
  assert.equal(byClass('page-title').textContent, 'Sheet');
  assert.equal(byClass('coin-link').href, '#/fortune');
});

test('email and sign-out are kept for the Settings page', () => {
  const onSignOut = () => {};
  shell({ onSignOut });
  assert.deepEqual(accountInfo(), { email: 'a@b.c', onSignOut });
});
