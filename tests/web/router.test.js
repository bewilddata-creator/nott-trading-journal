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

test('returnRoute goes back to the Sheet, Calendar or Dashboard hash, otherwise the fallback', () => {
  assert.equal(returnRoute('#/calendar/2026-12-05', '#/trades'), '#/calendar/2026-12-05');
  assert.equal(returnRoute('#/calendar', '#/fees'), '#/calendar');
  assert.equal(returnRoute('#/sheet', '#/trades'), '#/sheet');
  assert.equal(returnRoute('#/dashboard', '#/fees'), '#/dashboard');
  assert.equal(returnRoute('#/trades/x', '#/trades'), '#/trades');
  assert.equal(returnRoute('#/trades', '#/trades'), '#/trades');
  assert.equal(returnRoute('#/fees', '#/fees'), '#/fees');
  assert.equal(returnRoute('#/settings', '#/fees'), '#/fees');
});

test('returnRoute: empty and unknown hashes give the fallback, not the dashboard', () => {
  assert.equal(returnRoute('', '#/trades'), '#/trades');
  assert.equal(returnRoute(undefined, '#/fees'), '#/fees');
  assert.equal(returnRoute('#/nonsense', '#/trades'), '#/trades');
  assert.equal(returnRoute('#/', '#/fees'), '#/fees');
});
