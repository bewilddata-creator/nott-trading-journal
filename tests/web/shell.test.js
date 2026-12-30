import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText, TABS, renderShell, setActiveNav } from '../../web/js/ui/shell.js';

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

// Just enough DOM for renderShell: a tree of nodes with attributes and listeners.
function fakeDocument() {
  const listeners = {};
  const node = (tag) => ({
    tag, children: [], attrs: {}, dataset: {}, hidden: false, className: '',
    append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
    contains(other) { return other === this || this.children.some((c) => c.contains(other)); },
    focus() {},
    get firstChild() { return this.children[0]; },
  });
  return {
    createElement: node,
    createElementNS: (ns, tag) => node(tag),
    createTextNode: (text) => Object.assign(node('#text'), { textContent: text }),
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    fire: (type, event) => (listeners[type] ?? []).forEach((fn) => fn(event)),
  };
}

const all = (node) => [node, ...node.children.flatMap(all)];

function shell() {
  globalThis.document ??= fakeDocument();
  const root = document.createElement('div');
  let signedOut = 0;
  renderShell(root, { email: 'a@b.c', onSignOut: () => { signedOut += 1; }, onRetry: () => {} });
  const nodes = all(root);
  const byClass = (name) => nodes.find((n) => n.className.split(' ').includes(name));
  return { root, nodes, byClass, gear: byClass('gear'), menu: byClass('account-menu'), signedOut: () => signedOut };
}

const current = (nodes) => nodes.filter((n) => n.getAttribute('aria-current') === 'page').map((n) => n.href);

test('the current page is marked in the top nav and the bottom bar; Settings marks the gear', () => {
  const { nodes, gear } = shell();
  setActiveNav('fees');
  assert.deepEqual(current(nodes), ['#/fees', '#/fees']);
  assert.equal(gear.dataset.active, 'false');
  setActiveNav('settings');
  assert.deepEqual(current(nodes), ['#/settings', '#/settings']); // account area and gear menu
  assert.equal(gear.dataset.active, 'true');
});

test('the gear menu opens and closes: gear, outside tap, Escape, choosing an item', () => {
  const s = shell();
  const open = () => s.gear.onclick();
  assert.equal(s.menu.hidden, true);
  open();
  assert.equal(s.menu.hidden, false);
  assert.equal(s.gear.getAttribute('aria-expanded'), 'true');
  open();
  assert.equal(s.menu.hidden, true);

  open();
  document.fire('pointerdown', { target: s.menu.children[0] });
  assert.equal(s.menu.hidden, false);
  document.fire('pointerdown', { target: s.byClass('topbar') });
  assert.equal(s.menu.hidden, true);
  assert.equal(s.gear.getAttribute('aria-expanded'), 'false');

  open();
  document.fire('keydown', { key: 'Escape' });
  assert.equal(s.menu.hidden, true);

  open();
  all(s.menu).find((n) => n.href === '#/settings').onclick();
  assert.equal(s.menu.hidden, true);

  open();
  all(s.menu).find((n) => n.textContent === 'Sign out').onclick();
  assert.equal(s.menu.hidden, true);
  assert.equal(s.signedOut(), 1);
});
