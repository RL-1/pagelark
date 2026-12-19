import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressStore, createPrefs } from '../js/core/progress.js';
import { createPurchaseStore, TestPaymentProvider, buyCoins, buyStory } from '../js/core/payments.js';
import { createWallet } from '../js/core/wallet.js';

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
  assert.deepEqual(p.get('a'), { page: 3, total: 12, updatedAt: 1000, chapter: null, chapters: null });
  assert.deepEqual(p.all().map((e) => e.slug), ['b', 'a']);
  now = 3000;
  p.set('a', 4);
  assert.equal(p.get('a').total, 12, 'total is kept when not passed');
  assert.deepEqual(p.all().map((e) => e.slug), ['a', 'b']);
});

test('the chapter a page was in is remembered with it', () => {
  const p = createProgressStore(fakeStorage());
  p.set('a', 5, 12, { chapter: 2, chapters: 4 });
  assert.deepEqual(p.get('a').chapter, 2);
  assert.deepEqual(p.get('a').chapters, 4);
  assert.equal(p.all()[0].chapter, 2);
  p.set('a', 6, 12);
  assert.equal(p.get('a').chapter, null, 'a page with no chapter said clears it');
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

test('a whole-story purchase spends coins and is remembered', () => {
  const st = fakeStorage();
  const store = createPurchaseStore(st);
  const wallet = createWallet(st, { now: () => 42 });
  const story = { slug: 'tale', title: 'Tale', price: 49 };
  assert.deepEqual(buyStory({ wallet, store, story }), { status: 'short', need: 49, price: 49, balance: 0 });
  assert.equal(store.has('tale'), false, 'nothing is given away on credit');
  wallet.topUp(50);
  const r = buyStory({ wallet, store, story });
  assert.equal(r.status, 'paid');
  assert.equal(r.receipt.test, true);
  assert.match(r.receipt.id, /^story_/);
  assert.equal(wallet.balance(), 1);
  assert.equal(store.has('tale'), true);
  assert.equal(createPurchaseStore(st).get('tale').price, 49, 'persisted');
  assert.equal(buyStory({ wallet, store, story }).status, 'already', 'no double purchase');
  assert.equal(wallet.balance(), 1, 'and no second charge');
  store.clear();
  assert.equal(store.has('tale'), false);
});

test('buying a pack of coins goes through the payment provider; a cancel adds nothing', async () => {
  const st = fakeStorage();
  const wallet = createWallet(st);
  const no = new TestPaymentProvider({ confirm: async () => false });
  assert.equal((await buyCoins({ provider: no, wallet, coins: 150 })).status, 'cancelled');
  assert.equal(wallet.balance(), 0);
  const yes = new TestPaymentProvider({ confirm: async () => true, now: () => 7 });
  const r = await buyCoins({ provider: yes, wallet, coins: 150 });
  assert.equal(r.status, 'paid');
  assert.equal(r.receipt.coins, 150);
  assert.equal(r.receipt.sku, 'coins-150');
  assert.equal(r.receipt.test, true);
  assert.equal(wallet.balance(), 150);
  assert.equal(wallet.history()[0].kind, 'topup');
  assert.equal(wallet.history()[0].delta, 150);
  assert.equal((await buyCoins({ provider: yes, wallet, coins: 0 })).status, 'failed');
});

test('a provider error is reported as failed, and no coins appear', async () => {
  const wallet = createWallet(fakeStorage());
  const bad = new TestPaymentProvider({ confirm: async () => { throw new Error('boom'); } });
  const r = await buyCoins({ provider: bad, wallet, coins: 50 });
  assert.equal(r.status, 'failed');
  assert.equal(wallet.balance(), 0);
});
