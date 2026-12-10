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
  const update = (payload) => b.call({ token, action: 'list.update', payload });
  const lists = () => JSON.parse(JSON.stringify(b.ctx.readTable_('Lists')));
  return { ...b, add, update, lists, version: () => b.ctx.getVersion_() };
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

const ABC = [['strategy', 'A', '', true, 1], ['strategy', 'B', '', true, 2], ['strategy', 'C', '', true, 3]];
const order = (s) => s.lists().filter((x) => x.list === 'strategy').sort((a, b) => a.sort - b.sort).map((x) => x.value + x.sort).join(' ');

test('rename keeps sort and active and bumps the version', () => {
  const s = setup();
  const v = s.version();
  const r = s.update({ list: 'strategy', value: 'Pullback', new_value: ' Dip ' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.lists, s.lists());
  assert.deepEqual(s.lists().find((x) => x.value === 'Dip'), { list: 'strategy', value: 'Dip', parent: '', active: true, sort: 2 });
  assert.equal(s.version(), v + 1);
});

test("rename a market renames its instruments' parent", () => {
  const s = setup();
  s.update({ list: 'market', value: 'Crypto', new_value: 'Coins' });
  const l = s.lists();
  assert.equal(l.find((x) => x.value === 'SOL').parent, 'Coins');
  assert.equal(l.find((x) => x.value === 'OLD').parent, 'Coins');
});

test("rename to another value's name in any case is invalid new_value", () => {
  const s = setup();
  const v = s.version();
  const r = s.update({ list: 'strategy', value: 'Pullback', new_value: 'BREAKOUT' });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'invalid');
  assert.equal(r.field, 'new_value');
  assert.equal(s.version(), v);
});

test('case-only rename is allowed', () => {
  const s = setup();
  const r = s.update({ list: 'strategy', value: 'Breakout', new_value: 'BREAKOUT' });
  assert.equal(r.ok, true);
  assert.equal(s.lists().find((x) => x.sort === 1 && x.list === 'strategy').value, 'BREAKOUT');
});

test('hide then show toggles active', () => {
  const s = setup();
  s.update({ list: 'strategy', value: 'Breakout', active: false });
  assert.equal(s.lists().find((x) => x.value === 'Breakout').active, false);
  s.update({ list: 'strategy', value: 'Breakout', active: true });
  assert.equal(s.lists().find((x) => x.value === 'Breakout').active, true);
});

test('sort moves the value and renumbers 1..n', () => {
  const s = setup(ABC);
  s.update({ list: 'strategy', value: 'C', sort: 1 });
  assert.equal(order(s), 'C1 A2 B3');
  s.update({ list: 'strategy', value: 'C', sort: 99 });
  assert.equal(order(s), 'A1 B2 C3');
});

test('no-op update is unchanged with no version bump', () => {
  const s = setup(ABC);
  const v = s.version();
  assert.equal(s.update({ list: 'strategy', value: 'B', new_value: 'B', active: true, sort: 2 }).ok, true);
  assert.equal(s.version(), v);
});

test('unknown value is invalid value', () => {
  const s = setup();
  const r = s.update({ list: 'strategy', value: 'Nope', active: false });
  assert.equal(r.ok, false);
  assert.equal(r.field, 'value');
});

test('missing all of new_value/active/sort is invalid value', () => {
  const s = setup();
  const r = s.update({ list: 'strategy', value: 'Breakout' });
  assert.equal(r.ok, false);
  assert.equal(r.field, 'value');
});

test('bad new_value, active or sort is invalid', () => {
  const s = setup();
  const f = (extra) => s.update({ list: 'strategy', value: 'Breakout', ...extra }).field;
  assert.equal(f({ new_value: '  ' }), 'new_value');
  assert.equal(f({ new_value: 'x'.repeat(61) }), 'new_value');
  assert.equal(f({ active: 'no' }), 'active');
  assert.equal(f({ sort: 0 }), 'sort');
  assert.equal(f({ sort: 1.5 }), 'sort');
  assert.equal(s.update({ list: 'bogus', value: 'x', active: true }).field, 'list');
});

test('matching is case-insensitive and trimmed', () => {
  const s = setup();
  const r = s.update({ list: 'strategy', value: '  pullBACK ', active: false });
  assert.equal(r.ok, true);
  assert.equal(s.lists().find((x) => x.value === 'Pullback').active, false);
});
