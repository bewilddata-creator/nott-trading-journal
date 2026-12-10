import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, ROUTES, returnRoute } from '../../web/js/router.js';

test('ROUTES lists the five nav pages in order, then settings', () => {
  assert.deepEqual(ROUTES, ['dashboard', 'calendar', 'trades', 'fees', 'sheet', 'settings']);
});

test('#/settings parses to the settings page', () => {
  assert.deepEqual(parseRoute('#/settings'), { page: 'settings', id: null });
});

test('parseRoute maps hashes to page and id', () => {
  const dash = { page: 'dashboard', id: null };
  assert.deepEqual(parseRoute(''), dash);
  assert.deepEqual(parseRoute('#/'), dash);
  assert.deepEqual(parseRoute('#/nope'), dash);
  assert.deepEqual(parseRoute('#/sheet'), { page: 'sheet', id: null });
  assert.deepEqual(parseRoute('#/trades/abc'), { page: 'trades', id: 'abc' });
  assert.deepEqual(parseRoute('#/fees/x1'), { page: 'fees', id: 'x1' });
});

test('parseRoute decodes the id and keeps a malformed escape raw', () => {
  assert.deepEqual(parseRoute('#/trades/a%20b'), { page: 'trades', id: 'a b' });
  assert.deepEqual(parseRoute('#/trades/%E0%A4'), { page: 'trades', id: '%E0%A4' });
});

test('returnRoute goes back to the Sheet only when the edit came from it', () => {
  assert.equal(returnRoute('#/sheet'), '#/sheet');
  assert.equal(returnRoute('#/trades'), '#/trades');
  assert.equal(returnRoute('#/trades/abc'), '#/trades');
  assert.equal(returnRoute('#/dashboard'), '#/trades');
  assert.equal(returnRoute(''), '#/trades');
  assert.equal(returnRoute(undefined), '#/trades');
});
