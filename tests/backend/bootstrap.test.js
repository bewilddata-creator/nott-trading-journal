import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };

const TRADE_H = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'];
const SIZE_H = ['trade_id', 'seq', 'date', 'size'];
const FEE_H = ['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at'];

function trade(id, over = {}) {
  const base = {
    id, status: 'closed', date_opened: new Date('2026-12-04T00:00:00+07:00'), date_sold: new Date('2026-12-05T00:00:00+07:00'),
    market: 'US', instrument: 'AAPL', type: 'Long', total_size: 10, size_count: 1, total_vol: 1000, strategy: 'Breakout',
    rule_break: '', entry_price: 100, exit_price: 110, profit_loss: 100, feeling_before: '', feeling_during: '', feeling_after: '',
    grade: 'A', grade_note: '', source: 'manual', created_at: new Date('2026-12-05T01:02:03Z'), updated_at: ''
  };
  return { ...base, ...over };
}

function fixture(trades = [trade('t1'), trade('t2', { profit_loss: '' })], headers = TRADE_H) {
  return {
    Trades: [headers, ...trades.map((t) => headers.map((h) => t[h]))],
    Sizes: [SIZE_H, ['t1', 1, new Date('2026-12-04T00:00:00+07:00'), 5], ['t1', 2, new Date('2026-12-04T00:00:00+07:00'), 5], ['', '', '', '']],
    Fees: [FEE_H],
    Lists: [['list', 'value', 'parent', 'active', 'sort'], ['market', 'US', '', true, 1], ['market', 'TH', '', 'TRUE', 2], ['market', 'XX', '', false, 3]],
    Config: [['key', 'value'], ['size_groups_mode', 'auto'], ['last_ping', '2026-12-08'], ['', 'ignored']]
  };
}

function setup(sheets = fixture(), extra = {}) {
  const b = loadBackend({ sheets, props: { ...PROPS, ...extra }, now: T });
  const token = b.ctx.createSessionToken_('a@x.com', T);
  const boot = (payload = {}) => b.call({ token, action: 'bootstrap', payload });
  return { ...b, boot };
}

test('bootstrap returns all tables', () => {
  const { boot } = setup();
  const r = boot();
  assert.equal(r.ok, true);
  assert.equal(r.data.trades.length, 2);
  assert.equal(r.data.sizes.length, 2);
  assert.deepEqual(r.data.fees, []);
  assert.equal(r.data.config.size_groups_mode, 'auto');
  assert.equal(r.data.config.last_ping, '2026-12-08');
  assert.equal(r.data.version, 1);
  assert.equal(r.data.trades[1].profit_loss, '');
  assert.equal(r.data.trades[0].profit_loss, 100);
});

test('date cells become trading-date strings', () => {
  const { boot } = setup();
  const t = boot().data.trades[0];
  assert.equal(t.date_sold, '2026-12-05');
  assert.equal(t.date_opened, '2026-12-04');
  assert.equal(t.created_at, '2026-12-05T01:02:03.000Z');
  assert.equal(t.updated_at, '');
  assert.equal(boot().data.sizes[0].date, '2026-12-04');
});

test('Lists active is boolean', () => {
  const { boot } = setup();
  assert.deepEqual(boot().data.lists.map((l) => l.active), [true, true, false]);
});

test('columns mapped by header', () => {
  const swapped = TRADE_H.slice();
  [swapped[1], swapped[4]] = [swapped[4], swapped[1]];
  const a = setup().boot().data.trades;
  const b = setup(fixture(undefined, swapped)).boot().data.trades;
  assert.deepEqual(b, a);
});

test('since equal to version is unchanged and reads nothing', () => {
  const { boot, ss } = setup();
  assert.deepEqual(boot({ since: 1 }), { ok: true, data: { unchanged: true, version: 1 } });
  assert.equal(ss.readCount, 0);
});

test('second bootstrap served from cache', () => {
  const { boot, ss } = setup();
  const first = boot();
  const n = ss.readCount;
  assert.ok(n > 0);
  assert.deepEqual(boot(), first);
  assert.equal(ss.readCount, n);
});

