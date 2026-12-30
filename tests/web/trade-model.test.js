import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRADE_RULES, emptyForm, fromTrade, validateTrade, toPayload, openPositions, closedOn,
  sizeLabel, sizeSummary, listOptions, linkedFeeCount, findListValue, instrumentBelongs, openLabel, positionName, positionFacts, isActiveRow, editSyncAction, followOpenDate, rollToToday
} from '../../web/js/trades/model.js';
import { NOTICE_COPY } from '../../web/js/ui/notice.js';

function validForm(over = {}) {
  return {
    ...emptyForm('2026-12-09'),
    instrument: 'BTC', strategy: 'Breakout', entry_price: '55,524.00', exit_price: '56,000.00',
    profit_loss: '100.00', sizes: [{ date: '2026-12-09', size: '14,000' }], ...over
  };
}

test('TRADE_RULES mirrors the backend', () => {
  assert.deepEqual(TRADE_RULES.status, ['open', 'closed']);
  assert.deepEqual(TRADE_RULES.rule_break, ['No', 'Yes', 'Yes and No']);
  assert.deepEqual(TRADE_RULES.grade, ['', 'green', 'yellow', 'red']);
  assert.equal(TRADE_RULES.sizesMax, 50);
  assert.equal(TRADE_RULES.feelingMax, 5000);
});

test('emptyForm defaults and keep', () => {
  const f = emptyForm('2026-12-09');
  assert.equal(f.isNew, true);
  assert.equal(f.status, 'closed');
  assert.equal(f.market, 'Crypto');
  assert.equal(f.rule_break, 'No');
  assert.equal(f.type, 'LONG');
  assert.deepEqual(f.sizes, [{ date: '2026-12-09', size: '' }]);
  const k = emptyForm('2026-12-09', { market: 'Forex', instrument: 'EURUSD', date_opened: '2026-12-01' });
  assert.equal(k.market, 'Forex');
  assert.equal(k.instrument, 'EURUSD');
  assert.equal(k.date_opened, '2026-12-01');
  assert.equal(k.date_sold, '2026-12-01');
  assert.deepEqual(k.sizes, [{ date: '2026-12-01', size: '' }]);
  assert.notEqual(emptyForm('2026-12-09').id, emptyForm('2026-12-09').id);
});

test('validateTrade accepts a good form and an open form without exit', () => {
  assert.deepEqual(validateTrade(validForm()), {});
  assert.deepEqual(validateTrade(validForm({ status: 'open', exit_price: '', profit_loss: '', date_sold: '' })), {});
  assert.deepEqual(validateTrade(validForm({ profit_loss: '−684.07' })), {});
});

test('validateTrade field errors', () => {
  assert.ok(validateTrade(validForm({ entry_price: '' })).entry_price);
  assert.ok(validateTrade(validForm({ entry_price: '0' })).entry_price);
  assert.ok(validateTrade(validForm({ exit_price: '' })).exit_price);
  assert.ok(validateTrade(validForm({ profit_loss: '' })).profit_loss);
  assert.ok(validateTrade(validForm({ instrument: '  ' })).instrument);
  assert.ok(validateTrade(validForm({ strategy: '' })).strategy);
  assert.ok(validateTrade(validForm({ total_vol: '-1' })).total_vol);
  assert.deepEqual(validateTrade(validForm({ total_vol: '' })), {});
  assert.ok(validateTrade(validForm({ date_opened: '2026-02-30' })).date_opened);
  assert.ok(validateTrade(validForm({ grade: 'blue' })).grade);
  assert.ok(validateTrade(validForm({ grade_note: 'x'.repeat(501) })).grade_note);
  assert.ok(validateTrade(validForm({ feeling_during: 'x'.repeat(5001) })).feeling_during);
});

test('validateTrade sizes', () => {
  const e = validateTrade(validForm({ sizes: [{ date: '2026-12-09', size: '14,000' }, { date: '2026-12-09', size: '0' }] }));
  assert.ok(e.sizes);
  assert.ok(e['sizes.1']);
  assert.equal(e['sizes.0'], undefined);
  assert.ok(validateTrade(validForm({ sizes: [] })).sizes);
  // size dated before the position opened
  assert.ok(validateTrade(validForm({ sizes: [{ date: '2026-12-08', size: '5' }] })).sizes);
});

