import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 29, 3, 4, 5, 678);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com', DATA_VERSION: '7' };
const SRC = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-xyz';
const plain = (v) => JSON.parse(JSON.stringify(v));

const TRADES_H = ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at'];
const COL = { name: 1, date: 2, type: 3, s1: 4, s2: 5, s3: 6, s4: 7, s5: 8, vol: 10, strategy: 11, rule: 12, entry: 13, exit: 14, pl: 15, before: 19, during: 20, after: 21, note: 22 };

// One source row, columns A..Y.
function srow(cells) {
  const values = new Array(25).fill('');
  for (const [k, v] of Object.entries(cells)) values[COL[k]] = v;
  return values;
}

const BKK_MIDNIGHT_1_SEP = new Date(Date.UTC(2026, 7, 31, 17, 0, 0));

// Five rows from row 22, row 24 blank: 4 trades. P/L in cents: 1010 + 20 - 2035 + 123456 = 122451.
function sourceRows() {
  return [
    [srow({ name: 'BTC', date: BKK_MIDNIGHT_1_SEP, type: 'LONG', s1: 100, s2: '1,200', vol: 0.25, strategy: 'Technical - Trend following', rule: 'No', entry: 65000, exit: 66000, pl: 10.1, note: 'clean' }), '#34a853'],
    [srow({ name: 'ETH', date: '2 Sept 2026', type: 'short', s1: 50, strategy: 'Scalping', rule: 'Yes', entry: 2000, exit: 1900, pl: 0.2 }), '#ffff00'],
    [srow({}), '#ffffff'],
    [srow({ name: 'eth', date: '3 Sep 2026', type: 'Long', s1: 10, strategy: 'Intuition', rule: 'No', entry: 1, exit: 2, pl: -20.35 }), '#ff0000'],
    [srow({ name: 'SOL', date: '4 Sep 2026 ', type: 'LONG', s1: 5, strategy: 'ไม่รู้', rule: 'Yes and No', entry: 1, exit: 1.5, pl: 1234.56, before: 'calm' }), '#123456']
  ];
}

function source({ rows = sourceRows(), timeZone = 'Asia/Bangkok' } = {}) {
  const values = [];
  const fills = [];
  for (let r = 1; r < 22; r++) { values.push(['deposit block', 'x']); fills.push([]); }
  for (const [v, fill] of rows) {
    values.push(v);
    const f = new Array(25).fill('#ffffff');
    f[22] = fill;
    fills.push(f);
  }
  return { name: 'Investment tracker', timeZone, sheets: { 'New FUTURE Trading': values }, backgrounds: { 'New FUTURE Trading': fills } };
}

