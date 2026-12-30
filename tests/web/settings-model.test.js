import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listGroups, moveTarget, validateRename, changedKeys, changedKey, pendingLabel, moveTargets } from '../../web/js/settings/model.js';
import { updateListValues, applyItems } from '../../web/js/store.js';

const row = (list, value, sort, parent = '', active = true) => ({ list, value, parent, active, sort });

const LISTS = [
  row('market', 'Crypto', 2),
  row('market', 'Metals', 1),
  row('market', 'FX', 3, '', false),
  row('instrument', 'XAU', 1, 'Metals'),
  row('instrument', 'BTC', 2, 'Crypto'),
  row('instrument', 'XAG', 3, 'Metals', 'FALSE'),
  row('instrument', 'ETH', 4, 'Crypto'),
  row('instrument', 'SPX', 5, 'Indices'),
  row('instrument', 'PLAT', 6, 'metals'),
  row('strategy', 'Breakout', 2),
  row('strategy', 'Pullback', 1),
];

const values = (rows) => rows.map((r) => r.value);

test('listGroups sorts each group by sort and keeps hidden rows', () => {
  const g = listGroups(LISTS);
  assert.deepEqual(values(g.markets), ['Metals', 'Crypto', 'FX']);
  assert.deepEqual(values(g.strategies), ['Pullback', 'Breakout']);
  assert.deepEqual(g.markets[2], row('market', 'FX', 3, '', false));
});

test('listGroups orders names by market and puts unlisted parents last', () => {
  const g = listGroups(LISTS);
  assert.deepEqual(g.namesByMarket.map((m) => [m.market, values(m.rows)]), [
    ['Metals', ['XAU', 'XAG', 'PLAT']],
    ['Crypto', ['BTC', 'ETH']],
    ['FX', []],
    ['Indices', ['SPX']],
  ]);
});

test('listGroups breaks sort ties by row order and tolerates bad input', () => {
  const g = listGroups([row('strategy', 'b', 1), row('strategy', 'a', 1), null, { list: 'other', value: 'x' }]);
  assert.deepEqual(values(g.strategies), ['b', 'a']);
  assert.deepEqual(listGroups(undefined), { markets: [], namesByMarket: [], strategies: [] });
});

test('blank sorts show in row order and moveTarget acts on the on-screen neighbour', () => {
  const lists = [row('strategy', 'Zed', ''), row('strategy', 'Alpha', ''), row('strategy', 'Mid', 1)];
  assert.deepEqual(values(listGroups(lists).strategies), ['Mid', 'Zed', 'Alpha']);
  assert.equal(moveTarget(lists, 'strategy', 'Alpha', 1), null);
  assert.equal(moveTarget(lists, 'strategy', 'Mid', -1), null);
  const up = moveTarget(lists, 'strategy', 'Alpha', -1);
  assert.equal(up, 2);
  assert.deepEqual(values(listGroups(updateListValues(lists, { list: 'strategy', value: 'Alpha', sort: up })).strategies), ['Mid', 'Alpha', 'Zed']);
  const down = moveTarget(lists, 'strategy', 'Mid', 1);
  assert.deepEqual(values(listGroups(updateListValues(lists, { list: 'strategy', value: 'Mid', sort: down })).strategies), ['Zed', 'Mid', 'Alpha']);
});

test('positions count blank-value rows like the backend, which are not shown', () => {
  const lists = [row('strategy', '', 1), row('strategy', 'A', 2), row('strategy', 'B', 3)];
  assert.deepEqual(values(listGroups(lists).strategies), ['A', 'B']);
  assert.equal(moveTarget(lists, 'strategy', 'A', -1), null);
  const up = moveTarget(lists, 'strategy', 'B', -1);
  assert.equal(up, 2);
  assert.deepEqual(values(listGroups(updateListValues(lists, { list: 'strategy', value: 'B', sort: up })).strategies), ['B', 'A']);
});

test('moveTarget returns null at the ends of a group', () => {
  assert.equal(moveTarget(LISTS, 'strategy', 'Pullback', -1), null);
  assert.equal(moveTarget(LISTS, 'strategy', 'Breakout', 1), null);
  assert.equal(moveTarget(LISTS, 'market', 'Metals', -1), null);
  assert.equal(moveTarget(LISTS, 'instrument', 'XAU', -1), null);
  assert.equal(moveTarget(LISTS, 'instrument', 'PLAT', 1), null);
  assert.equal(moveTarget(LISTS, 'strategy', 'Nope', 1), null);
});

