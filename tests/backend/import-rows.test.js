import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const b = loadBackend();
const plain = (v) => JSON.parse(JSON.stringify(v));
const date = (v) => b.ctx.parseOldDate_(v);
const num = (v) => b.ctx.parseOldNumber_(v);
const strat = (v) => plain(b.ctx.mapStrategy_(v));
const NOW = '2026-12-29T03:04:05.000Z';
const COL = { name: 1, date: 2, type: 3, s1: 4, s2: 5, s3: 6, s4: 7, s5: 8, total: 9, vol: 10, strategy: 11, rule: 12, entry: 13, exit: 14, pl: 15, x: 23, y: 24, before: 19, during: 20, after: 21, note: 22 };

// A good source row (columns A..Y); `over` replaces cells by name.
function row(over = {}) {
  const values = new Array(25).fill('');
  const cells = {
    name: 'BTC', date: '2 Sept 2026', type: 'Long', s1: 100, s2: '1,200', s3: 50.5, total: 999, vol: 0.25,
    strategy: 'Technical - Trend following', rule: 'No', entry: '65,000', exit: 66000, pl: -12.345,
    before: ' ใจเย็น ', during: 'ok', after: 'done', note: 'เข้าดี', x: 'drop me', y: 'drop me too', ...over
  };
  for (const [k, v] of Object.entries(cells)) values[COL[k]] = v;
  return values;
}
const convert = (over, background = '#34A853', n = 37) => plain(b.ctx.importRow_(row(over), background, n, NOW));

test('parseOldDate_ reads text dates in the shapes the tracker uses', () => {
  for (const v of ['2 Sept 2026', '02 Sep 2026', '2 september 2026', '2 SEPT 2026', '  2 Sep 2026  ']) {
    assert.equal(date(v), '2026-09-02', v);
  }
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  months.forEach((m, i) => {
    const want = `2026-${String(i + 1).padStart(2, '0')}-15`;
    assert.equal(date(`15 ${m} 2026`), want, m);
    assert.equal(date(`15 ${m.slice(0, 3)} 2026`), want, m.slice(0, 3));
  });
  assert.equal(date('29 Feb 2028'), '2028-02-29');
});

test('parseOldDate_ never guesses', () => {
  for (const v of ['2/9/2026', 'Sept 2026', '', '   ', null, undefined, '31 Sept 2026', '29 Feb 2026', '0 Jan 2026',
    '2 Septem 2026', '2 Sept 26', '2026-09-02', 45000, new b.ctx.Date(NaN)]) {
    assert.equal(date(v), null, String(v));
  }
});

test('parseOldDate_ formats a Date cell as its Bangkok date', () => {
  assert.equal(date(new b.ctx.Date(Date.UTC(2026, 8, 2, 1, 0, 0))), '2026-09-02');
  // Bangkok midnight is the previous day in UTC.
  assert.equal(date(new b.ctx.Date(Date.UTC(2026, 8, 1, 17, 0, 0))), '2026-09-02');
});

test('parseOldNumber_ reads numbers, blanks and text', () => {
  assert.equal(num('1,200'), 1200);
  assert.equal(num('-1,234,567.5'), -1234567.5);
  assert.equal(num(' 15 '), 15);
  assert.equal(num('1 200'), 1200);
  assert.equal(num('.5'), 0.5);
  assert.equal(num(-3.25), -3.25);
  assert.equal(num(0), 0);
  for (const v of ['', '   ', null, undefined]) assert.equal(num(v), '', String(v));
  for (const v of ['n/a', '—', '1,2', '12,00', '0x10', '1e3', '$5', '-', true, NaN, Infinity]) {
    assert.equal(num(v), null, String(v));
  }
});

test('mapStrategy_ follows the PRD table exactly', () => {
  const table = {
    'Technical - Trend following': 'Trend following',
    'Technical - Candle reversal': 'Candle reversal',
    'Technical - EMA SMA line': 'EMA / SMA line',
    'Trend Checking': 'Trend checking',
    'Intuition': 'Intuition',
    'Intuition ETH graph': 'Intuition',
    'Overnight with stoploss': 'Overnight with stop loss',
    'Trust chatgroup': 'Trust chat group',
    'Scalping': 'Scalping',
    'Trendline': 'Trendline',
    'Overnight': 'Overnight',
    'Reverse last position': 'Reverse last position',
    'Against trend': 'Against trend',
    'Emotion': 'Emotion'
  };
  for (const [from, to] of Object.entries(table)) {
    assert.deepEqual(strat(`  ${from} `), { strategy: to, prefix: '' }, from);
  }
});

test('mapStrategy_ sends anything else to Other and keeps the text', () => {
  assert.deepEqual(strat(' Gut feel '), { strategy: 'Other', prefix: 'Gut feel' });
  assert.deepEqual(strat('scalping'), { strategy: 'Other', prefix: 'scalping' });
  assert.deepEqual(strat('constructor'), { strategy: 'Other', prefix: 'constructor' });
  for (const v of ['', '   ', null, undefined]) assert.deepEqual(strat(v), { strategy: 'Other', prefix: '' });
});