test('validateTrade date_sold before date_opened (Review Focus 5)', () => {
  const e = validateTrade(validForm({ date_opened: '2026-12-09', date_sold: '2026-12-08', sizes: [{ date: '2026-12-09', size: '1' }] }));
  assert.ok(e.date_sold);
  assert.ok(validateTrade(validForm({ date_sold: '' })).date_sold);
});

test('toPayload', () => {
  const p = toPayload(validForm({
    instrument: ' BTC ', total_vol: '',
    sizes: [{ date: '2026-12-09', size: '14,000' }, { date: '2026-12-09', size: '1' }]
  }));
  assert.equal(p.sizes[0].size, 14000);
  assert.deepEqual(p.sizes.map((s) => s.seq), [1, 2]);
  assert.equal(p.instrument, 'BTC');
  assert.equal(p.total_vol, '');
  assert.equal(p.entry_price, 55524);
  assert.equal('isNew' in p, false);
  assert.equal('total_size' in p, false);
  assert.equal('size_count' in p, false);
  const o = toPayload(validForm({ status: 'open' }));
  assert.equal(o.exit_price, '');
  assert.equal(o.profit_loss, '');
  assert.equal(o.date_sold, '');
  assert.equal(toPayload(validForm({ profit_loss: '−684.07' })).profit_loss, -684.07);
});

const stored = {
  id: 't1', status: 'closed', date_opened: '2026-12-01', date_sold: '2026-12-05', market: 'Crypto', instrument: 'BTC',
  type: 'SHORT', total_vol: 0.25, strategy: 'Breakout', rule_break: 'Yes', entry_price: 55524.5, exit_price: 54000,
  profit_loss: -684.07, feeling_before: 'a', feeling_during: '', feeling_after: 'c', grade: 'red', grade_note: 'n',
  total_size: 15000, size_count: 2, created_at: '2026-12-01T01:00:00Z', updated_at: '2026-12-05T01:00:00Z', source: 'app'
};
const storedSizes = [
  { trade_id: 't1', seq: 2, date: '2026-12-03', size: 1000 },
  { trade_id: 't1', seq: 1, date: '2026-12-01', size: 14000 }
];

test('fromTrade formats and round-trips', () => {
  const f = fromTrade(stored, storedSizes);
  assert.equal(f.isNew, false);
  assert.equal(f.base_updated_at, stored.updated_at);
  assert.equal(f.entry_price, '55,524.50');
  assert.equal(f.total_vol, '0.2500');
  assert.equal(f.profit_loss, '−684.07');
  assert.deepEqual(f.sizes, [{ date: '2026-12-01', size: '14,000' }, { date: '2026-12-03', size: '1,000' }]);
  assert.deepEqual(validateTrade(f), {});
  const p = toPayload(f);
  assert.equal(p.base_updated_at, stored.updated_at);
  assert.deepEqual(p.sizes, [
    { seq: 1, date: '2026-12-01', size: 14000 }, { seq: 2, date: '2026-12-03', size: 1000 }
  ]);
  for (const k of ['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_vol', 'strategy',
    'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note']) {
    assert.equal(p[k], stored[k], k);
  }
});

test('fromTrade handles open trade with empty cells', () => {
  const f = fromTrade({ ...stored, status: 'open', date_sold: '', exit_price: '', profit_loss: '', total_vol: '', updated_at: undefined }, storedSizes);
  assert.equal(f.status, 'open');
  assert.equal(f.exit_price, '');
  assert.equal(f.total_vol, '');
  assert.equal(f.base_updated_at, '');
});

test('openPositions', () => {
  const data = { trades: [
    { id: 'b', status: 'open', date_opened: '2026-12-05' },
    { id: 'a', status: 'open', date_opened: '2026-12-01' },
    { id: 'c', status: 'closed', date_opened: '2026-11-01', date_sold: '2026-12-02' }
  ] };
  const r = openPositions(data, '2026-12-09');
  assert.deepEqual(r.map((x) => x.trade.id), ['a', 'b']);
  assert.equal(r[0].daysHeld, 9);
  assert.deepEqual(openPositions({}, '2026-12-09'), []);
});

