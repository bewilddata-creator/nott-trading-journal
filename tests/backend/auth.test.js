import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const DAY = 864e5;
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com, Nott@Gmail.com ' };

function load(extra = {}) {
  return loadBackend({ props: { ...PROPS, ...extra }, now: T });
}

test('round trip', () => {
  const { ctx } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  assert.equal(ctx.verifySessionToken_(tok, T + 1000), 'a@x.com');
});

test('token has two unpadded base64url parts', () => {
  const { ctx } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  assert.match(tok, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
});

test('expires after 30 days', () => {
  const { ctx } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  assert.equal(ctx.verifySessionToken_(tok, T + 30 * DAY - 1), 'a@x.com');
  assert.equal(ctx.verifySessionToken_(tok, T + 30 * DAY), null);
});

test('tampered payload', () => {
  const { ctx } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  const bad = (tok[0] === 'A' ? 'B' : 'A') + tok.slice(1);
  assert.equal(ctx.verifySessionToken_(bad, T), null);
});

test('payload swapped to another allowed email keeps old signature and fails', () => {
  const { ctx } = load();
  const a = ctx.createSessionToken_('a@x.com', T);
  const n = ctx.createSessionToken_('nott@gmail.com', T);
  assert.equal(ctx.verifySessionToken_(n.split('.')[0] + '.' + a.split('.')[1], T), null);
});

test('tampered signature', () => {
  const { ctx } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  const last = tok[tok.length - 1];
  assert.equal(ctx.verifySessionToken_(tok.slice(0, -1) + (last === 'A' ? 'B' : 'A'), T), null);
  assert.equal(ctx.verifySessionToken_(tok.slice(0, -2), T), null);
  assert.equal(ctx.verifySessionToken_(tok + 'A', T), null);
});

test('garbage, empty and missing tokens', () => {
  const { ctx } = load();
  for (const t of ['garbage', '.', 'a.b.c', '', undefined, null, 42, {}]) {
    assert.equal(ctx.verifySessionToken_(t, T), null);
  }
});

test('signed non-JSON or malformed payloads are rejected', () => {
  const { ctx } = load();
  const forge = (payloadObj) => {
    const p = ctx.Utilities.base64EncodeWebSafe(payloadObj).replace(/=+$/, '');
    const s = ctx.Utilities.base64EncodeWebSafe(ctx.Utilities.computeHmacSha256Signature(p, 's1')).replace(/=+$/, '');
    return p + '.' + s;
  };
  assert.equal(ctx.verifySessionToken_(forge('not json'), T), null);
  assert.equal(ctx.verifySessionToken_(forge('{"email":"a@x.com"}'), T), null);
  assert.equal(ctx.verifySessionToken_(forge('{"email":"a@x.com","exp":"9999999999999"}'), T), null);
  assert.equal(ctx.verifySessionToken_(forge('{"email":5,"exp":9999999999999}'), T), null);
  assert.equal(ctx.verifySessionToken_(forge('{"email":"a@x.com","exp":9999999999999}'), T), 'a@x.com');
});

test('different secret signs everyone out', () => {
  const { ctx, props } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  props.setProperty('SESSION_SECRET', 's2');
  assert.equal(ctx.verifySessionToken_(tok, T), null);
});

test('removed from allowlist', () => {
  const { ctx, props } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  props.setProperty('ALLOWED_EMAILS', 'nott@gmail.com');
  assert.equal(ctx.verifySessionToken_(tok, T), null);
});

test('email is normalised (trim, lowercase)', () => {
  const { ctx } = load();
  assert.equal(ctx.isAllowed_('  NOTT@gmail.com'), true);
  assert.equal(ctx.normEmail_('  NOTT@gmail.com '), 'nott@gmail.com');
  const tok = ctx.createSessionToken_('  NOTT@gmail.com', T);
  assert.equal(ctx.verifySessionToken_(tok, T), 'nott@gmail.com');
});

test('missing or empty ALLOWED_EMAILS allows nobody', () => {
  for (const props of [{ SESSION_SECRET: 's1' }, { SESSION_SECRET: 's1', ALLOWED_EMAILS: '' }, { SESSION_SECRET: 's1', ALLOWED_EMAILS: ' , ' }]) {
    const { ctx } = loadBackend({ props, now: T });
    assert.equal(ctx.isAllowed_('a@x.com'), false);
    assert.equal(ctx.isAllowed_(''), false);
    assert.equal(ctx.isAllowed_(undefined), false);
    assert.equal(ctx.verifySessionToken_(ctx.createSessionToken_('a@x.com', T), T), null);
  }
});

test('missing SESSION_SECRET: create throws, verify returns null', () => {
  const good = load();
  const tok = good.ctx.createSessionToken_('a@x.com', T);
  for (const secret of [undefined, '']) {
    const props = { ALLOWED_EMAILS: PROPS.ALLOWED_EMAILS };
    if (secret !== undefined) props.SESSION_SECRET = secret;
    const { ctx } = loadBackend({ props, now: T });
    assert.throws(() => ctx.createSessionToken_('a@x.com', T));
    assert.equal(ctx.verifySessionToken_(tok, T), null);
  }
});

test('token round-trips when the encoder keeps = padding (real Apps Script)', () => {
  const { ctx } = load();
  const plain = ctx.Utilities.base64EncodeWebSafe;
  ctx.Utilities.base64EncodeWebSafe = (input) => {
    const s = plain(input);
    return s + '='.repeat((4 - (s.length % 4)) % 4);
  };
  const tok = ctx.createSessionToken_('a@x.com', T);
  assert.equal(tok.includes('='), false);
  assert.equal(ctx.verifySessionToken_(tok, T + 1), 'a@x.com');
});

test('safeEqual_', () => {
  const { ctx } = load();
  assert.equal(ctx.safeEqual_('abc', 'abc'), true);
  assert.equal(ctx.safeEqual_('abc', 'abd'), false);
  assert.equal(ctx.safeEqual_('abc', 'abcd'), false);
  assert.equal(ctx.safeEqual_('abcd', 'abc'), false);
  assert.equal(ctx.safeEqual_('', ''), true);
  assert.equal(ctx.safeEqual_('a', undefined), false);
});

test('HTTP: valid token passes auth, expired token is unauthorized', () => {
  const { ctx, call } = load();
  const tok = ctx.createSessionToken_('a@x.com', T);
  assert.notEqual(call({ token: tok, action: 'bootstrap' }).error, 'unauthorized');
  const old = ctx.createSessionToken_('a@x.com', T - 31 * DAY);
  assert.deepEqual(call({ token: old, action: 'bootstrap' }), { ok: false, error: 'unauthorized' });
});

test('HTTP: protected handler is not called without a valid token and gets { email } with one', () => {
  const { ctx, call } = load();
  let calls = 0;
  let seen = null;
  ctx.ROUTES_.secret = { fn: (p, c) => { calls++; seen = c; return 1; } };
  assert.deepEqual(call({ action: 'secret' }), { ok: false, error: 'unauthorized' });
  assert.deepEqual(call({ token: 'x.y', action: 'secret' }), { ok: false, error: 'unauthorized' });
  assert.equal(calls, 0);
  const tok = ctx.createSessionToken_('NOTT@gmail.com', T);
  assert.deepEqual(call({ token: tok, action: 'secret' }), { ok: true, data: 1 });
  assert.equal(calls, 1);
  assert.equal(seen.email, 'nott@gmail.com');
});

test('HTTP: non-object payload is invalid', () => {
  const { ctx, call } = load();
  ctx.ROUTES_.echo = { fn: (p) => p, open: true };
  for (const payload of ['str', [1], 5, true]) {
    assert.deepEqual(call({ action: 'echo', payload }), { ok: false, error: 'invalid', field: 'payload' });
  }
  assert.deepEqual(call({ action: 'echo' }), { ok: true, data: {} });
  assert.deepEqual(call({ action: 'echo', payload: { a: 1 } }), { ok: true, data: { a: 1 } });
});

// ---- auth.login ----
const NOW_SEC = Math.floor(T / 1000);
const baseClaims = () => ({ aud: 'cid', email: 'a@x.com', email_verified: 'true', exp: String(NOW_SEC + 600) });

function loginHarness({ claims = {}, code = 200, body, props = {}, fetchImpl } = {}) {
  const calls = [];
  const fetch = fetchImpl
    ? (...a) => { calls.push(a); return fetchImpl(...a); }
    : (...a) => {
        calls.push(a);
        const text = body !== undefined ? body : JSON.stringify({ ...baseClaims(), ...claims });
        return { getResponseCode: () => code, getContentText: () => text };
      };
  const h = loadBackend({ props: { ...PROPS, OAUTH_CLIENT_ID: 'cid', ...props }, now: T, fetch });
  return { ...h, calls, login: (payload) => h.call({ action: 'auth.login', payload }) };
}

test('login: valid token returns session token, email, exp', () => {
  const { ctx, login, calls } = loginHarness();
  const r = login({ idToken: 'g.id.tok' });
  assert.equal(r.ok, true);
  assert.equal(r.data.email, 'a@x.com');
  assert.equal(r.data.exp, T + 30 * DAY);
  assert.equal(ctx.verifySessionToken_(r.data.token, T), 'a@x.com');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://oauth2.googleapis.com/tokeninfo?id_token=g.id.tok');
  assert.equal(calls[0][1].muteHttpExceptions, true);
});

test('login: idToken is URL-encoded', () => {
  const { login, calls } = loginHarness();
  login({ idToken: 'a&b=c d' });
  assert.equal(calls[0][0], 'https://oauth2.googleapis.com/tokeninfo?id_token=a%26b%3Dc%20d');
});

test('login: email normalised and boolean email_verified accepted', () => {
  const { login } = loginHarness({ claims: { email: ' A@X.com ', email_verified: true } });
  const r = login({ idToken: 't' });
  assert.equal(r.ok, true);
  assert.equal(r.data.email, 'a@x.com');
});

for (const [name, opts] of [
  ['aud mismatch', { claims: { aud: 'other' } }],
  ['email_verified false', { claims: { email_verified: 'false' } }],
  ['email_verified missing', { claims: { email_verified: undefined } }],
  ['exp in the past', { claims: { exp: String(NOW_SEC - 1) } }],
  ['exp equal to now', { claims: { exp: String(NOW_SEC) } }],
  ['exp non-numeric', { claims: { exp: 'soon' } }],
  ['exp missing', { claims: { exp: undefined } }],
  ['email missing', { claims: { email: undefined } }],
  ['tokeninfo HTTP 400', { code: 400, body: '{"error":"invalid_token"}' }],
  ['non-JSON body', { body: '<html>nope</html>' }],
  ['JSON null body', { body: 'null' }],
  ['OAUTH_CLIENT_ID missing', { props: { OAUTH_CLIENT_ID: '' } }]
]) {
  test(`login: ${name} is unauthorized`, () => {
    const { login } = loginHarness(opts);
    assert.deepEqual(login({ idToken: 't' }), { ok: false, error: 'unauthorized' });
  });
}

test('login: OAUTH_CLIENT_ID unset fails closed even when aud is empty', () => {
  const { login } = loginHarness({ claims: { aud: '' }, props: { OAUTH_CLIENT_ID: undefined } });
  assert.deepEqual(login({ idToken: 't' }), { ok: false, error: 'unauthorized' });
});

test('login: valid Google account not on the list is not_allowed', () => {
  const { login } = loginHarness({ claims: { email: 'stranger@x.com' } });
  assert.deepEqual(login({ idToken: 't' }), { ok: false, error: 'not_allowed' });
});

test('login: missing or bad idToken is invalid and never fetches', () => {
  const { login, calls } = loginHarness();
  for (const payload of [{}, { idToken: '' }, { idToken: 5 }, { idToken: null }]) {
    assert.deepEqual(login(payload), { ok: false, error: 'invalid', field: 'idToken' });
  }
  assert.equal(calls.length, 0);
});

test('login: network failure is server and leaks no token', () => {
  const { login, logs } = loginHarness({
    fetchImpl: () => { throw new Error('DNS error: https://oauth2.googleapis.com/tokeninfo?id_token=SECRETTOK'); }
  });
  assert.deepEqual(login({ idToken: 'SECRETTOK' }), { ok: false, error: 'server' });
  assert.equal(JSON.stringify(logs).includes('SECRETTOK'), false);
});

test('login: missing SESSION_SECRET is server', () => {
  const { login } = loginHarness({ props: { SESSION_SECRET: undefined } });
  assert.deepEqual(login({ idToken: 't' }), { ok: false, error: 'server' });
});

test('login route is open: no session token needed', () => {
  const { ctx } = loginHarness();
  assert.equal(ctx.ROUTES_['auth.login'].open, true);
});

test('base64DecodeWebSafe fake rejects unpadded input like Apps Script', () => {
  const { ctx } = load();
  assert.throws(() => ctx.Utilities.base64DecodeWebSafe('abc'));
  assert.doesNotThrow(() => ctx.Utilities.base64DecodeWebSafe('abc='));
});
