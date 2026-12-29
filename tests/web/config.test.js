import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usingDev, pickWebAppUrl } from '../../web/js/config.js';

const URLS = { dev: 'x', prod: 'y' };

test('usingDev is true on localhost and 127.0.0.1 when a dev URL is set', () => {
  assert.equal(usingDev('localhost', URLS), true);
  assert.equal(usingDev('127.0.0.1', URLS), true);
});

test('usingDev is false when the dev URL is empty', () => {
  assert.equal(usingDev('localhost', { dev: '', prod: 'y' }), false);
});

test('usingDev is false on the Pages host', () => {
  assert.equal(usingDev('bewilddata-creator.github.io', URLS), false);
});

test('pickWebAppUrl follows usingDev', () => {
  assert.equal(pickWebAppUrl('localhost', URLS), 'x');
  assert.equal(pickWebAppUrl('localhost', { dev: '', prod: 'y' }), 'y');
  assert.equal(pickWebAppUrl('bewilddata-creator.github.io', URLS), 'y');
});