test('moveTarget swaps with the neighbour in the same list', () => {
  assert.equal(moveTarget(LISTS, 'strategy', 'Breakout', -1), 1);
  assert.equal(moveTarget(LISTS, 'strategy', 'Pullback', 1), 2);
  assert.equal(moveTarget(LISTS, 'market', 'Crypto', 1), 3);
});

test("moveTarget within a market's names skips other markets' names", () => {
  // XAG (3) up past XAU (1), skipping BTC (2).
  assert.equal(moveTarget(LISTS, 'instrument', 'XAG', -1), 1);
  // XAU (1) down past XAG (3).
  assert.equal(moveTarget(LISTS, 'instrument', 'XAU', 1), 3);
  // BTC (2) down past ETH (4), skipping XAG.
  assert.equal(moveTarget(LISTS, 'instrument', 'BTC', 1), 4);
  // PLAT's parent matches Metals case-insensitively.
  assert.equal(moveTarget(LISTS, 'instrument', 'PLAT', -1), 3);
});

test('moveTarget positions produce the swap in the store', () => {
  const name = (lists) => listGroups(lists).namesByMarket[0].rows.map((r) => r.value);
  const up = updateListValues(LISTS, { list: 'instrument', value: 'XAG', sort: moveTarget(LISTS, 'instrument', 'XAG', -1) });
  assert.deepEqual(name(up), ['XAG', 'XAU', 'PLAT']);
  const down = updateListValues(LISTS, { list: 'instrument', value: 'XAU', sort: moveTarget(LISTS, 'instrument', 'XAU', 1) });
  assert.deepEqual(name(down), ['XAG', 'XAU', 'PLAT']);
});

test('validateRename', () => {
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', ''), 'Required');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', '   '), 'Required');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'x'.repeat(61)), 'Max 60 characters');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'x'.repeat(60)), '');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'btc'), 'That name is already in the list');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', ' xag '), 'That name is already in the list');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'XAU'), '');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'xau'), '');
  assert.equal(validateRename(LISTS, 'strategy', 'Pullback', 'XAU'), '');
  assert.equal(validateRename(LISTS, 'instrument', 'XAU', 'Gold'), '');
});

test('changedKeys marks added, hidden, moved and renamed rows under their latest name', () => {
  const keys = changedKeys([
    { action: 'list.add', payload: { list: 'market', value: 'Forex' } },
    { action: 'list.update', payload: { list: 'strategy', value: 'Breakout', active: false } },
    { action: 'list.update', payload: { list: 'market', value: 'Crypto', sort: 2 } },
    { action: 'list.update', payload: { list: 'market', value: 'Crypto', new_value: 'Coins' } },
    { action: 'list.update', payload: { list: 'market', value: 'Forex', new_value: 'FX' } },
  ]);
  assert.deepEqual([...keys].sort(), ['market:coins', 'market:fx', 'strategy:breakout']);
  assert.ok(changedKeys([{ action: 'list.add', payload: { list: 'instrument', value: 'BTC' } }]).has(changedKey('instrument', 'btc')));
  assert.equal(changedKeys([]).size, 0);
});

test('pendingLabel counts unsaved changes', () => {
  assert.equal(pendingLabel(1), '1 unsaved change');
  assert.equal(pendingLabel(3), '3 unsaved changes');
});

test('applyItems previews list changes in order without a queue', () => {
  const data = { lists: [{ list: 'market', value: 'Crypto', parent: '', active: true, sort: 1 }] };
  const out = applyItems(data, [
    { action: 'list.add', payload: { list: 'market', value: 'Forex' } },
    { action: 'list.update', payload: { list: 'market', value: 'Crypto', new_value: 'Coins' } },
  ]);
  assert.deepEqual(out.lists.map((r) => r.value), ['Coins', 'Forex']);
  assert.deepEqual(data.lists.map((r) => r.value), ['Crypto']);
});

test('moveTargets says which way a value can move', () => {
  assert.deepEqual(moveTargets(['a', 'b', 'c'], 'a'), { earlier: false, later: true });
  assert.deepEqual(moveTargets(['a', 'b', 'c'], 'b'), { earlier: true, later: true });
  assert.deepEqual(moveTargets(['a', 'b', 'c'], 'c'), { earlier: true, later: false });
  assert.deepEqual(moveTargets(['a'], 'a'), { earlier: false, later: false });
  assert.deepEqual(moveTargets(['a', 'b'], 'x'), { earlier: false, later: false });
});
