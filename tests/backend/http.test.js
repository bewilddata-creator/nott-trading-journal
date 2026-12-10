import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

test('doGet returns only the backend version', () => {
  const { get } = loadBackend();
  assert.deepEqual(get(), { ok: true, data: { backendVersion: 'p3-1' } });
});

test('bad JSON body is invalid', () => {
  const { ctx } = loadBackend();
  const out = ctx.doPost({ postData: { contents: '{' } });
  assert.deepEqual(JSON.parse(out.getContent()), { ok: false, error: 'invalid', field: 'body' });
});

test('bootstrap without token is unauthorized with no data key', () => {
  const { call } = loadBackend();
  const res = call({ action: 'bootstrap' });
  assert.deepEqual(res, { ok: false, error: 'unauthorized' });
  assert.equal('data' in res, false);
});

test('unknown action without token is unauthorized', () => {
  const { call } = loadBackend();
  assert.deepEqual(call({ action: 'nope' }), { ok: false, error: 'unauthorized' });
});

test('handler throwing a plain Error returns server', () => {
  const { ctx, call } = loadBackend();
  ctx.ROUTES_.boom = { fn: () => { throw new Error('x'); }, open: true };
  assert.deepEqual(call({ action: 'boom' }), { ok: false, error: 'server' });
});

test('handler calling fail_ returns its code and field', () => {
  const { ctx, call } = loadBackend();
  ctx.ROUTES_.bad = { fn: () => ctx.fail_('invalid', 'amount'), open: true };
  assert.deepEqual(call({ action: 'bad' }), { ok: false, error: 'invalid', field: 'amount' });
});

test('open handler receives payload and result is wrapped', () => {
  const { ctx, call } = loadBackend();
  ctx.ROUTES_.echo = { fn: (p) => p, open: true };
  assert.deepEqual(call({ action: 'echo', payload: { a: 1 } }), { ok: true, data: { a: 1 } });
});
