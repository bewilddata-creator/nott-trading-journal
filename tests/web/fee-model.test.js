import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FEE_TYPES, SHARED, emptyFee, fromFee, positionOptions, validateFee, feeWarning,
  amountEcho, toFeePayload, feeRows, feeTotals, rollFeeToToday
} from '../../web/js/fees/model.js';

const TODAY = '2026-12-10';
const T = (id, o) => ({ id, instrument: 'SOL', type: 'SHORT', status: 'open', date_opened: '2026-12-01', date_sold: '', ...o });
const DATA = {
  trades: [
    T('o2', { instrument: 'ETH', type: 'LONG', date_opened: '2026-12-05' }),
    T('o1', {}),
    T('c14', { instrument: 'BTC', type: 'LONG', status: 'closed', date_opened: '2026-11-01', date_sold: '2026-11-26' }),
    T('c15', { instrument: 'XRP', status: 'closed', date_opened: '2026-11-01', date_sold: '2026-11-25' }),
    T('c3', { instrument: 'DOGE', status: 'closed', date_opened: '2026-10-01', date_sold: '2026-12-07' }),
    T('old', { instrument: 'ADA', status: 'closed', date_opened: '2025-01-02', date_sold: '2025-02-01' })
  ],
  fees: []
};

test('constants', () => {
  assert.deepEqual(FEE_TYPES, [['funding', 'Funding'], ['trading', 'Trading'], ['both', 'Both / not sure']]);
  assert.equal(SHARED, 'shared');
});

test('emptyFee and fromFee', () => {
  const f = emptyFee(TODAY, { position: 'o1', fee_type: 'funding' });
  assert.equal(f.isNew, true);
  assert.equal(f.date, TODAY);
  assert.equal(f.position, 'o1');
  assert.equal(f.fee_type, 'funding');
  assert.equal(f.amount, '');
  assert.ok(f.id);
  const g = fromFee({ id: 'x', date: '2026-12-01', trade_id: '', fee_type: 'both', amount: -3.2, note: 'n', updated_at: 'U' });
  assert.equal(g.position, SHARED);
  assert.equal(g.amount, '−3.20');
  assert.equal(g.base_updated_at, 'U');
  assert.equal(g.isNew, false);
  assert.equal(fromFee({ id: 'y', trade_id: 't1', amount: 0.85 }).position, 't1');
});

test('positionOptions', () => {
  const o = positionOptions(DATA, TODAY);
  assert.deepEqual(o.map((x) => x.value), ['o1', 'o2', 'c3', 'c14', SHARED]);
  assert.equal(o[0].label, 'SOL Short · opened 1 Dec');
  assert.equal(o[o.length - 1].label, "All open positions (can't tell which)");
  assert.ok(!o.some((x) => x.value === 'c15'));
  const k = positionOptions(DATA, TODAY, 'old');
  assert.ok(k.some((x) => x.value === 'old' && x.label === 'ADA Short · opened 2 Jan 2025'));
  assert.equal(k[k.length - 1].value, SHARED);
  assert.equal(positionOptions(DATA, TODAY, 'o1').filter((x) => x.value === 'o1').length, 1);
});

test('validateFee', () => {
  const ok = { position: 'o1', date: TODAY, fee_type: 'funding', amount: '-3.2', note: '' };
  assert.deepEqual(validateFee(ok), {});
  assert.equal(validateFee({ ...ok, position: '' }).position, 'Pick a position');
  assert.equal(validateFee({ ...ok, date: '2026-02-30' }).date, 'Enter a valid date');
  assert.equal(validateFee({ ...ok, fee_type: '' }).fee_type, 'Pick a fee type');
  assert.equal(validateFee({ ...ok, amount: '' }).amount, 'Enter an amount that is not 0');
  assert.equal(validateFee({ ...ok, amount: '0' }).amount, 'Enter an amount that is not 0');
  assert.equal(validateFee({ ...ok, amount: '0.004' }).amount, 'Enter an amount that is not 0');
  assert.equal(validateFee({ ...ok, amount: '-0.004' }).amount, 'Enter an amount that is not 0');
  assert.equal(validateFee({ ...ok, amount: 'abc' }).amount, 'Enter an amount that is not 0');
  assert.deepEqual(validateFee({ ...ok, amount: '0.005' }), {});
  assert.equal(validateFee({ ...ok, note: 'x'.repeat(501) }).note, 'Max 500 characters');
  assert.deepEqual(validateFee({ ...ok, note: 'x'.repeat(500), position: SHARED }), {});
});

