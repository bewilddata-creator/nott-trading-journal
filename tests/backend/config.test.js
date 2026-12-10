import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };

function setup(rows) {
  const b = loadBackend({ sheets: { Config: [['key', 'value'], ...(rows || [['size_groups_mode', 'auto'], ['last_ping', '2026-12-08']])] }, props: PROPS, now: T });
  const token = b.ctx.createSessionToken_('a@x.com', T);
  const set = (payload) => b.call({ token, action: 'config.set', payload });
  return { ...b, set, version: () => b.ctx.getVersion_() };
}

test('set mode manual then auto', () => {
  const s = setup();
  const v = s.version();
  let r = s.set({ key: 'size_groups_mode', value: 'manual' });
  assert.equal(r.ok, true);
  assert.deepEqual({ ...r.data.config }, { ...s.ctx.readConfig_() });
  assert.equal(r.data.config.size_groups_mode, 'manual');
  assert.equal(r.data.config.last_ping, '2026-12-08');
  r = s.set({ key: 'size_groups_mode', value: 'auto' });
  assert.equal(r.data.config.size_groups_mode, 'auto');
  assert.equal(s.version(), v + 2);
});

test('set manual boundaries normalises spaces', () => {
  const s = setup();
  const r = s.set({ key: 'size_groups_manual', value: '1000, 5000 ,20000' });
  assert.equal(r.ok, true);
  assert.equal(r.data.config.size_groups_manual, '1000,5000,20000');
});

test('boundaries must be 1-5 positive increasing numbers', () => {
  const s = setup();
  for (const value of ['', '0,5', '5,5', '9,3', '1,2,3,4,5,6', 'a,b', '1,,2', '-1,2']) {
    const r = s.set({ key: 'size_groups_manual', value });
    assert.equal(r.ok, false, value);
    assert.equal(r.error, 'invalid');
    assert.equal(r.field, 'value', value);
  }
  assert.equal(s.set({ key: 'size_groups_mode', value: 'other' }).field, 'value');
});

test('unknown key is invalid key', () => {
  const s = setup();
  const r = s.set({ key: 'last_ping', value: 'x' });
  assert.equal(r.ok, false);
  assert.equal(r.field, 'key');
});

test('same value is unchanged', () => {
  const s = setup();
  const v = s.version();
  const r = s.set({ key: 'size_groups_mode', value: 'auto' });
  assert.equal(r.ok, true);
  assert.equal(r.data.config.size_groups_mode, 'auto');
  assert.equal(s.version(), v);
});

test('a new key row is appended when the Config tab lacks it', () => {
  const s = setup();
  const r = s.set({ key: 'size_groups_manual', value: '10,20' });
  assert.equal(r.data.config.size_groups_manual, '10,20');
  assert.equal(s.ss.tabs.Config.length, 4);
  assert.equal(s.set({ key: 'size_groups_manual', value: '10, 20' }).ok, true);
  assert.equal(s.ss.tabs.Config.length, 4);
});
