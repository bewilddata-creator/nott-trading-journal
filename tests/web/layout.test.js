import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHONE_MAX, isPhoneWidth, crossedLayout } from '../../web/js/ui/layout.js';
import { gradePillTone, sideTone } from '../../web/js/ui/kit.js';

test('phone layout is used under 700px', () => {
  assert.equal(PHONE_MAX, 699);
  assert.equal(isPhoneWidth(390), true);
  assert.equal(isPhoneWidth(699), true);
  assert.equal(isPhoneWidth(700), false);
  assert.equal(isPhoneWidth(1280), false);
});

test('crossedLayout is true only when the layout changes', () => {
  assert.equal(crossedLayout(390, 800), true);
  assert.equal(crossedLayout(800, 1280), false);
  assert.equal(crossedLayout(699, 700), true);
});

test('grade and side tones', () => {
  assert.equal(gradePillTone('green'), 'g');
  assert.equal(gradePillTone('yellow'), 'o');
  assert.equal(gradePillTone('red'), 'r');
  assert.equal(gradePillTone(''), 'n');
  assert.equal(gradePillTone(undefined), 'n');
  assert.equal(sideTone('LONG'), 'lg');
  assert.equal(sideTone('SHORT'), 'sh');
  assert.equal(sideTone('x'), '');
});
