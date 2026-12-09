import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bundleBackend } from '../../scripts/bundle-backend.js';

test('bundle parses as one script', () => {
  assert.doesNotThrow(() => new vm.Script(bundleBackend()));
});

test('bundle contains doPost and orders files by name', () => {
  const b = bundleBackend();
  assert.ok(b.includes('function doPost('));
  assert.ok(b.indexOf('// ---- 00_Config.gs ----') >= 0);
  assert.ok(b.indexOf('// ---- 00_Config.gs ----') < b.indexOf('// ---- 10_Http.gs ----'));
});
