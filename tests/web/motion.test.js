import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visitKey, shouldAnimate, easeOutQuart, easeInOut, countValue, watchCards } from '../../web/js/ui/motion.js';

test('the dashboard period is part of the visit', () => {
  assert.notEqual(visitKey('#/dashboard', { period: 'month' }), visitKey('#/dashboard', { period: 'year' }));
});

test('custom dates count only while the custom period is shown', () => {
  const a = { from: '2026-01-01', to: '2026-01-31' };
  const b = { from: '2026-01-01', to: '2026-02-28' };
  assert.notEqual(visitKey('#/dashboard', { period: 'custom', custom: a }), visitKey('#/dashboard', { period: 'custom', custom: b }));
  assert.equal(visitKey('#/dashboard', { period: 'year', custom: a }), visitKey('#/dashboard', { period: 'year', custom: b }));
});

test('other pages are told apart by page and id only', () => {
  assert.equal(visitKey('#/trades/abc', {}), visitKey('#/trades/abc', { period: 'year' }));
  assert.notEqual(visitKey('#/trades/abc', {}), visitKey('#/trades', {}));
  assert.notEqual(visitKey('#/trades', {}), visitKey('#/fees', {}));
});

test('shouldAnimate only when the visit changed', () => {
  assert.equal(shouldAnimate(null, 'a'), true);
  assert.equal(shouldAnimate('a', 'a'), false);
  assert.equal(shouldAnimate('a', 'b'), true);
});

test('easing runs from 0 to 1', () => {
  for (const ease of [easeOutQuart, easeInOut]) {
    assert.equal(ease(0), 0);
    assert.equal(ease(1), 1);
  }
  assert.equal(easeInOut(0.5), 0.5);
});

test('countValue runs from 0 to exactly the target', () => {
  assert.equal(countValue(100, 0), 0);
  assert.equal(countValue(100, 1), 100);
  assert.equal(countValue(100, 2), 100);
  assert.equal(countValue(-50, 1), -50);
  const half = countValue(100, 0.5);
  assert.ok(half > 0 && half < 100);
});

test('cards a redraw threw away stop being observed', (t) => {
  const observed = new Set();
  const had = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    observe(node) { observed.add(node); }
    unobserve(node) { observed.delete(node); }
  };
  t.after(() => { globalThis.IntersectionObserver = had; });
  const root = (cards) => ({ querySelectorAll: () => cards });
  const old = { isConnected: true };
  const next = { isConnected: true };
  watchCards(root([old]), true);
  old.isConnected = false;
  watchCards(root([next]), true);
  assert.deepEqual([...observed], [next]);
});
