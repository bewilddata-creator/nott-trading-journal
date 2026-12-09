import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };
const LIST_H = ['list', 'value', 'parent', 'active', 'sort'];

function setup(extra) {
  const rows = extra || [
    ['strategy', 'Breakout', '', true, 1],
    ['strategy', 'Pullback', '', true, 2],
    ['market', 'Crypto', '', true, 1],
    ['instrument', 'SOL', 'Crypto', true, 1],
    ['instrument', 'OLD', 'Crypto', false, 2]
  ];
  const b = loadBackend({ sheets: { Lists: [LIST_H, ...rows] }, props: PROPS, now: T });
  const token = b.ctx.createSessionToken_('a@x.com', T);
  const add = (payload) => b.call({ token, action: 'list.add', payload });
  const lists = () => JSON.parse(JSON.stringify(b.ctx.readTable_('Lists')));
  return { ...b, add, lists, version: () => b.ctx.getVersion_() };
}

test('new strategy appends with sort = max + 1', () => {
  const s = setup();
  const v = s.version();
  const r = s.add({ list: 'strategy', value: '  Range ' });
  assert.equal(r.ok, true);
  assert.equal(r.data.lists.length, 6);
  assert.deepEqual(r.data.lists, s.lists());
  const row = s.lists().find((x) => x.value === 'Range');
  assert.deepEqual(row, { list: 'strategy', value: 'Range', parent: '', active: true, sort: 3 });
  assert.equal(s.version(), v + 1);
});

test('first value in an empty list gets sort 1', () => {
  const s = setup([['strategy', 'A', '', true, 4]]);
  s.add({ list: 'market', value: 'US' });
  assert.equal(s.lists().find((x) => x.list === 'market').sort, 1);
});

test('existing value (case-insensitive, trimmed) adds no row and no bump', () => {
  const s = setup();
  const v = s.version();
  const r = s.add({ list: 'instrument', value: ' sol ', parent: 'Other' });
  assert.equal(r.ok, true);
  assert.equal(r.data.lists.length, 5);
  assert.equal(s.lists().find((x) => x.value === 'SOL').parent, 'Crypto');
  assert.equal(s.version(), v);
});

test('re-adding an inactive value reactivates it', () => {
  const s = setup();
  const v = s.version();
  const r = s.add({ list: 'instrument', value: 'old', parent: 'Crypto' });
  assert.equal(r.ok, true);
  assert.equal(s.lists().length, 5);
  assert.equal(s.lists().find((x) => x.value === 'OLD').active, true);
  assert.equal(s.version(), v + 1);
});

test('same value in a different list is not a duplicate', () => {
  const s = setup();
  s.add({ list: 'market', value: 'SOL' });
  assert.equal(s.lists().length, 6);
});

test('invalid inputs', () => {
  const s = setup();
  const v = s.version();
  const inv = (field, p) => assert.deepEqual(s.add(p), { ok: false, error: 'invalid', field });
  inv('parent', { list: 'instrument', value: 'ETH' });
  inv('parent', { list: 'instrument', value: 'ETH', parent: '  ' });
  inv('list', { list: 'colour', value: 'x' });
  inv('list', { value: 'x' });
  inv('value', { list: 'strategy', value: '   ' });
  inv('value', { list: 'strategy', value: 'x'.repeat(61) });
  inv('value', { list: 'strategy', value: 5 });
  assert.equal(s.version(), v);
  assert.equal(s.lists().length, 5);
});

test('parent is ignored for non-instrument lists', () => {
  const s = setup();
  s.add({ list: 'strategy', value: 'Scalp', parent: 'Crypto' });
  assert.equal(s.lists().find((x) => x.value === 'Scalp').parent, '');
});

test('value starting with = is stored as text', () => {
  const s = setup();
  s.add({ list: 'strategy', value: '=SUM(1)' });
  assert.equal(s.lists().find((x) => x.value === '=SUM(1)').list, 'strategy');
});
