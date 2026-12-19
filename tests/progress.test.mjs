import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressStore, createPrefs } from '../js/core/progress.js';
import { createPurchaseStore, TestPaymentProvider, buyStory } from '../js/core/payments.js';

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

test('remembers the page per story and lists most recent first', () => {
  let now = 1000;
  const p = createProgressStore(fakeStorage(), { now: () => now });
  assert.equal(p.get('a'), null);
  p.set('a', 3, 12);
  now = 2000;
  p.set('b', 1, 5);
  assert.deepEqual(p.get('a'), { page: 3, total: 12, updatedAt: 1000 });
  assert.deepEqual(p.all().map((e) => e.slug), ['b', 'a']);
  now = 3000;
  p.set('a', 4);
  assert.equal(p.get('a').total, 12, 'total is kept when not passed');
  assert.deepEqual(p.all().map((e) => e.slug), ['a', 'b']);
});

test('clamps to the story length and to zero', () => {
  const p = createProgressStore(fakeStorage());
  p.set('a', 40, 12);
  assert.equal(p.get('a').page, 11);
  p.set('a', -2, 12);
  assert.equal(p.get('a').page, 0);
});

test('survives corrupt storage and missing storage', () => {
  const s = fakeStorage();
  s.setItem('pagelark:progress', '{not json');
  const p = createProgressStore(s);
  assert.equal(p.get('a'), null);
  p.set('a', 2, 3);
  assert.equal(p.get('a').page, 2);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const mem = createProgressStore(broken);
  mem.set('x', 1, 4);
  assert.equal(mem.get('x').page, 1, 'falls back to memory');
});

test('clear removes one story', () => {
  const p = createProgressStore(fakeStorage());
  p.set('a', 1, 3); p.set('b', 2, 3);
  p.clear('a');
  assert.equal(p.get('a'), null);
  assert.equal(p.get('b').page, 2);
});

test('prefs merge', () => {
  const s = fakeStorage();
  const pr = createPrefs(s);
  pr.set({ theme: 'dark' });
  pr.set({ font: 20 });
  assert.deepEqual(pr.get(), { theme: 'dark', font: 20 });
});

test('test purchase: confirm unlocks and is stored; cancel stores nothing', async () => {
  const s = fakeStorage();
  const store = createPurchaseStore(s);
  const story = { slug: 'tale', title: 'Tale', price: 49, currency: 'star' };
  const no = new TestPaymentProvider({ confirm: async () => false });
  assert.equal((await buyStory({ provider: no, store, story })).status, 'cancelled');
  assert.equal(store.has('tale'), false);
  const yes = new TestPaymentProvider({ confirm: async () => true, now: () => 42 });
  const r = await buyStory({ provider: yes, store, story });
  assert.equal(r.status, 'paid');
  assert.equal(r.receipt.test, true);
  assert.equal(r.receipt.provider, 'test');
  assert.match(r.receipt.id, /^test_/);
  assert.equal(store.has('tale'), true);
  assert.equal(createPurchaseStore(s).get('tale').at, 42, 'persisted');
  const again = await buyStory({ provider: yes, store, story });
  assert.equal(again.already, true, 'no double purchase');
  store.clear();
  assert.equal(store.has('tale'), false);
});

test('a provider error is reported as failed, not paid', async () => {
  const store = createPurchaseStore(fakeStorage());
  const bad = new TestPaymentProvider({ confirm: async () => { throw new Error('boom'); } });
  const r = await buyStory({ provider: bad, store, story: { slug: 'x', price: 1 } });
  assert.equal(r.status, 'failed');
  assert.equal(store.has('x'), false);
});
