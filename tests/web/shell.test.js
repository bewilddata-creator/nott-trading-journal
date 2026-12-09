import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText } from '../../web/js/ui/shell.js';

test('statusText covers saved, saving and pending', () => {
  assert.equal(statusText({ state: 'saved', pending: 0 }), 'Saved');
  assert.equal(statusText({ state: 'saving', pending: 1 }), 'Saving…');
  assert.equal(statusText({ state: 'pending', pending: 1 }), '1 change not sent — Retry');
  assert.equal(statusText({ state: 'pending', pending: 3 }), '3 changes not sent — Retry');
});
