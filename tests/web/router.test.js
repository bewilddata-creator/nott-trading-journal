import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, ROUTES, returnRoute, normalizeHash } from '../../web/js/router.js';

test('ROUTES lists the nav pages in order', () => {
  assert.deepEqual(ROUTES, ['dashboard', 'calendar', 'trades', 'fees', 'sheet', 'fortune', 'settings']);
});

test('the Good fortune page has a route', () => {
  assert.equal(parseRoute('#/fortune').page, 'fortune');
  assert.equal(normalizeHash('#fortune'), '#/fortune');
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

test('normalizeHash: empty and unknown hashes become #/dashboard, real routes are kept', () => {
  assert.equal(normalizeHash(''), '#/dashboard');
  assert.equal(normalizeHash(undefined), '#/dashboard');
  assert.equal(normalizeHash('#'), '#/dashboard');
  assert.equal(normalizeHash('#/'), '#/dashboard');
  assert.equal(normalizeHash('#/nonsense'), '#/dashboard');
  assert.equal(normalizeHash('#/dashboard'), '#/dashboard');
  assert.equal(normalizeHash('#/calendar/2026-12-05'), '#/calendar/2026-12-05');
  assert.equal(normalizeHash('#/trades/abc'), '#/trades/abc');
  assert.equal(normalizeHash('#/sheet'), '#/sheet');
});

test('a normalised Dashboard hash returns to the Dashboard', () => {
  assert.equal(returnRoute(normalizeHash(''), '#/trades'), '#/dashboard');
});

test('normalizeHash writes every real route in the canonical #/<page>[/<id>] form', () => {
  assert.equal(normalizeHash('#dashboard'), '#/dashboard');
  assert.equal(normalizeHash('#calendar/2026-12-05'), '#/calendar/2026-12-05');
  assert.equal(normalizeHash('#sheet'), '#/sheet');
  assert.equal(normalizeHash('#/sheet/'), '#/sheet');
  assert.equal(normalizeHash('#/trades/a%20b'), '#/trades/a%20b');
});

test('a hash without the slash still returns to the page it was opened from', () => {
  assert.equal(returnRoute(normalizeHash('#dashboard'), '#/trades'), '#/dashboard');
  assert.equal(returnRoute(normalizeHash('#calendar/2026-12-05'), '#/fees'), '#/calendar/2026-12-05');
  assert.equal(returnRoute(normalizeHash('#sheet'), '#/trades'), '#/sheet');
});