test('bumpVersion_ invalidates', () => {
  const { boot, ctx } = setup();
  boot();
  assert.equal(ctx.bumpVersion_(), 2);
  const r = boot({ since: 1 });
  assert.equal(r.data.version, 2);
  assert.equal(r.data.trades.length, 2);
  assert.deepEqual(boot({ since: 2 }).data, { unchanged: true, version: 2 });
});

test('invalid DATA_VERSION defaults to 1', () => {
  const { ctx } = setup(fixture(), { DATA_VERSION: 'abc' });
  assert.equal(ctx.getVersion_(), 1);
});

test('large data is chunked into the cache and served from it', () => {
  const trades = Array.from({ length: 1500 }, (_, i) => trade('t' + i, { feeling_before: 'ใจเย็น'.repeat(20) }));
  const { boot, ss, cache } = setup(fixture(trades));
  const first = boot();
  assert.equal(first.ok, true);
  assert.equal(first.data.trades.length, 1500);
  assert.ok(Number(cache.get('boot_1_n')) > 1);
  const n = ss.readCount;
  const second = boot();
  assert.equal(ss.readCount, n);
  assert.equal(JSON.stringify(second), JSON.stringify(first));
});

test('an emoji across a chunk boundary survives the cache', () => {
  const sheetsWith = (pad) => {
    const sheets = fixture();
    sheets.Config.push(['note', 'x'.repeat(pad) + '\u{1F600}']);
    return sheets;
  };
  const probe = JSON.stringify(setup(sheetsWith(0)).boot().data);
  const pad = 29999 - probe.indexOf('\u{1F600}');
  const { boot, ss, cache, ctx } = setup(sheetsWith(pad));
  const first = boot();
  assert.equal(first.ok, true);
  const json = JSON.stringify(first.data);
  assert.equal(json.charCodeAt(29999) >= 0xd800 && json.charCodeAt(29999) <= 0xdbff, true);
  assert.ok(Number(cache.get('boot_1_n')) > 1);
  const n = ss.readCount;
  const second = boot();
  assert.equal(ss.readCount, n);
  assert.equal(JSON.stringify(second), JSON.stringify(first));
  assert.equal(ctx.cacheGetJson_(1), json);
});

test('a Date config value is formatted as a trading-date string', () => {
  const sheets = fixture();
  sheets.Config.push(['go_live', new Date('2026-12-05T00:00:00+07:00')]);
  const { boot } = setup(sheets);
  assert.equal(boot().data.config.go_live, '2026-12-05');
});

test('a missing chunk falls back to the Sheet', () => {
  const trades = Array.from({ length: 1500 }, (_, i) => trade('t' + i, { feeling_before: 'ใจเย็น'.repeat(20) }));
  const { boot, ss, cache } = setup(fixture(trades));
  const first = boot();
  cache.remove('boot_1_1');
  const n = ss.readCount;
  const again = boot();
  assert.ok(ss.readCount > n);
  assert.deepEqual(again, first);
});

test('a failing cache write never fails the read', () => {
  const { boot, cache, logs } = setup();
  cache.putAll = () => { throw new Error('quota'); };
  const r = boot();
  assert.equal(r.ok, true);
  assert.equal(r.data.trades.length, 2);
  assert.equal(logs.some((l) => l[0] === 'error'), false);
});

test('missing Trades tab is a server error', () => {
  const sheets = fixture();
  delete sheets.Trades;
  const { boot, logs } = setup(sheets);
  assert.deepEqual(boot(), { ok: false, error: 'server' });
  assert.ok(logs.some((l) => String(l[1]).includes('schema: Trades')));
});

test('missing header is a server error', () => {
  const sheets = fixture();
  sheets.Fees = [['id', 'date']];
  const { boot, logs } = setup(sheets);
  assert.deepEqual(boot(), { ok: false, error: 'server' });
  assert.ok(logs.some((l) => String(l[1]).includes('schema: Fees.trade_id')));
});

test('bootstrap needs a session', () => {
  const { call } = setup();
  assert.deepEqual(call({ action: 'bootstrap' }), { ok: false, error: 'unauthorized' });
});
