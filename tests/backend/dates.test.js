import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const TABLE = [
  ['2026-12-09T06:30:00+07:00', '2026-12-08'],
  ['2026-12-09T06:59:59+07:00', '2026-12-08'],
  ['2026-12-09T07:00:00+07:00', '2026-12-09'],
  ['2026-12-09T23:59:00+07:00', '2026-12-09'],
  ['2027-01-01T06:59:00+07:00', '2026-12-31'],
  ['2027-03-01T06:00:00+07:00', '2027-02-28']
];

test('tradingDate_ applies the 07:00 Bangkok day start', () => {
  const { ctx } = loadBackend();
  for (const [iso, expected] of TABLE) {
    assert.equal(ctx.tradingDate_(new ctx.Date(iso)), expected, iso);
  }
});