test('closedOn', () => {
  const data = { trades: [
    { id: 'old', status: 'closed', date_sold: '2026-12-09', created_at: '2026-12-09T01:00:00Z' },
    { id: 'new', status: 'closed', date_sold: '2026-12-09', created_at: '2026-12-09T05:00:00Z' },
    { id: 'queued', status: 'closed', date_sold: '2026-12-09' },
    { id: 'other', status: 'closed', date_sold: '2026-12-08', created_at: '2026-12-08T01:00:00Z' },
    { id: 'open', status: 'open', date_sold: '' }
  ] };
  assert.deepEqual(closedOn(data, '2026-12-09').map((t) => t.id), ['queued', 'new', 'old']);
  assert.deepEqual(closedOn({}, '2026-12-09'), []);
});

test('fromTrade never rounds stored numbers (ruling R3)', () => {
  const f = (over, sizes) => fromTrade({ ...stored, ...over }, sizes || storedSizes);
  assert.equal(f({ entry_price: 0.0000123 }).entry_price, '0.0000123');
  assert.equal(f({ entry_price: 1e-7 }).entry_price, '0.0000001');
  assert.equal(f({ entry_price: 55524 }).entry_price, '55,524.00');
  assert.equal(f({ total_vol: 259.23 }).total_vol, '259.2300');
  assert.equal(f({}, [{ seq: 1, date: '2026-12-01', size: 0.5 }]).sizes[0].size, '0.5');
  assert.equal(f({}, [{ seq: 1, date: '2026-12-01', size: 12000 }]).sizes[0].size, '12,000');
});

test('fromTrade to toPayload is exact for small price and fractional size', () => {
  const t = { ...stored, entry_price: 0.0000123, exit_price: 0.0000456 };
  const p = toPayload(fromTrade(t, [{ seq: 1, date: '2026-12-01', size: 0.5 }]));
  assert.equal(p.entry_price, 0.0000123);
  assert.equal(p.exit_price, 0.0000456);
  assert.deepEqual(p.sizes, [{ seq: 1, date: '2026-12-01', size: 0.5 }]);
});

test('sizeLabel', () => {
  assert.equal(sizeLabel(0), 'First entry');
  assert.equal(sizeLabel(1), 'Add 1');
  assert.equal(sizeLabel(2), 'Add 2');
});

test('sizeSummary totals valid rows and counts adds', () => {
  assert.equal(sizeSummary([{ size: '14,000' }]), 'Total 14,000 · 0 adds');
  assert.equal(sizeSummary([{ size: '14,000' }, { size: '6,000' }]), 'Total 20,000 · 1 add');
  assert.equal(sizeSummary([{ size: '0.1' }, { size: '0.2' }, { size: '' }]), 'Total 0.30 · 2 adds');
  assert.equal(sizeSummary([{ size: '14 000' }, { size: '5' }]), 'Total 5 · 1 add');
  assert.equal(sizeSummary([]), 'Total 0 · 0 adds');
});

const LISTS = [
  { list: 'market', value: 'Stocks', parent: '', active: true, sort: 2 },
  { list: 'market', value: 'Crypto', parent: '', active: true, sort: 1 },
  { list: 'market', value: 'Forex', parent: '', active: false, sort: 3 },
  { list: 'instrument', value: 'SOL', parent: 'Crypto', active: true, sort: 2 },
  { list: 'instrument', value: 'BTC', parent: 'Crypto', active: true, sort: 1 },
  { list: 'instrument', value: 'DOGE', parent: 'Crypto', active: false, sort: 3 },
  { list: 'instrument', value: 'AAPL', parent: 'Stocks', active: true, sort: 1 },
  { list: 'strategy', value: 'Breakout', parent: '', active: true, sort: 1 },
];

