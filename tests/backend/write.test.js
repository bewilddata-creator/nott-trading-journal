import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const TRADE_H = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'];

function trade(id, over = {}) {
  const base = {
    id, status: 'closed', date_opened: new Date('2026-12-04T00:00:00+07:00'), date_sold: new Date('2026-12-05T00:00:00+07:00'),
    market: 'US', instrument: 'AAPL', type: 'LONG', total_size: 10, size_count: 1, total_vol: 1000, strategy: 'Breakout',
    rule_break: 'No', entry_price: 100, exit_price: 110, profit_loss: 100, feeling_before: '', feeling_during: '', feeling_after: '',
    grade: 'green', grade_note: '', source: 'manual', created_at: new Date('2026-12-05T01:02:03Z'), updated_at: new Date('2026-12-05T02:00:00Z')
  };
  return { ...base, ...over };
}

function load(n = 2, headers = TRADE_H, extra = (r) => r) {
  const trades = Array.from({ length: n }, (_, i) => trade('t' + (i + 1)));
  const sheets = { Trades: [headers, ...trades.map((t) => extra(headers.map((h) => (h === 'memo' ? 'keep me' : t[h]))))] };
  return loadBackend({ sheets, props: {} });
}

function edit(b, mutate) {
  const tab = b.ctx.loadTab_('Trades');
  const prev = tab.rows.length;
  mutate(tab);
  b.ctx.saveTab_(tab, prev);
}

test('round trip changes one cell with a single setValues', () => {
  const b = load(2);
  const before = b.ctx.readTable_('Trades');
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { instrument: 'MSFT' }));
  const after = b.ctx.readTable_('Trades');
  assert.equal(b.ss.writeCount, 1);
  assert.equal(after[0].instrument, 'MSFT');
  assert.deepEqual(JSON.parse(JSON.stringify(after[1])), JSON.parse(JSON.stringify(before[1])));
  assert.deepEqual(JSON.parse(JSON.stringify({ ...after[0], instrument: 'AAPL' })), JSON.parse(JSON.stringify(before[0])));
});

test('every non-empty string is written as text and reads back identical', () => {
  const b = load(1);
  for (const s of ['-5 lost', '=SUM(A1)', '+1 good', '@home', 'plain', '8/10', '100', '50%', '0700', 'TRUE', "'quoted"]) {
    edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { feeling_before: s }));
    const col = b.ctx.loadTab_('Trades').index.feeling_before;
    assert.equal(b.ss.lastWrite[0][col], "'" + s);
    assert.equal(b.ctx.readTable_('Trades')[0].feeling_before, s);
  }
});

test('empty strings are written as empty cells, not apostrophes', () => {
  const b = load(1);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { grade_note: '' }));
  const col = b.ctx.loadTab_('Trades').index.grade_note;
  assert.strictEqual(b.ss.lastWrite[0][col], '');
  assert.strictEqual(b.ctx.escapeText_(''), '');
});

test('harness models Sheets: an unprefixed number-like string becomes a number', () => {
  const b = load(1);
  const tab = b.ctx.loadTab_('Trades');
  tab.sheet.getRange(2, tab.index.grade_note + 1, 1, 1).setValues([['0700']]);
  assert.strictEqual(b.ctx.readTable_('Trades')[0].grade_note, 700);
});

test('numbers are never prefixed', () => {
  const b = load(1);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { profit_loss: -12.5 }));
  const col = b.ctx.loadTab_('Trades').index.profit_loss;
  assert.strictEqual(b.ss.lastWrite[0][col], -12.5);
  assert.strictEqual(b.ctx.readTable_('Trades')[0].profit_loss, -12.5);
});

test('dates and datetimes convert', () => {
  const b = load(1);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { date_sold: '2026-12-05', updated_at: '2026-12-06T03:04:05.000Z', date_opened: '' }));
  const row = b.ctx.readTable_('Trades')[0];
  assert.equal(row.date_sold, '2026-12-05');
  assert.equal(row.updated_at, '2026-12-06T03:04:05.000Z');
  assert.equal(row.date_opened, '');
  assert.equal(b.ctx.isDateString_('2026-02-30'), false);
  assert.equal(b.ctx.isDateString_('2026-2-3'), false);
  assert.equal(b.ctx.isDateString_('2026-02-28'), true);
  assert.equal(b.ctx.isDateString_(5), false);
  assert.equal(b.ctx.dateCell_('2026-12-05').toISOString(), '2026-12-04T17:00:00.000Z');
});

test('null and undefined become empty cells', () => {
  const b = load(1);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { grade_note: null, grade: undefined }));
  const row = b.ctx.readTable_('Trades')[0];
  assert.equal(row.grade_note, '');
  assert.equal(row.grade, '');
});

test('shrinking a tab blanks leftover rows in one setValues', () => {
  const b = load(3);
  edit(b, (tab) => { tab.rows = tab.rows.slice(0, 1); });
  assert.equal(b.ss.writeCount, 1);
  assert.equal(b.ctx.readTable_('Trades').length, 1);
  assert.ok(b.ss.tabs.Trades[2].every((v) => v === ''));
  assert.ok(b.ss.tabs.Trades[3].every((v) => v === ''));
});

test('extra sheet columns survive a save', () => {
  const b = load(2, [...TRADE_H, 'memo']);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[1], { instrument: 'TSLA' }));
  assert.equal(b.ss.tabs.Trades[1][TRADE_H.length], 'keep me');
  assert.equal(b.ss.tabs.Trades[2][TRADE_H.length], 'keep me');
  assert.equal(b.ctx.readTable_('Trades')[1].instrument, 'TSLA');
});

test('loadTab_ throws schema error for missing header', () => {
  const b = load(1, TRADE_H.filter((h) => h !== 'grade'));
  assert.throws(() => b.ctx.loadTab_('Trades'), /schema: Trades\.grade/);
});

test('withLock_ bumps version on success and releases', () => {
  const b = load(1);
  const v = b.ctx.getVersion_();
  assert.equal(b.ctx.withLock_(() => 'r'), 'r');
  assert.equal(b.ctx.getVersion_(), v + 1);
  assert.deepEqual(b.lock.waitCalls, [10000]);
  assert.equal(b.lock.releaseCount, 1);
});

test('withLock_ does not bump when fn throws, and releases', () => {
  const b = load(1);
  const v = b.ctx.getVersion_();
  assert.throws(() => b.ctx.withLock_(() => b.ctx.fail_('invalid', 'x')), (e) => e.code === 'invalid' && e.field === 'x');
  assert.equal(b.ctx.getVersion_(), v);
  assert.equal(b.lock.releaseCount, 1);
});

test('withLock_ unchanged signal skips the bump and returns value', () => {
  const b = load(1);
  const v = b.ctx.getVersion_();
  assert.equal(b.ctx.withLock_(() => ({ unchanged: true, value: 'same' })), 'same');
  assert.equal(b.ctx.getVersion_(), v);
  assert.equal(b.lock.releaseCount, 1);
});

test('untouched rows keep their text escaped when another row is saved', () => {
  const b = load(2);
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[0], { feeling_before: '=X' }));
  edit(b, (tab) => b.ctx.setCells_(tab, tab.rows[1], { instrument: 'MSFT' }));
  const col = b.ctx.loadTab_('Trades').index.feeling_before;
  assert.equal(b.ss.lastWrite[0][col], "'=X");
  assert.equal(b.ctx.readTable_('Trades')[0].feeling_before, '=X');
});
