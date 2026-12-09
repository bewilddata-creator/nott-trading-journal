import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ApiError } from '../../web/js/api.js';
import { WEB_APP_URLS, pickWebAppUrl } from '../../web/js/config.js';

function reply(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => body };
}

function fakeFetch(body, status) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return reply(body, status); };
  fn.calls = calls;
  return fn;
}

test('sends text/plain JSON with token', async () => {
  const fetchFn = fakeFetch(JSON.stringify({ ok: true, data: 1 }));
  const api = createApi({ url: 'https://x/exec', fetchFn, getToken: () => 't' });
  await api.call('bootstrap', { since: 3 });
  const { url, init } = fetchFn.calls[0];
  assert.equal(url, 'https://x/exec');
  assert.equal(init.method, 'POST');
  assert.deepEqual(init.headers, { 'Content-Type': 'text/plain;charset=utf-8' });
  assert.deepEqual(JSON.parse(init.body), { token: 't', action: 'bootstrap', payload: { since: 3 } });
});

test('sends token null when getToken returns nothing', async () => {
  const fetchFn = fakeFetch(JSON.stringify({ ok: true, data: null }));
  const api = createApi({ url: 'u', fetchFn, getToken: () => undefined });
  await api.call('auth.login', { idToken: 'g' });
  assert.equal(JSON.parse(fetchFn.calls[0].init.body).token, null);
});

test('returns data on ok', async () => {
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ ok: true, data: { a: 1 } })), getToken: () => 't' });
  assert.deepEqual(await api.call('x', {}), { a: 1 });
});

test('rejects with ApiError carrying code and field', async () => {
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ ok: false, error: 'invalid', field: 'amount' })), getToken: () => 't' });
  await assert.rejects(api.call('x', {}), (e) => e instanceof ApiError && e.code === 'invalid' && e.field === 'amount');
});

test('unauthorized calls onUnauthorized once then rejects', async () => {
  let n = 0;
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ ok: false, error: 'unauthorized' })), getToken: () => 't', onUnauthorized: () => { n++; } });
  await assert.rejects(api.call('x', {}), (e) => e.code === 'unauthorized');
  assert.equal(n, 1);
});

test('not_allowed does not call onUnauthorized', async () => {
  let n = 0;
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ ok: false, error: 'not_allowed' })), getToken: () => null, onUnauthorized: () => { n++; } });
  await assert.rejects(api.call('auth.login', {}), (e) => e.code === 'not_allowed');
  assert.equal(n, 0);
});

test('unauthorized without onUnauthorized still rejects', async () => {
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ ok: false, error: 'unauthorized' })), getToken: () => 't' });
  await assert.rejects(api.call('x', {}), (e) => e.code === 'unauthorized');
});

test('fetch rejection becomes network error', async () => {
  const api = createApi({ url: 'u', fetchFn: async () => { throw new TypeError('Failed to fetch'); }, getToken: () => 't' });
  await assert.rejects(api.call('x', {}), (e) => e instanceof ApiError && e.code === 'network');
});

test('HTML body with status 200 becomes server error, not SyntaxError', async () => {
  const api = createApi({ url: 'u', fetchFn: fakeFetch('<!DOCTYPE html><html>Sign in</html>', 200), getToken: () => 't' });
  await assert.rejects(api.call('x', {}), (e) => e instanceof ApiError && e.code === 'server');
});

test('JSON without boolean ok becomes server error', async () => {
  const api = createApi({ url: 'u', fetchFn: fakeFetch(JSON.stringify({ data: 1 })), getToken: () => 't' });
  await assert.rejects(api.call('x', {}), (e) => e instanceof ApiError && e.code === 'server');
});

test('pickWebAppUrl', () => {
  assert.equal(pickWebAppUrl('localhost', { prod: 'P', dev: '' }), 'P');
  assert.equal(pickWebAppUrl('localhost', { prod: 'P', dev: 'D' }), 'D');
  assert.equal(pickWebAppUrl('127.0.0.1', { prod: 'P', dev: 'D' }), 'D');
  assert.equal(pickWebAppUrl('bewilddata-creator.github.io', { prod: 'P', dev: 'D' }), 'P');
  assert.equal(pickWebAppUrl('bewilddata-creator.github.io'), WEB_APP_URLS.prod);
});
