import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoBoundaries, sizeGroups, groupIndex, groupLabels, parseManual, validateBoundaries,
} from '../../web/js/analytics/size-groups.js';

const TODAY = '2026-12-10';
const closed = (size, date = '2026-11-01') => ({ status: 'closed', date_sold: date, total_size: size });
const dataOf = (sizes, date) => ({ trades: sizes.map(s => closed(s, date)) });

test('auto with 20 trades: quartiles rounded to 500', () => {
  const sizes = Array.from({ length: 20 }, (_, i) => (i + 1) * 1100);
  assert.deepEqual(autoBoundaries(dataOf(sizes), TODAY), { status: 'ok', boundaries: [6500, 12000, 17500] });
});

test('a half rounds up to the next 500', () => {
  const sizes = Array.from({ length: 4 }, () => 750);
  assert.deepEqual(autoBoundaries(dataOf(sizes), TODAY).boundaries, [1000]);
});

test('duplicate boundaries are dropped', () => {
  const r = autoBoundaries(dataOf(Array(20).fill(5000)), TODAY);
  assert.deepEqual(r, { status: 'ok', boundaries: [5000] });
});

test('boundaries of zero or less are dropped', () => {
  const r = autoBoundaries(dataOf(Array(10).fill(100)), TODAY);
  assert.deepEqual(r, { status: 'ok', boundaries: [] });
});

test('4 to 19 trades give one median boundary', () => {
  const r = autoBoundaries(dataOf([1000, 2000, 3000, 4000, 5000]), TODAY);
  assert.deepEqual(r, { status: 'ok', boundaries: [3000] });
  assert.equal(groupLabels(r.boundaries).length, 2);
});

test('3 trades need more', () => {
  assert.deepEqual(autoBoundaries(dataOf([1000, 2000, 3000]), TODAY), { status: 'needs_more' });
});

test('only closed trades in the last 12 months count', () => {
  const data = { trades: [
    closed(1000), closed(2000), closed(3000),
    closed(4000, '2025-12-09'),
    { status: 'open', date_sold: '', total_size: 5000 },
    closed(6000, '2027-01-01'),
    closed(NaN),
  ] };
  assert.deepEqual(autoBoundaries(data, TODAY), { status: 'needs_more' });
  data.trades.push(closed(4000, '2025-12-10'));
  assert.equal(autoBoundaries(data, TODAY).status, 'ok');
});

test('groupIndex: a size on a boundary goes to the upper group', () => {
  const b = [4000, 8000];
  assert.equal(groupIndex(3999, b), 0);
  assert.equal(groupIndex(4000, b), 1);
  assert.equal(groupIndex(8000, b), 2);
  assert.equal(groupIndex(99999, b), 2);
});

test('labels', () => {
  assert.deepEqual(groupLabels([4000, 8000, 14000]),
    ['Up to 4,000', '4,000 to 8,000', '8,000 to 14,000', 'Over 14,000']);
});

test('parseManual', () => {
  assert.deepEqual(parseManual('4000,8000,14000'), [4000, 8000, 14000]);
  assert.equal(parseManual('8000,4000'), null);
  assert.equal(parseManual('4000, 8000'), null);
  assert.equal(parseManual('abc'), null);
  assert.equal(parseManual(''), null);
  assert.equal(parseManual(undefined), null);
  assert.equal(parseManual('1,2,3,4,5,6'), null);
  assert.equal(parseManual('0,5'), null);
});

test('sizeGroups: manual is used exactly', () => {
  const r = sizeGroups(dataOf([]), { size_groups_mode: 'manual', size_groups_manual: '4000,8000,14000' }, TODAY);
  assert.deepEqual(r, {
    mode: 'manual', status: 'ok', boundaries: [4000, 8000, 14000],
    labels: ['Up to 4,000', '4,000 to 8,000', '8,000 to 14,000', 'Over 14,000'],
  });
});

test('sizeGroups: bad manual falls back to auto', () => {
  const data = dataOf([1000, 2000, 3000, 4000, 5000]);
  const r = sizeGroups(data, { size_groups_mode: 'manual', size_groups_manual: 'x' }, TODAY);
  assert.equal(r.mode, 'auto');
  assert.deepEqual(r.boundaries, [3000]);
  assert.equal(sizeGroups(data, undefined, TODAY).mode, 'auto');
});

test('sizeGroups: auto needs_more', () => {
  const r = sizeGroups(dataOf([1000]), {}, TODAY);
  assert.deepEqual(r, { mode: 'auto', status: 'needs_more', boundaries: [], labels: [] });
});

test('validateBoundaries', () => {
  const msg = 'Each boundary must be above the one before';
  assert.equal(validateBoundaries([4000, 8000]), '');
  assert.equal(validateBoundaries([4000]), '');
  assert.equal(validateBoundaries([8000, 4000]), msg);
  assert.equal(validateBoundaries([4000, 4000]), msg);
  assert.equal(validateBoundaries([0, 5]), msg);
  assert.equal(validateBoundaries([-1]), msg);
  assert.equal(validateBoundaries([NaN]), msg);
  assert.equal(validateBoundaries([]), msg);
});

test('no boundaries: one All sizes group', () => {
  assert.deepEqual(groupLabels([]), ['All sizes']);
  const g = sizeGroups(dataOf(Array(10).fill(100)), {}, TODAY);
  assert.deepEqual(g, { mode: 'auto', status: 'ok', boundaries: [], labels: ['All sizes'] });
});

test('auto boundaries read numeric-string sizes the way the size card does', () => {
  const r = autoBoundaries(dataOf(['750', '750', 750, '750']), TODAY);
  assert.deepEqual(r, { status: 'ok', boundaries: [1000] });
  const blanks = autoBoundaries(dataOf(['', null, 'abc', 750]), TODAY);
  assert.deepEqual(blanks, { status: 'needs_more' });
});
