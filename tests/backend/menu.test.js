import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const PROPS = { SESSION_SECRET: 's1', ALLOWED_EMAILS: 'a@x.com' };

function setup() {
  const sheets = {
    Trades: [['id', 'status', 'date_opened', 'date_sold', 'market', 'instrument', 'type', 'total_size', 'size_count', 'total_vol', 'strategy', 'rule_break', 'entry_price', 'exit_price', 'profit_loss', 'feeling_before', 'feeling_during', 'feeling_after', 'grade', 'grade_note', 'source', 'created_at', 'updated_at']],
    Sizes: [['trade_id', 'seq', 'date', 'size']],
    Fees: [['id', 'date', 'trade_id', 'fee_type', 'amount', 'note', 'created_at', 'updated_at']],
    Lists: [['list', 'value', 'parent', 'active', 'sort']],
    Config: [['key', 'value']]
  };
  return loadBackend({ sheets, props: PROPS, now: T });
}

test('onOpen adds the Trading Journal menu', () => {
  const b = setup();
  b.ctx.onOpen();
  assert.deepEqual(b.menus, [{ title: 'Trading Journal', items: [
    ['Refresh app data', 'refreshAppData'],
    ['Import old tracker: dry run', 'importDryRun'],
    ['Import old tracker: import', 'importRun'],
    ['Import old tracker: replace imported rows', 'importReplace'],
    ['Turn on nightly backup', 'installBackupTrigger']
  ] }]);
});

test('refreshAppData bumps the version once, under the lock, and toasts', () => {
  const b = setup();
  const v = b.ctx.getVersion_();
  b.ctx.refreshAppData();
  assert.equal(b.ctx.getVersion_(), v + 1);
  assert.equal(b.lock.waitCalls.length, 1);
  assert.equal(b.lock.releaseCount, 1);
  assert.deepEqual(b.toasts, [['Done. Reload the app to see your changes.', 'Trading Journal']]);
});

test('after refreshAppData a bootstrap with the old version returns fresh data, not unchanged', () => {
  const b = setup();
  const token = b.ctx.createSessionToken_('a@x.com', T);
  const v = b.ctx.getVersion_();
  assert.equal(b.call({ token, action: 'bootstrap', payload: { since: v } }).data.unchanged, true);
  b.ctx.refreshAppData();
  const r = b.call({ token, action: 'bootstrap', payload: { since: v } });
  assert.equal(r.ok, true);
  assert.notEqual(r.data.unchanged, true);
});
