import test from 'node:test';
import assert from 'node:assert/strict';
import { freePages, isPaidStory, isPageLocked, readerSlots, clampReadable, paidPages } from '../js/core/paywall.js';

const story = (n, freeUntil, price = 30) => ({ slug: 's', price, freeUntil, pages: Array.from({ length: n }, (_, i) => ({ text: `p${i}` })) });

test('pages up to freeUntil are free, the rest locked until bought', () => {
  const s = story(10, 4);
  assert.equal(freePages(s), 4);
  assert.equal(paidPages(s), 6);
  for (let i = 0; i < 4; i++) assert.equal(isPageLocked(s, i, false), false, `page ${i + 1} free`);
  for (let i = 4; i < 10; i++) assert.equal(isPageLocked(s, i, false), true, `page ${i + 1} locked`);
  for (let i = 0; i < 10; i++) assert.equal(isPageLocked(s, i, true), false, 'owned unlocks all');
});

test('reader slots end in a paywall when locked and in the end card when owned', () => {
  const s = story(6, 2);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['page', 'page', 'paywall']);
  assert.equal(readerSlots(s, false)[2].index, 2);
  assert.deepEqual(readerSlots(s, true).map((x) => x.type), ['page', 'page', 'page', 'page', 'page', 'page', 'end']);
});

test('free stories have no paywall: price 0 or freeUntil >= pages', () => {
  assert.equal(isPaidStory(story(5, 2, 0)), false);
  assert.equal(isPaidStory(story(5, 5)), false);
  assert.equal(isPaidStory(story(5, 9)), false, 'freeUntil past the end is clamped');
  assert.equal(freePages(story(5, 9)), 5);
  assert.deepEqual(readerSlots(story(3, 1, 0), false).map((x) => x.type), ['page', 'page', 'page', 'end']);
});

test('freeUntil 0 puts the paywall first', () => {
  const s = story(3, 0);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['paywall']);
  assert.equal(isPageLocked(s, 0, false), true);
});

test('bad or missing freeUntil and negative values are handled', () => {
  assert.equal(freePages(story(4, -3)), 0);
  assert.equal(freePages(story(4, 2.7)), 2);
  assert.equal(freePages({ pages: [{}, {}] }), 2, 'missing freeUntil means all free');
});

test('clampReadable keeps a deep link from skipping the paywall', () => {
  const s = story(10, 3);
  assert.equal(clampReadable(s, 8, false), 3, 'lands on the paywall slot');
  assert.equal(clampReadable(s, 8, true), 8);
  assert.equal(clampReadable(s, -5, false), 0);
  assert.equal(clampReadable(s, 'x', false), 0);
  assert.equal(clampReadable(s, 99, true), 10, 'past the end shows the end card');
});