test('importRow_ converts a full good row', () => {
  const r = convert();
  assert.deepEqual(r.blocking, []);
  assert.deepEqual(r.notes, []);
  assert.equal(r.colour, '#34a853');
  const { id, ...trade } = r.trade;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(trade, {
    status: 'closed', date_opened: '2026-09-02', date_sold: '2026-09-02', market: 'Crypto', instrument: 'BTC', type: 'LONG',
    total_size: 1350.5, size_count: 3, total_vol: 0.25, strategy: 'Trend following', rule_break: 'No',
    entry_price: 65000, exit_price: 66000, profit_loss: -12.35,
    feeling_before: 'ใจเย็น', feeling_during: 'ok', feeling_after: 'done', grade: '', grade_note: 'เข้าดี',
    source: 'import', created_at: NOW, updated_at: NOW
  });
  assert.deepEqual(Object.keys(r.trade).sort(), plain(b.ctx.SCHEMA.Trades.headers).sort());
  assert.deepEqual(r.sizes, [
    { seq: 1, date: '2026-09-02', size: 100 },
    { seq: 2, date: '2026-09-02', size: 1200 },
    { seq: 3, date: '2026-09-02', size: 50.5 }
  ]);
});

test('importRow_ handles gaps, blanks and a Date cell', () => {
  const r = convert({ date: new b.ctx.Date(Date.UTC(2026, 8, 1, 17)), type: ' short ', s1: '', s2: 10, s3: '', s5: 20, vol: '', note: '' }, undefined);
  assert.deepEqual(r.blocking, []);
  assert.equal(r.trade.date_sold, '2026-09-02');
  assert.equal(r.trade.type, 'SHORT');
  assert.equal(r.trade.total_vol, '');
  assert.equal(r.trade.total_size, 30);
  assert.deepEqual(r.sizes.map((s) => [s.seq, s.size]), [[1, 10], [2, 20]]);
});

test('importRow_ puts an unmapped strategy at the start of feeling_before and notes it', () => {
  const r = convert({ strategy: 'ตามข่าว', before: 'calm' });
  assert.equal(r.trade.strategy, 'Other');
  assert.equal(r.trade.feeling_before, 'ตามข่าว — calm');
  assert.deepEqual(r.notes, ['Row 37: strategy "ตามข่าว" became Other']);
  assert.deepEqual(r.blocking, []);
  assert.equal(convert({ strategy: 'Gut feel', before: '  ' }).trade.feeling_before, 'Gut feel');
  const empty = convert({ strategy: '', before: 'calm' });
  assert.equal(empty.trade.strategy, 'Other');
  assert.equal(empty.trade.feeling_before, 'calm');
  assert.deepEqual(empty.notes, []);
});

test('importRow_ reports each blocking problem once, naming the row', () => {
  const cases = [
    [{ date: '31 Sept 2026' }, 'date "31 Sept 2026" could not be read'],
    [{ date: '' }, 'date is empty'],
    [{ type: '' }, 'type is empty'],
    [{ type: 'Both' }, 'type "Both" is not LONG or SHORT'],
    [{ rule: 'Maybe' }, 'rule_break "Maybe" is not No, Yes or Yes and No'],
    [{ rule: '' }, 'rule_break "" is not No, Yes or Yes and No'],
    [{ s2: 'n/a' }, 'size 2 "n/a" is not a number'],
    [{ s1: '—', s2: '', s3: '' }, 'size 1 "—" is not a number'],
    [{ vol: 'n/a' }, 'total_vol "n/a" is not a number'],
    [{ entry: 'n/a' }, 'entry_price "n/a" is not a number'],
    [{ exit: '—' }, 'exit_price "—" is not a number'],
    [{ pl: 'n/a' }, 'profit_loss "n/a" is not a number'],
    [{ s1: '', s2: '', s3: '' }, 'no sizes'],
    // Rejected by normalizeTrade_.
    [{ entry: '' }, 'entry_price is not valid'],
    [{ exit: 0 }, 'exit_price is not valid'],
    [{ pl: '' }, 'profit_loss is not valid'],
    [{ s2: -5 }, 'sizes is not valid'],
    [{ vol: -1 }, 'total_vol is not valid'],
    [{ name: 'x'.repeat(61) }, 'instrument is not valid'],
    [{ note: 'x'.repeat(501) }, 'grade_note is not valid']
  ];
  for (const [over, message] of cases) {
    assert.deepEqual(convert(over).blocking, [`Row 37: ${message}`], message);
  }
});

test('importRow_ does not hide an unexpected error', () => {
  const x = loadBackend();
  x.ctx.normalizeTrade_ = () => { throw new Error('boom'); };
  assert.throws(() => x.ctx.importRow_(row(), '#ffffff', 37, NOW), /boom/);
});
