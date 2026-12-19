// The coin wallet, the chapters it unlocks, and the records it must not break.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createWallet, createUnlockStore, COIN_PACKS } from '../js/core/wallet.js';
import { createPurchaseStore, unlockChapter, buyStory } from '../js/core/payments.js';
import { chaptersOf } from '../js/core/chapters.js';
import { readerSlots } from '../js/core/paywall.js';

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

const story = () => ({
  slug: 'serial', title: 'Serial', price: 30,
  chapters: [
    { id: 'c1', title: 'Одна', free: true, price: 0, pages: [{ text: 'a' }] },
    { id: 'c2', title: 'Две', free: false, price: 12, pages: [{ text: 'b' }] },
    { id: 'c3', title: 'Три', free: false, price: 12, pages: [{ text: 'c' }] },
  ],
});

test('the wallet counts coins, keeps a history and refuses to go below zero', () => {
  let now = 10;
  const w = createWallet(fakeStorage(), { now: () => now });
  assert.equal(w.balance(), 0);
  assert.equal(w.spend(1), false, 'nothing to spend');
  w.topUp(150);
  now = 20;
  assert.equal(w.balance(), 150);
  assert.equal(w.spend(40, { slug: 'x', kindOf: 'chapter' }), true);
  assert.equal(w.balance(), 110);
  assert.equal(w.spend(1000), false, 'a short spend changes nothing');
  assert.equal(w.balance(), 110);
  const log = w.history();
  assert.deepEqual(log.map((e) => e.delta), [-40, 150], 'most recent first');
  assert.equal(log[0].at, 20);
  assert.equal(log[1].kind, 'topup');
  w.reset();
  assert.equal(w.balance(), 0);
  assert.deepEqual(w.history(), []);
});

test('the wallet survives corrupt storage and keeps working without it', () => {
  const s = fakeStorage();
  s.setItem('pagelark:wallet', 'not json');
  const w = createWallet(s);
  assert.equal(w.balance(), 0);
  w.topUp(10);
  assert.equal(createWallet(s).balance(), 10, 'persisted');
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const mem = createWallet(broken);
  mem.topUp(5);
  assert.equal(mem.balance(), 5, 'falls back to memory');
});

test('unlocking a chapter spends its price and nothing more', () => {
  const st = fakeStorage();
  const wallet = createWallet(st);
  const unlocks = createUnlockStore(st);
  const s = story();
  const [, c2, c3] = chaptersOf(s);
  const short = unlockChapter({ wallet, unlocks, story: s, chapter: c2 });
  assert.equal(short.status, 'short');
  assert.equal(short.need, 12);
  assert.equal(unlocks.has('serial', 'c2'), false);
  wallet.topUp(20);
  const paid = unlockChapter({ wallet, unlocks, story: s, chapter: c2 });
  assert.equal(paid.status, 'paid');
  assert.equal(wallet.balance(), 8);
  assert.deepEqual(unlocks.list('serial'), ['c2']);
  assert.equal(unlocks.has('serial', 'c3'), false, 'one chapter at a time');
  assert.equal(unlockChapter({ wallet, unlocks, story: s, chapter: c2 }).status, 'already');
  assert.equal(wallet.balance(), 8, 'no second charge');
  assert.equal(unlockChapter({ wallet, unlocks, story: s, chapter: c3 }).status, 'short');
  assert.equal(wallet.history()[0].kindOf, 'chapter');
  assert.equal(wallet.history()[0].chapter, 'c2');
  // the reader can now turn the pages of that chapter and no others
  const acc = { owned: false, unlocked: unlocks.list('serial') };
  assert.deepEqual(readerSlots(s, acc).map((x) => x.type), ['page', 'chapter', 'page', 'chapter', 'paywall']);
});

test('unlocks persist, count and clear', () => {
  const st = fakeStorage();
  const u = createUnlockStore(st);
  u.add('a', 'c1', { id: 'x' });
  u.add('a', 'c2', { id: 'y' });
  u.add('b', 'c1', { id: 'z' });
  assert.equal(createUnlockStore(st).has('a', 'c2'), true);
  assert.deepEqual(u.slugs(), [{ slug: 'a', count: 2 }, { slug: 'b', count: 1 }]);
  assert.equal(u.count(), 3);
  u.clear();
  assert.equal(u.count(), 0);
  assert.deepEqual(u.list('a'), []);
});

test('a reader who bought a story before chapters existed keeps all of it', () => {
  const st = fakeStorage();
  // the record the old test purchase wrote
  st.setItem('pagelark:purchases', JSON.stringify({ serial: { id: 'test_old', provider: 'test', test: true, slug: 'serial', price: 29, currency: 'star', at: 1 } }));
  const store = createPurchaseStore(st);
  assert.equal(store.has('serial'), true);
  const acc = { owned: store.has('serial'), unlocked: createUnlockStore(st).list('serial') };
  assert.deepEqual(chaptersOf(story()).map((c) => readerSlots(story(), acc).filter((x) => x.chapter === c.id && x.type === 'paywall').length), [0, 0, 0]);
  assert.equal(buyStory({ wallet: createWallet(st), store, story: story() }).status, 'already');
});

test('the packs are coin amounts; no money price is invented', () => {
  assert.ok(COIN_PACKS.length >= 3);
  for (const p of COIN_PACKS) assert.equal(typeof p, 'number');
  assert.deepEqual([...COIN_PACKS].sort((a, b) => a - b), COIN_PACKS, 'cheapest first');
});
