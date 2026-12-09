import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../web/js/session.js';

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    has: (k) => m.has(k),
  };
}

test('set then a new instance reads it back', () => {
  const storage = memoryStorage();
  createSession(storage).set({ token: 't', email: 'a@b.c', exp: 5000 });
  const s = createSession(storage);
  assert.equal(s.getToken(), 't');
  assert.equal(s.getEmail(), 'a@b.c');
});

test('isValid is false once exp has passed, and when absent', () => {
  const s = createSession(memoryStorage());
  assert.equal(s.isValid(0), false);
  s.set({ token: 't', email: 'a@b.c', exp: 5000 });
  assert.equal(s.isValid(4999), true);
  assert.equal(s.isValid(5000), false);
});

test('clear removes tj.session only', () => {
  const storage = memoryStorage({ 'tj.queue': '[]', 'tj.cache': '{}' });
  const s = createSession(storage);
  s.set({ token: 't', email: 'a@b.c', exp: 1 });
  s.clear();
  assert.equal(storage.has('tj.session'), false);
  assert.equal(storage.has('tj.queue'), true);
  assert.equal(storage.has('tj.cache'), true);
  assert.equal(s.getToken(), null);
});

test('corrupt JSON is treated as absent', () => {
  const s = createSession(memoryStorage({ 'tj.session': '{nope' }));
  assert.equal(s.getToken(), null);
  assert.equal(s.getEmail(), null);
  assert.equal(s.isValid(0), false);
});