test('feeWarning', () => {
  const f = (position, date) => ({ position, date });
  assert.equal(feeWarning(f('o1', '2026-11-30'), DATA), 'This is before the position was opened');
  assert.equal(feeWarning(f('o1', '2026-12-01'), DATA), '');
  assert.equal(feeWarning(f('o1', TODAY), DATA), '');
  const twice = "The closing day's fees are already in the trade's profit/loss. This fee may be counted twice.";
  assert.equal(feeWarning(f('c3', '2026-12-07'), DATA), twice);
  assert.equal(feeWarning(f('c3', '2026-12-09'), DATA), twice);
  assert.equal(feeWarning(f('c3', '2026-12-06'), DATA), '');
  assert.equal(feeWarning(f('c3', '2026-09-01'), DATA), 'This is before the position was opened');
  assert.equal(feeWarning(f(SHARED, '2020-01-01'), DATA), '');
  assert.equal(feeWarning(f('o1', 'bad'), DATA), '');
  assert.equal(feeWarning(f('', '2026-12-01'), DATA), '');
});

test('amountEcho', () => {
  assert.equal(amountEcho('-3.2'), 'Paid 3.20 USDT');
  assert.equal(amountEcho('−3.2'), 'Paid 3.20 USDT');
  assert.equal(amountEcho('0.85'), 'Received 0.85 USDT');
  assert.equal(amountEcho('1,234.5'), 'Received 1,234.50 USDT');
  assert.equal(amountEcho('1.005'), 'Received 1.01 USDT');
  assert.equal(amountEcho('-1.005'), 'Paid 1.01 USDT');
  assert.equal(amountEcho('0.145'), 'Received 0.15 USDT');
  assert.equal(amountEcho('2.675'), 'Received 2.68 USDT');
  assert.equal(amountEcho(''), '');
  assert.equal(amountEcho('0'), '');
  assert.equal(amountEcho('0.004'), '');
  assert.equal(amountEcho('abc'), '');
});

test('toFeePayload', () => {
  const p = toFeePayload({ id: 'i', position: SHARED, date: TODAY, fee_type: 'both', amount: '−3.2', note: ' hi ', base_updated_at: 'U', isNew: true });
  assert.deepEqual(p, { id: 'i', date: TODAY, trade_id: '', fee_type: 'both', amount: -3.2, note: 'hi', base_updated_at: 'U' });
  assert.equal(toFeePayload({ id: 'i', position: 'o1', date: TODAY, fee_type: 'both', amount: '1', note: '', base_updated_at: '' }).trade_id, 'o1');
});