function sheets({ report } = {}) {
  const hand = ['hand-1', 'closed', '2026-12-01', '2026-12-01', 'Crypto', 'BTC', 'LONG', 3, 1, '', 'Scalping', 'No', 1, 2, 3, '', '', '', '', '', 'app', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'];
  const out = {
    Trades: [TRADES_H, hand],
    Sizes: [['trade_id', 'seq', 'date', 'size'], ['hand-1', 1, '2026-12-01', 3]],
    Fees: [['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at']],
    Lists: [['list', 'value', 'parent', 'active', 'sort'], ['market', 'Stocks', '', true, 1], ['instrument', 'btc', 'Crypto', true, 1], ['strategy', 'Scalping', '', true, 1], ['strategy', 'trend following', '', true, 2]],
    Config: [['key', 'value']]
  };
  if (report) out['Import report'] = report;
  return out;
}

const GRADED_REPORT = [['Grade colours'], ['colour', 'rows', 'grade'], ['#34a853', 1, 'green'], ['#ffff00', 1, 'Yellow '], ['#ff0000', 1, '']];

function setup({ report, src = source(), alerts = [], prompts = [] } = {}) {
  return loadBackend({ sheets: sheets({ report }), props: PROPS, now: T, sources: { [SRC]: src }, ui: { alerts, prompts } });
}

const snapshot = (b) => JSON.stringify(['Trades', 'Sizes', 'Fees', 'Lists'].map((t) => b.ss.tabs[t]));
const version = (b) => b.ctx.getVersion_();
const readTrades = (b) => plain(b.ctx.readTable_('Trades'));
const readSizes = (b) => plain(b.ctx.readTable_('Sizes'));
const reportText = (b) => b.ss.tabs['Import report'].map((r) => r.join('|').replace(/\|+$/, '')).join('\n');
const alerts = (b) => b.uiCalls.filter((c) => c[0] === 'alert');

test('dry run writes nothing to the data tabs and does not bump the version', () => {
  const b = setup();
  const before = snapshot(b);
  const r = plain(b.ctx.runImport_(SRC, 'dry'));
  assert.equal(snapshot(b), before);
  assert.equal(version(b), 7);
  assert.equal(r.ok, true);
  assert.equal(r.count, 4);
  assert.equal(r.plCents, 122451);
  assert.deepEqual(r.blocking, []);
  assert.deepEqual(b.toasts, []);
});

test('dry run writes the Import report: counts, notes and the colour table', () => {
  const b = setup();
  b.ctx.runImport_(SRC, 'dry');
  const rep = b.ss.tabs['Import report'];
  const text = reportText(b);
  assert.equal(rep[0][0], 'Import report');
  assert.match(text, /^Trades\|4$/m);
  assert.match(text, /^P\/L total\|1,224\.51$/m);
  assert.match(text, /^Blocking problems\|0$/m);
  assert.match(text, /Row 26: strategy "ไม่รู้" became Other/);
  assert.match(text, /1 trades not from the import are in the Sheet/);
  assert.match(text, /#ff0000 \(1 rows\) has no grade/);
  assert.doesNotMatch(text, /deposit block/);
  const at = rep.findIndex((r) => r[0] === 'Grade colours');
  assert.ok(at >= 0);
  assert.deepEqual(rep[at + 1].slice(0, 3), ['colour', 'rows', 'grade']);
  const table = rep.slice(at + 2, at + 6).map((r) => r.slice(0, 3));
  assert.deepEqual(table, [['#34a853', 1, ''], ['#ffff00', 1, ''], ['#ff0000', 1, ''], ['#123456', 1, '']]);
  assert.equal(rep[at + 6] === undefined || rep[at + 6][0] === '' || rep[at + 6][0] === undefined, true);
  assert.equal(alerts(b).length, 1);
  assert.match(alerts(b)[0][2], /Import report/);
});

test('dry run keeps grades already typed and lists a new colour with a blank grade', () => {
  const b = setup({ report: [['Grade colours'], ['colour', 'rows', 'grade'], ['#34a853', 9, 'green'], ['#abcdef', 2, 'red'], ['#ffff00', 4, 'yellow']] });
  b.ctx.runImport_(SRC, 'dry');
  assert.deepEqual(plain(b.ctx.readGradeTable_()), { '#34a853': 'green', '#ffff00': 'yellow', '#ff0000': '', '#123456': '' });
  // Ran again: still there.
  b.ctx.runImport_(SRC, 'dry');
  assert.equal(plain(b.ctx.readGradeTable_())['#34a853'], 'green');
});

test('dry run lists blocking problems by source row', () => {
  const rows = sourceRows();
  rows[3][0][COL.type] = 'Sideways';
  const b = setup({ src: source({ rows }) });
  const r = plain(b.ctx.runImport_(SRC, 'dry'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.blocking, ['Row 25: type "Sideways" is not LONG or SHORT']);
  assert.match(reportText(b), /^Blocking problems\|1$/m);
  assert.match(reportText(b), /^Row 25: type "Sideways" is not LONG or SHORT$/m);
});

test('the real run refuses while a row has a blocking problem and writes nothing', () => {
  const rows = sourceRows();
  rows[3][0][COL.type] = 'Sideways';
  const b = setup({ src: source({ rows }), alerts: ['YES'] });
  const before = snapshot(b);
  const r = plain(b.ctx.runImport_(SRC, 'import'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), before);
  assert.equal(version(b), 7);
  assert.deepEqual(b.toasts, []);
  assert.equal(alerts(b).length, 1);
  assert.match(alerts(b)[0][2], /Row 25/);
  assert.equal(b.uiScript.alerts.length, 1, 'no confirmation was asked');
});

test('the real run writes 4 trades and their sizes, graded from the colour table', () => {
  const b = setup({ report: GRADED_REPORT, alerts: ['YES'] });
  const r = plain(b.ctx.runImport_(SRC, 'import'));
  assert.equal(r.ok, true);
  assert.equal(r.count, 4);
  assert.equal(r.plCents, 122451);
  const trades = readTrades(b);
  assert.equal(trades.length, 5);
  assert.deepEqual(trades[0].id, 'hand-1');
  const imp = trades.slice(1);
  assert.deepEqual(imp.map((t) => t.instrument), ['BTC', 'ETH', 'eth', 'SOL']);
  assert.deepEqual(imp.map((t) => t.grade), ['green', 'yellow', '', '']);
  assert.deepEqual(imp.map((t) => t.date_sold), ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04']);
  assert.deepEqual(imp.map((t) => t.strategy), ['Trend following', 'Scalping', 'Intuition', 'Other']);
  const now = new Date(Math.floor(T / 1000) * 1000).toISOString();
  for (const t of imp) {
    assert.equal(t.source, 'import');
    assert.equal(t.status, 'closed');
    assert.equal(t.market, 'Crypto');
    assert.equal(t.created_at, now);
    assert.equal(t.updated_at, now);
    assert.match(t.id, /^[0-9a-f-]{36}$/);
  }
  assert.equal(imp[0].total_size, 1300);
  assert.equal(imp[0].size_count, 2);
  assert.equal(imp[0].grade_note, 'clean');
  assert.equal(imp[1].type, 'SHORT');
  assert.equal(imp[3].feeling_before, 'ไม่รู้ — calm');
  const sizes = readSizes(b);
  assert.equal(sizes.length, 6);
  assert.deepEqual(sizes[0], { trade_id: 'hand-1', seq: 1, date: '2026-12-01', size: 3 });
  assert.deepEqual(sizes.filter((s) => s.trade_id === imp[0].id), [
    { trade_id: imp[0].id, seq: 1, date: '2026-09-01', size: 100 },
    { trade_id: imp[0].id, seq: 2, date: '2026-09-01', size: 1200 }
  ]);
});

test('the real run adds missing Lists values once, case-insensitively', () => {
  const b = setup({ report: GRADED_REPORT, alerts: ['YES'] });
  b.ctx.runImport_(SRC, 'import');
  const lists = plain(b.ctx.readTable_('Lists'));
  assert.deepEqual(lists.slice(4), [
    { list: 'market', value: 'Crypto', parent: '', active: true, sort: 2 },
    { list: 'instrument', value: 'ETH', parent: 'Crypto', active: true, sort: 2 },
    { list: 'instrument', value: 'SOL', parent: 'Crypto', active: true, sort: 3 },
    { list: 'strategy', value: 'Intuition', parent: '', active: true, sort: 3 },
    { list: 'strategy', value: 'Other', parent: '', active: true, sort: 4 }
  ]);
  assert.equal(lists.length, 9);
});

test('the real run asks first, bumps the version once and toasts the exact copy', () => {
  const b = setup({ report: GRADED_REPORT, alerts: ['YES'] });
  b.ctx.runImport_(SRC, 'import');
  assert.equal(version(b), 8);
  assert.equal(b.lock.waitCalls.length, 1);
  assert.deepEqual(b.toasts, [['Imported 4 trades. P/L total 1,224.51.', 'Trading Journal']]);
  const confirm = alerts(b)[0];
  assert.equal(confirm[3], 'YES_NO');
  assert.match(confirm[2], /This Sheet already has 1 other trades \(not from the import\)\. They will stay\.\n\n2 trades will be imported with no grade\.\n\nContinue\?$/);
});

test('a negative P/L total is shown with a minus sign', () => {
  const rows = sourceRows();
  rows[4][0][COL.pl] = -0.1;
  const b = setup({ src: source({ rows }), alerts: ['YES'] });
  b.ctx.runImport_(SRC, 'import');
  assert.deepEqual(b.toasts, [['Imported 4 trades. P/L total −10.15.', 'Trading Journal']]);
});

test('a second real run refuses', () => {
  const b = setup({ alerts: ['YES', 'YES'] });
  b.ctx.runImport_(SRC, 'import');
  const before = snapshot(b);
  const r = plain(b.ctx.runImport_(SRC, 'import'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), before);
  assert.equal(version(b), 8);
  assert.equal(b.toasts.length, 1);
  assert.match(alerts(b).at(-1)[2], /replace imported rows/);
  assert.equal(b.uiScript.alerts.length, 1, 'the second run asked nothing');
});

test('replace removes only import trades and their sizes, then imports again', () => {
  const b = setup({ alerts: ['YES', 'YES'] });
  b.ctx.runImport_(SRC, 'import');
  const oldIds = readTrades(b).slice(1).map((t) => t.id);
  const r = plain(b.ctx.runImport_(SRC, 'replace'));
  assert.equal(r.ok, true);
  assert.equal(version(b), 9);
  const trades = readTrades(b);
  assert.equal(trades.length, 5);
  assert.equal(trades[0].id, 'hand-1');
  assert.equal(trades[0].source, 'app');
  for (const t of trades.slice(1)) assert.ok(!oldIds.includes(t.id));
  const sizes = readSizes(b);
  assert.equal(sizes.length, 6);
  assert.deepEqual(sizes[0], { trade_id: 'hand-1', seq: 1, date: '2026-12-01', size: 3 });
  for (const s of sizes) assert.ok(!oldIds.includes(s.trade_id));
  assert.equal(plain(b.ctx.readTable_('Lists')).length, 9, 'no duplicates on the second pass');
  assert.match(alerts(b).at(-1)[2], /This Sheet already has 1 other trades \(not from the import\)\. They will stay\.\n\n4 trades will be imported with no grade\.\n\nContinue\?$/);
  assert.deepEqual(b.toasts.at(-1), ['Imported 4 trades. P/L total 1,224.51.', 'Trading Journal']);
});

test('replace refuses when an imported trade has a linked fee', () => {
  const b = setup({ alerts: ['YES', 'YES'] });
  b.ctx.runImport_(SRC, 'import');
  const id = readTrades(b)[2].id;
  b.ss.tabs.Fees.push(['fee-1', '2026-09-02', id, 'trading', 1.5, '', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z']);
  const before = snapshot(b);
  const r = plain(b.ctx.runImport_(SRC, 'replace'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), before);
  assert.equal(version(b), 8);
  assert.match(alerts(b).at(-1)[2], /fee/);
});

// The pre-dialog checks pass, then the Sheet changes while the confirmation is open: the in-lock checks must refuse.
test('import refuses inside the lock when imported trades appear while the confirmation is open', () => {
  let after;
  const confirm = () => {
    const row = b.ss.tabs.Trades[1].slice();
    row[TRADES_H.indexOf('id')] = 'other-import';
    row[TRADES_H.indexOf('source')] = 'import';
    b.ss.tabs.Trades.push(row);
    after = snapshot(b);
    return 'YES';
  };
  const b = setup({ alerts: [confirm] });
  const r = plain(b.ctx.runImport_(SRC, 'import'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), after);
  assert.equal(version(b), 7);
  assert.deepEqual(b.toasts, []);
  assert.match(alerts(b).at(-1)[2], /already has imported trades/);
});

test('replace refuses inside the lock when a fee is linked while the confirmation is open', () => {
  let after;
  const confirm = () => {
    const id = readTrades(b)[2].id;
    b.ss.tabs.Fees.push(['fee-1', '2026-09-02', id, 'trading', 1.5, '', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z']);
    after = snapshot(b);
    return 'YES';
  };
  const b = setup({ alerts: ['YES', confirm] });
  b.ctx.runImport_(SRC, 'import');
  const r = plain(b.ctx.runImport_(SRC, 'replace'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), after);
  assert.equal(version(b), 8);
  assert.equal(b.toasts.length, 1);
  assert.match(alerts(b).at(-1)[2], /fees linked to them, so nothing was replaced/);
});

test('cancelling the confirmation writes nothing', () => {
  for (const mode of ['import', 'replace']) {
    const b = setup({ alerts: ['NO'] });
    const before = snapshot(b);
    const r = plain(b.ctx.runImport_(SRC, mode));
    assert.equal(r.ok, false, mode);
    assert.equal(snapshot(b), before, mode);
    assert.equal(version(b), 7, mode);
    assert.deepEqual(b.toasts, [], mode);
  }
});

test('rows dated before 10 Aug 2026 are skipped and noted, not counted', () => {
  const rows = sourceRows();
  rows.unshift([srow({ name: 'TEST', date: '22 Jul 2026', type: '??', s1: 1, rule: 'No', entry: 1, exit: 1, pl: 500 }), '#ff0000']);
  rows.unshift([srow({ name: 'TEST', date: new Date(Date.UTC(2026, 7, 8, 17)), type: 'LONG', s1: 1, rule: 'No', entry: 1, exit: 1, pl: 7 }), '#ff0000']);
  const b = setup({ src: source({ rows }), alerts: ['YES'] });
  assert.equal(b.ctx.IMPORT_FROM_DATE, '2026-08-10');
  const dry = plain(b.ctx.runImport_(SRC, 'dry'));
  assert.equal(dry.ok, true);
  assert.equal(dry.count, 4);
  assert.equal(dry.plCents, 122451);
  assert.deepEqual(dry.blocking, []);
  assert.match(reportText(b), /^2 rows dated before 10 Aug 2026 were skipped: Row 22 \(2026-08-09\), Row 23 \(2026-07-22\)$/m);
  assert.match(reportText(b), /^#ff0000\|1$/m, 'skipped rows are not in the colour count');
  b.ctx.runImport_(SRC, 'import');
  assert.deepEqual(readTrades(b).slice(1).map((t) => t.instrument), ['BTC', 'ETH', 'eth', 'SOL']);
});

test('the skipped-rows note lists each row by source row number and date', () => {
  const early = (date) => [srow({ name: 'TEST', date, type: 'LONG', s1: 1, rule: 'No', entry: 1, exit: 1, pl: 1 }), '#ffffff'];
  const rows = sourceRows();
  rows.splice(1, 0, early('22 Jul 2026'));
  rows.push(early('1 Aug 2026'));
  const b = setup({ src: source({ rows }) });
  const r = plain(b.ctx.runImport_(SRC, 'dry'));
  assert.equal(r.count, 4);
  assert.equal(r.notes[0], '2 rows dated before 10 Aug 2026 were skipped: Row 23 (2026-07-22), Row 28 (2026-08-01)');
});

test('no skipped-rows note when nothing is before 10 Aug 2026', () => {
  const b = setup();
  b.ctx.runImport_(SRC, 'dry');
  assert.doesNotMatch(reportText(b), /were skipped/);
});

test('date cells are read in the source spreadsheet time zone', () => {
  const rows = sourceRows();
  // Midnight 1 Sep in Singapore is still 31 Aug in Bangkok.
  rows[0][0][COL.date] = new Date(Date.UTC(2026, 7, 31, 16, 0, 0));
  const b = setup({ src: source({ rows, timeZone: 'Asia/Singapore' }), alerts: ['YES'] });
  b.ctx.runImport_(SRC, 'import');
  const btc = readTrades(b)[1];
  assert.equal(btc.date_sold, '2026-09-01');
  assert.equal(btc.date_opened, '2026-09-01');
});

test('a white fill gives no grade and no note', () => {
  const rows = sourceRows();
  rows[4][1] = '#ffffff';
  const b = setup({ src: source({ rows }), report: [['Grade colours'], ['colour', 'rows', 'grade'], ['#ffffff', 1, 'green']], alerts: ['YES'] });
  const r = plain(b.ctx.runImport_(SRC, 'import'));
  assert.equal(r.ok, true);
  assert.equal(readTrades(b)[4].grade, '');
  assert.ok(!r.notes.some((n) => n.includes('#ffffff')));
});

test('a missing source tab is reported and nothing is written', () => {
  const src = source();
  src.sheets = { Other: [['x']] };
  const b = setup({ src });
  const before = snapshot(b);
  const r = plain(b.ctx.runImport_(SRC, 'dry'));
  assert.equal(r.ok, false);
  assert.equal(snapshot(b), before);
  assert.match(alerts(b)[0][2], /New FUTURE Trading/);
});

test('the source link: a full URL and a bare id both resolve to the id', () => {
  const b = setup();
  assert.equal(b.ctx.importSourceId_(`https://docs.google.com/spreadsheets/d/${SRC}/edit#gid=0`), SRC);
  assert.equal(b.ctx.importSourceId_(`  ${SRC}  `), SRC);
  assert.equal(b.ctx.importSourceId_('hello'), '');
  assert.equal(b.ctx.importSourceId_(''), '');
});

test('the menu handler prompts with the exact text and remembers the source', () => {
  const b = setup({ prompts: [{ button: 'OK', text: `https://docs.google.com/spreadsheets/d/${SRC}/edit` }, { button: 'OK', text: '' }] });
  b.ctx.importDryRun();
  const p1 = b.uiCalls[0];
  assert.equal(p1[0], 'prompt');
  assert.equal(p1[2], 'Paste the link to the old tracker (opened as a Google Sheet)');
  assert.equal(p1[3], 'OK_CANCEL');
  assert.equal(b.props.getProperty('IMPORT_SOURCE_ID'), SRC);
  assert.ok(b.ss.tabs['Import report']);
  // Second time: the last source is suggested, and an empty answer uses it.
  b.ss.tabs['Import report'].length = 0;
  b.ctx.importDryRun();
  const p2 = b.uiCalls.filter((c) => c[0] === 'prompt')[1];
  assert.ok(p2[2].startsWith('Paste the link to the old tracker (opened as a Google Sheet)'));
  assert.ok(p2[2].includes(SRC));
  assert.equal(b.ss.tabs['Import report'][0][0], 'Import report');
});

test('cancelling the source prompt does nothing', () => {
  for (const fn of ['importDryRun', 'importRun', 'importReplace']) {
    const b = setup({ prompts: [{ button: 'CANCEL', text: SRC }] });
    const before = snapshot(b);
    b.ctx[fn]();
    assert.equal(snapshot(b), before, fn);
    assert.equal(b.ss.tabs['Import report'], undefined, fn);
    assert.equal(b.props.getProperty('IMPORT_SOURCE_ID'), null, fn);
  }
});

test('the menu handlers pass their mode on', () => {
  const b = setup({ prompts: [{ text: SRC }, { text: SRC }], alerts: ['YES', 'NO'] });
  b.ctx.importRun();
  assert.equal(readTrades(b).length, 5);
  b.ctx.importReplace();
  assert.match(alerts(b).at(-1)[2], /Continue\?$/);
  assert.equal(version(b), 8);
});

test('an unreadable link or source is reported', () => {
  const b = setup({ prompts: [{ text: 'not a link' }] });
  b.ctx.importDryRun();
  assert.equal(alerts(b).length, 1);
  assert.equal(b.props.getProperty('IMPORT_SOURCE_ID'), null);
  const b2 = setup();
  const r = plain(b2.ctx.runImport_('1ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ', 'dry'));
  assert.equal(r.ok, false);
  assert.equal(alerts(b2).length, 1);
});

test('the confirmation warns how many trades will have no grade', () => {
  // GRADED_REPORT grades green and yellow; red (eth) and #123456 (SOL) give no grade.
  const b = setup({ report: GRADED_REPORT, alerts: ['NO', 'NO'] });
  b.ctx.runImport_(SRC, 'import');
  assert.match(alerts(b)[0][2], /They will stay\.\n\n2 trades will be imported with no grade\.\n\nContinue\?$/);
  b.ctx.runImport_(SRC, 'replace');
  assert.match(alerts(b)[1][2], /\n\n2 trades will be imported with no grade\.\n\nContinue\?$/);
});

test('no ungraded line when every trade gets a grade', () => {
  const report = [['Grade colours'], ['colour', 'rows', 'grade'], ['#34a853', 1, 'green'], ['#ffff00', 1, 'yellow'], ['#ff0000', 1, 'red'], ['#123456', 1, 'red']];
  const b = setup({ report, alerts: ['NO'] });
  b.ctx.runImport_(SRC, 'import');
  assert.doesNotMatch(alerts(b)[0][2], /no grade/);
});

test('replace refuses linked fees before asking for confirmation', () => {
  const b = setup({ alerts: ['YES'] });
  b.ctx.runImport_(SRC, 'import');
  const id = readTrades(b)[2].id;
  b.ss.tabs.Fees.push(['fee-1', '2026-09-02', id, 'trading', 1.5, '', '2026-12-29T00:00:00.000Z', '2026-12-29T00:00:00.000Z']);
  const asked = b.uiCalls.filter((c) => c[0] === 'alert' && c[3] === 'YES_NO').length;
  const r = plain(b.ctx.runImport_(SRC, 'replace'));
  assert.equal(r.ok, false);
  assert.equal(b.uiCalls.filter((c) => c[0] === 'alert' && c[3] === 'YES_NO').length, asked, 'no confirmation was asked');
  assert.match(alerts(b).at(-1)[2], /fee/);
  assert.equal(version(b), 8);
});

test('the source is remembered only when it opens', () => {
  const bad = '1ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ';
  const b = setup({ prompts: [{ text: bad }] });
  b.ctx.importDryRun();
  assert.equal(b.props.getProperty('IMPORT_SOURCE_ID'), null);
  const b2 = setup({ prompts: [{ text: SRC }] });
  b2.ctx.importDryRun();
  assert.equal(b2.props.getProperty('IMPORT_SOURCE_ID'), SRC);
});