test('listOptions: active, sorted, filtered by parent, keeps the current value', () => {
  assert.deepEqual(listOptions(LISTS, 'market'), ['Crypto', 'Stocks']);
  assert.deepEqual(listOptions(LISTS, 'instrument', { parent: 'Crypto' }), ['BTC', 'SOL']);
  assert.deepEqual(listOptions(LISTS, 'instrument', { parent: 'Stocks' }), ['AAPL']);
  assert.deepEqual(listOptions(LISTS, 'instrument', { parent: 'Crypto', keep: 'DOGE' }), ['BTC', 'SOL', 'DOGE']);
  assert.deepEqual(listOptions(LISTS, 'market', { keep: 'Forex' }), ['Crypto', 'Stocks', 'Forex']);
  assert.deepEqual(listOptions(LISTS, 'market', { keep: 'Crypto' }), ['Crypto', 'Stocks']);
  assert.deepEqual(listOptions(undefined, 'strategy', { keep: '' }), []);
});

test('findListValue matches case-insensitively, trimmed', () => {
  assert.equal(findListValue(LISTS, 'instrument', ' btc ').value, 'BTC');
  assert.equal(findListValue(LISTS, 'market', 'forex').active, false);
  assert.equal(findListValue(LISTS, 'strategy', 'Scalp'), null);
});

test('instrumentBelongs', () => {
  assert.equal(instrumentBelongs(LISTS, 'BTC', 'Crypto'), true);
  assert.equal(instrumentBelongs(LISTS, 'DOGE', 'Crypto'), true);
  assert.equal(instrumentBelongs(LISTS, 'BTC', 'Stocks'), false);
  assert.equal(instrumentBelongs(LISTS, '', 'Stocks'), true);
});

test('openLabel', () => {
  const t = { instrument: 'SOL', type: 'SHORT', date_opened: '2026-12-01' };
  assert.equal(openLabel(t, 9, '2026-12-09'), 'SOL Short · opened 1 Dec · 9 days');
  assert.equal(openLabel({ ...t, type: 'LONG' }, 1, '2026-12-01'), 'SOL Long · opened 1 Dec · 1 day');
  assert.equal(openLabel({ ...t, date_opened: '2025-12-30' }, 345, '2026-12-09'), 'SOL Short · opened 30 Dec 2025 · 345 days');
});

test('positionName', () => {
  const t = { instrument: 'SOL', type: 'SHORT', date_opened: '2026-12-01' };
  assert.equal(positionName(t, '2026-12-09'), 'SOL Short · opened 1 Dec');
  assert.equal(positionName({ ...t, type: 'LONG', date_opened: '2025-12-30' }, '2026-12-09'), 'SOL Long · opened 30 Dec 2025');
  assert.equal(openLabel(t, 9, '2026-12-09'), `${positionName(t, '2026-12-09')} · 9 days`);
});

test('isActiveRow', () => {
  assert.equal(isActiveRow({ active: true }), true);
  assert.equal(isActiveRow({ active: 'TRUE' }), true);
  assert.equal(isActiveRow({ active: false }), false);
  assert.equal(isActiveRow({ active: '' }), false);
  assert.equal(isActiveRow(null), false);
});

test('editSyncAction decisions', () => {
  const base = { queued: false, exists: true, stored: 'U1', base: 'U1', dirty: true, awaitingOwn: false, rejectedConflict: false };
  assert.equal(editSyncAction(base), 'keep');
  assert.equal(editSyncAction({ ...base, exists: false }), 'notFound');
  assert.equal(editSyncAction({ ...base, exists: false, queued: true }), 'keep'); // our own delete
  assert.equal(editSyncAction({ ...base, queued: true, stored: 'U2' }), 'keep');
  assert.equal(editSyncAction({ ...base, stored: 'U2', dirty: false }), 'reload');
  assert.equal(editSyncAction({ ...base, stored: 'U2' }), 'conflict');
  assert.equal(editSyncAction({ ...base, stored: 'U2', awaitingOwn: true }), 'adopt');
  assert.equal(editSyncAction({ ...base, rejectedConflict: true }), 'conflict');
  assert.equal(editSyncAction({ ...base, stored: 'U2', dirty: false, rejectedConflict: true }), 'conflict');
});