test('feeRows', () => {
  const data = {
    trades: DATA.trades,
    fees: [
      { id: 'a', date: '2026-12-09', trade_id: 'o1', fee_type: 'funding', amount: -3.2, note: 'x', created_at: '2026-12-09T01:00:00Z' },
      { id: 'b', date: '2026-12-09', trade_id: '', fee_type: 'both', amount: 0.85, note: '', created_at: '2026-12-09T02:00:00Z' },
      { id: 'q', date: '2026-12-09', trade_id: 'o2', fee_type: 'trading', amount: -1, note: '' },
      { id: 'n', date: '2026-12-10', trade_id: 'gone', fee_type: 'trading', amount: -2.8, note: '', created_at: '2026-12-10T00:00:00Z' }
    ]
  };
  const rows = feeRows(data, TODAY);
  assert.deepEqual(rows.map((r) => r.id), ['n', 'q', 'b', 'a']);
  assert.equal(rows[0].position, '(deleted position)');
  assert.equal(rows[0].amount, '−2.80');
  assert.equal(rows[2].position, 'All open positions');
  assert.equal(rows[2].type, 'Both / not sure');
  assert.deepEqual(rows.map((r) => r.feeType), ['trading', 'trading', 'both', 'funding']);
  assert.equal(rows[2].amount, '+0.85');
  assert.equal(rows[3].position, 'SOL Short · opened 1 Dec');
  assert.equal(rows[3].type, 'Funding');
  assert.equal(rows[3].date, '9 Dec 2026');
  assert.equal(rows[3].note, 'x');
  assert.deepEqual(rows.map((r) => r.amountSign), ['neg', 'neg', 'pos', 'neg']);
  assert.equal(feeRows({ trades: [], fees: [{ id: 'z', date: TODAY, trade_id: '', fee_type: 'both', amount: 0 }] }, TODAY)[0].amountSign, '');
});

test('feeTotals: the current month, by fee type', () => {
  const fees = [
    { date: '2026-12-01', fee_type: 'funding', amount: -10 },
    { date: '2026-12-09', fee_type: 'funding', amount: -5 },
    { date: '2026-12-10', fee_type: 'trading', amount: -3 },
    { date: '2026-11-30', fee_type: 'funding', amount: -100 },
    { date: '2025-12-05', fee_type: 'trading', amount: -100 }
  ];
  assert.deepEqual(feeTotals({ fees }, TODAY), {
    month: { cents: -1800, count: 3 }, funding: { cents: -1500, count: 2 },
    trading: { cents: -300, count: 1 }, notSure: { cents: 0, count: 0 }
  });
});

test('feeTotals: no fees is all zero', () => {
  const zero = { cents: 0, count: 0 };
  assert.deepEqual(feeTotals({ fees: [] }, TODAY), { month: zero, funding: zero, trading: zero, notSure: zero });
  assert.deepEqual(feeTotals(undefined, TODAY).month, zero);
});

test('feeTotals: adds in whole cents, "both" counts as not sure', () => {
  const t = (amounts) => feeTotals({ fees: amounts.map((amount) => ({ date: TODAY, fee_type: 'both', amount })) }, TODAY);
  assert.equal(t([1.005, 0.145]).month.cents, 116);
  assert.equal(t([0.1, 0.2, -0.3]).month.cents, 0);
  assert.deepEqual(t([-2]).notSure, { cents: -200, count: 1 });
});

test('validateFee: position must be shared or an existing trade when data is given', () => {
  const base = { date: TODAY, fee_type: 'both', amount: '-3.2', note: '' };
  assert.equal(validateFee({ ...base, position: 'gone' }, DATA).position, 'Pick a position');
  assert.equal(validateFee({ ...base, position: 'o2' }, DATA).position, undefined);
  assert.equal(validateFee({ ...base, position: SHARED }, DATA).position, undefined);
  assert.equal(validateFee({ ...base, position: 'gone' }).position, undefined);
});

test('rollFeeToToday moves a new fee\'s default date to the new trading day', () => {
  const f = emptyFee('2026-12-29');
  assert.equal(rollFeeToToday(f, '2026-12-30'), true);
  assert.equal(f.date, '2026-12-30');
  const picked = { ...emptyFee('2026-12-29'), datePicked: true };
  assert.equal(rollFeeToToday(picked, '2026-12-30'), false);
  assert.equal(picked.date, '2026-12-29');
  const edit = { ...emptyFee('2026-12-29'), isNew: false };
  assert.equal(rollFeeToToday(edit, '2026-12-30'), false);
});

test('emptyFee carries datePicked from the kept form, and toFeePayload never sends it', () => {
  assert.equal(emptyFee(TODAY).datePicked, false);
  const kept = emptyFee(TODAY, { date: '2026-12-01', datePicked: true });
  assert.equal(kept.datePicked, true);
  assert.equal('datePicked' in toFeePayload(kept), false);
});
