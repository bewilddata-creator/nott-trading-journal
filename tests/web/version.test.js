import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionFromUrl, newerVersion } from '../../web/js/version.js';

test('versionFromUrl reads the deploy folder, null for a local copy', () => {
  assert.equal(versionFromUrl('https://x.github.io/app/v/abc1234/js/version.js'), 'abc1234');
  assert.equal(versionFromUrl('http://localhost:8080/js/version.js'), null);
  assert.equal(versionFromUrl(undefined), null);
});

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test('newerVersion: different live version, same, missing, failures', async () => {
  assert.equal(await newerVersion('a', reply({ version: 'b' })), 'b');
  assert.equal(await newerVersion('a', reply({ version: 'a' })), null);
  assert.equal(await newerVersion(null, reply({ version: 'b' })), null);
  assert.equal(await newerVersion('a', reply({}, true)), null);
  assert.equal(await newerVersion('a', reply({ version: 'b' }, false)), null);
  assert.equal(await newerVersion('a', async () => { throw new Error('offline'); }), null);
});

test('newerVersion asks past the cache', async () => {
  let seen;
  await newerVersion('a', async (u, o) => { seen = { u, o }; return { ok: true, json: async () => ({ version: 'a' }) }; });
  assert.match(seen.u, /^version\.json\?t=\d+$/);
  assert.equal(seen.o.cache, 'no-store');
});