test('editSyncAction: a rejected own write is never adopted (lost-update sequence)', () => {
  // 1. Edit queued offline; the form's base is U1.
  let s = { queued: true, exists: true, stored: 'U1', base: 'U1', dirty: true, awaitingOwn: false, rejectedConflict: false };
  assert.equal(editSyncAction(s), 'keep');
  // 2. A refresh lands while still queued: the other device's U2 is now stored.
  s = { ...s, stored: 'U2', awaitingOwn: true };
  assert.equal(editSyncAction(s), 'keep');
  // 3. The flush comes back conflict: dequeued, rejection reported, awaitingOwn cleared.
  s = { ...s, queued: false, awaitingOwn: false, rejectedConflict: true };
  assert.equal(editSyncAction(s), 'conflict');
  // Even if the rejection flag were missed, a rejected write must not look like ours.
  assert.notEqual(editSyncAction({ ...s, rejectedConflict: false, awaitingOwn: false }), 'adopt');
});

test('editSyncAction: own confirmed write is adopted at confirm, then a foreign edit is a conflict', () => {
  // 1. Dirty edit form; our save of this trade is queued (base U0).
  let s = { queued: true, exists: true, stored: 'U0', base: 'U0', dirty: true, awaitingOwn: true, rejectedConflict: false };
  assert.equal(editSyncAction(s), 'keep');
  // 2. sync confirms it and merges the result into the cache: onData shows our U1 at once,
  //    even if the tail refresh fails. The view adopts it and clears awaitingOwn.
  s = { ...s, queued: false, stored: 'U1' };
  assert.equal(editSyncAction(s), 'adopt');
  s = { ...s, base: 'U1', awaitingOwn: false };
  assert.equal(editSyncAction(s), 'keep');
  // 3. Another device saves U2 before our next refresh: not ours, so a conflict.
  assert.equal(editSyncAction({ ...s, stored: 'U2' }), 'conflict');
});

test('followOpenDate: first size and (new form only) date sold follow the open date while unchanged', () => {
  const f = emptyForm('2026-12-09');
  let r = followOpenDate(f, '2026-12-09');
  // nothing changed yet: still equal to the old date, so both now follow
  f.date_opened = '2026-12-08';
  r = followOpenDate(f, '2026-12-09');
  assert.deepEqual(r, { sizes: true, date_sold: true });
  assert.equal(f.sizes[0].date, '2026-12-08');
  assert.equal(f.date_sold, '2026-12-08');
  // The user picks a date sold: it stops following.
  f.date_sold = '2026-12-10';
  f.date_opened = '2026-12-07';
  r = followOpenDate(f, '2026-12-08');
  assert.deepEqual(r, { sizes: true, date_sold: false });
  assert.equal(f.date_sold, '2026-12-10');
  assert.equal(f.sizes[0].date, '2026-12-07');
});

test('followOpenDate: an edit form keeps its date sold', () => {
  const f = { ...emptyForm('2026-12-09'), isNew: false };
  f.date_opened = '2026-12-08';
  assert.deepEqual(followOpenDate(f, '2026-12-09'), { sizes: true, date_sold: false });
  assert.equal(f.date_sold, '2026-12-09');
});

test('NOTICE_COPY has the remote-delete copy', () => {
  assert.equal(NOTICE_COPY.deletedElsewhere, 'This trade was deleted on another device. Your unsaved changes were not kept.');
});

test('linkedFeeCount counts only fees linked to that trade', () => {
  assert.equal(linkedFeeCount({ fees: [] }, 't1'), 0);
  assert.equal(linkedFeeCount({}, 't1'), 0);
  const data = { fees: [{ trade_id: 't1' }, { trade_id: 't2' }, { trade_id: 't1' }, { trade_id: '' }] };
  assert.equal(linkedFeeCount(data, 't1'), 2);
  assert.equal(linkedFeeCount(data, 't2'), 1);
  assert.equal(linkedFeeCount(data, 't3'), 0);
});

test('hasFeesCount copy', () => {
  assert.equal(NOTICE_COPY.hasFeesCount(1), 'This trade has 1 fee entry. Delete it or move it to another position first.');
  assert.equal(NOTICE_COPY.hasFeesCount(3), 'This trade has 3 fee entries. Delete them or move them to another position first.');
});

