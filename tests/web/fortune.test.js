import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTrailPref, writeTrailPref, rubStep, FORTUNES, CHARMS } from '../../web/js/fortune/model.js';

const storage = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
};

test('the cursor trail is off until it is switched on, and the choice is kept', () => {
  const s = storage();
  assert.equal(readTrailPref(s), false);
  writeTrailPref(s, true);
  assert.equal(s.getItem('tj.coins'), '1');
  assert.equal(readTrailPref(s), true);
  writeTrailPref(s, false);
  assert.equal(readTrailPref(s), false);
});

test('a browser that refuses storage leaves the trail off', () => {
  const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(readTrailPref(blocked), false);
  writeTrailPref(blocked, true);
});

test('rubbing fills the luck bar and drops a coin every 16px', () => {
  const s = rubStep({ luck: 0, carry: 0 }, 40, 2600);
  assert.equal(s.coins, 2);
  assert.equal(s.carry, 8);
  assert.ok(Math.abs(s.luck - 40 / 2600) < 1e-12);
  assert.equal(s.jackpot, false);
  assert.equal(rubStep(s, 9, 2600).coins, 1); // the 8px carried over count
});

test('a full luck bar is a jackpot and starts again from empty', () => {
  const s = rubStep({ luck: 0.99, carry: 0 }, 100, 2400);
  assert.equal(s.jackpot, true);
  assert.equal(s.luck, 0);
});

test('nine fortunes and three charms', () => {
  assert.equal(FORTUNES.length, 9);
  assert.deepEqual(Object.entries(CHARMS), [['cat', 'Lucky cat'], ['ingot', 'Gold ingot'], ['bag', 'Money bag']]);
});