test('listOptions: non-number sorts go last, ties keep row order', () => {
  const rows = [
    { list: 'x', value: 'blank', active: true, sort: '' },
    { list: 'x', value: 'two', active: true, sort: 2 },
    { list: 'x', value: 'text', active: true, sort: 'abc' },
    { list: 'x', value: 'zero', active: true, sort: 0 },
    { list: 'x', value: 'two-b', active: true, sort: 2 },
    { list: 'x', value: 'none', active: true },
  ];
  assert.deepEqual(listOptions(rows, 'x'), ['zero', 'two', 'two-b', 'blank', 'text', 'none']);
});

test('pnlInputSign colours the Profit/loss box by the sign of what is typed', async () => {
  const { pnlInputSign } = await import('../../web/js/trades/model.js');
  assert.equal(pnlInputSign('6.21'), 'pos');
  assert.equal(pnlInputSign('1,234.50'), 'pos');
  assert.equal(pnlInputSign('-19.90'), 'neg');
  for (const t of ['', '0', '0.00', '-', 'abc', null, undefined]) assert.equal(pnlInputSign(t), '', String(t));
});

test('rollToToday moves a new form\'s default dates to the new trading day', () => {
  const f = emptyForm('2026-12-29');
  f.instrument = 'BTC';
  f.sizes.push({ date: '2026-12-29', size: '5' });
  assert.equal(rollToToday(f, '2026-12-30'), true);
  assert.equal(f.date_opened, '2026-12-30');
  assert.equal(f.date_sold, '2026-12-30');
  assert.deepEqual(f.sizes.map((s) => s.date), ['2026-12-30', '2026-12-30']);
  assert.equal(f.instrument, 'BTC');
});

test('rollToToday leaves dates the user picked, edits and same-day forms alone', () => {
  const picked = { ...emptyForm('2026-12-29'), datesPicked: true };
  assert.equal(rollToToday(picked, '2026-12-30'), false);
  assert.equal(picked.date_opened, '2026-12-29');
  const edit = { ...emptyForm('2026-12-29'), isNew: false };
  assert.equal(rollToToday(edit, '2026-12-30'), false);
  assert.equal(edit.date_opened, '2026-12-29');
  const same = emptyForm('2026-12-30');
  assert.equal(rollToToday(same, '2026-12-30'), false);
});

test('rollToToday keeps a date sold or size date that differs from the open date', () => {
  const f = emptyForm('2026-12-29');
  f.sizes.push({ date: '2026-12-28', size: '' });
  f.date_sold = '2026-12-28';
  rollToToday(f, '2026-12-30');
  assert.equal(f.date_opened, '2026-12-30');
  assert.equal(f.date_sold, '2026-12-28');
  assert.deepEqual(f.sizes.map((s) => s.date), ['2026-12-30', '2026-12-28']);
});

test('emptyForm carries datesPicked from the kept form, and toPayload never sends it', () => {
  assert.equal(emptyForm('2026-12-30').datesPicked, false);
  const kept = emptyForm('2026-12-30', { date_opened: '2026-12-01', datesPicked: true });
  assert.equal(kept.datesPicked, true);
  assert.equal('datesPicked' in toPayload(kept), false);
});

test('positionFacts: size, open date and days held on one line', () => {
  const t = { total_size: 3000, date_opened: '2026-12-27' };
  assert.equal(positionFacts(t, 3, '2026-12-30'), '3,000.00 · opened 27 Dec · 3d');
  assert.equal(positionFacts({ total_size: 1000.5, date_opened: '2025-12-29' }, 366, '2026-12-30'), '1,000.50 · opened 29 Dec 2025 · 366d');
});

test('positionFacts leaves out a size that is not there', () => {
  assert.equal(positionFacts({ total_size: '', date_opened: '2026-12-30' }, 1, '2026-12-30'), 'opened 30 Dec · 1d');
  assert.equal(positionFacts({ date_opened: '2026-12-30' }, 1, '2026-12-30'), 'opened 30 Dec · 1d');
});
