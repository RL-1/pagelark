// Chapters, and above all the migration: a story written before chapters existed
// must read exactly as it did, and must keep reading that way after the owner
// splits it into chapters or buys it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { chaptersOf, hasChapters, isFlat, chapterUnlocked, chapterOfPage, splitFlatStory, readablePages } from '../js/core/chapters.js';
import { pageCount, freePages, isPaidStory, paidPages, isPageLocked, readerSlots, clampReadable, chapterCount, freeChapterCount, chapterPriceOf, slotForChapter } from '../js/core/paywall.js';
import { storyFile } from '../js/core/catalog.js';

/* The shape the live site and the owner's drafts are in today. */
const flat = (n = 5, freeUntil = 2, price = 29) => ({
  slug: 'old', title: 'Old', price, currency: 'star', freeUntil,
  pages: Array.from({ length: n }, (_, i) => ({ text: `page ${i + 1}` })),
});

const serial = () => ({
  slug: 'new', title: 'New', price: 40,
  chapters: [
    { id: 'c1', title: 'Первая', free: true, price: 0, pages: [{ text: 'a' }, { text: 'b' }] },
    { id: 'c2', title: 'Вторая', free: false, price: 15, pages: [{ text: 'c' }, { text: 'd' }] },
    { id: 'c3', title: '', free: false, price: 15, pages: [{ text: 'e' }] },
  ],
});

test('an old flat story reads as one unnamed chapter holding its pages', () => {
  const s = flat();
  assert.equal(hasChapters(s), false);
  assert.equal(isFlat(s), true);
  const chs = chaptersOf(s);
  assert.equal(chs.length, 1);
  assert.equal(chs[0].title, '');
  assert.equal(chs[0].implicit, true);
  assert.equal(chs[0].pageCount, 5);
  assert.equal(chs[0].freeUntil, 2, 'the paid boundary stays inside that chapter');
  assert.equal(chs[0].price, 29);
  assert.equal(chs[0].first, 0);
  // and every count the reader shows is unchanged
  assert.equal(pageCount(s), 5);
  assert.equal(freePages(s), 2);
  assert.equal(paidPages(s), 3);
  assert.equal(isPaidStory(s), true);
  assert.equal(chapterCount(s), 1);
});

test('an old flat story still paginates exactly as before: pages, then the paywall', () => {
  const s = flat(6, 2);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['page', 'page', 'paywall']);
  assert.deepEqual(readerSlots(s, true).map((x) => x.type), ['page', 'page', 'page', 'page', 'page', 'page', 'end']);
  assert.equal(readerSlots(s, false).some((x) => x.type === 'chapter'), false, 'no chapter card for one unnamed chapter');
  for (let i = 0; i < 2; i++) assert.equal(isPageLocked(s, i, false), false);
  for (let i = 2; i < 6; i++) assert.equal(isPageLocked(s, i, false), true);
});

test('a free old story has no paywall at all', () => {
  const s = flat(4, 1, 0);
  assert.equal(isPaidStory(s), false);
  assert.equal(freePages(s), 4, 'price 0 means the whole thing is free, whatever freeUntil says');
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['page', 'page', 'page', 'page', 'end']);
});

test('a story with no pages at all still yields one chapter and never throws', () => {
  const s = { slug: 'empty', price: 10 };
  assert.equal(chaptersOf(s).length, 1);
  assert.equal(pageCount(s), 0);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['end']);
  assert.equal(clampReadable(s, 4, false), 0);
});

test('chapters: a title card between them, pages, and a paywall for each locked one', () => {
  const s = serial();
  assert.equal(pageCount(s), 5);
  assert.equal(freePages(s), 2);
  assert.equal(chapterCount(s), 3);
  assert.equal(freeChapterCount(s), 1);
  assert.equal(chapterPriceOf(s), 15);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['page', 'page', 'chapter', 'paywall', 'chapter', 'paywall']);
  assert.deepEqual(readerSlots(s, true).map((x) => x.type), ['page', 'page', 'chapter', 'page', 'page', 'chapter', 'page', 'end']);
  const slots = readerSlots(s, false);
  assert.equal(slots[2].chapter, 'c2', 'the card names the chapter it opens');
  assert.equal(slots[3].index, 2, 'the paywall sits at the chapter\u2019s first locked page');
});

test('unlocking one chapter opens that chapter and nothing else', () => {
  const s = serial();
  const acc = { owned: false, unlocked: ['c2'] };
  const [c1, c2, c3] = chaptersOf(s);
  assert.equal(chapterUnlocked(c1, acc), true, 'free');
  assert.equal(chapterUnlocked(c2, acc), true, 'unlocked');
  assert.equal(chapterUnlocked(c3, acc), false);
  assert.equal(readablePages(c3, acc), 0);
  assert.deepEqual(readerSlots(s, acc).map((x) => x.type), ['page', 'page', 'chapter', 'page', 'page', 'chapter', 'paywall']);
  assert.equal(isPageLocked(s, 2, acc), false);
  assert.equal(isPageLocked(s, 4, acc), true);
  // buying the story opens everything, including chapters added later
  const bought = { owned: true, unlocked: [] };
  assert.deepEqual(chaptersOf(s).map((c) => chapterUnlocked(c, bought)), [true, true, true]);
  const grown = serial();
  grown.chapters.push({ id: 'c4', title: 'Позже', free: false, price: 15, pages: [{ text: 'f' }] });
  assert.equal(chapterUnlocked(chaptersOf(grown)[3], bought), true);
});

test('a deep link cannot step over a chapter paywall', () => {
  const s = serial();
  // A link into a locked chapter lands on that chapter's own paywall, not on an earlier one.
  const stopped = readerSlots(s, false)[clampReadable(s, 4, false)];
  assert.equal(stopped.type, 'paywall');
  assert.equal(stopped.chapter, 'c3');
  assert.equal(readerSlots(s, false)[clampReadable(s, 2, false)].chapter, 'c2');
  assert.equal(readerSlots(s, false)[clampReadable(s, 3, false)].type, 'paywall');
  assert.equal(clampReadable(s, 4, true), 6, 'bought: the fifth page itself');
  assert.equal(readerSlots(s, true)[6].index, 4);
  assert.equal(clampReadable(s, 0, false), 0);
  assert.equal(clampReadable(s, 99, true), 7, 'past the end shows the end card');
  assert.equal(slotForChapter(s, 'c2', false), 2);
  assert.equal(slotForChapter(s, 'nope', false), 0);
});

test('chapterOfPage finds the chapter a page belongs to', () => {
  const s = serial();
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => chapterOfPage(s, i).chapter.id), ['c1', 'c1', 'c2', 'c2', 'c3']);
  assert.equal(chapterOfPage(s, 3).page, 1);
  assert.equal(chapterOfPage(s, 99).chapter.id, 'c3', 'past the end clamps to the last chapter');
  assert.equal(chapterOfPage(flat(), 3).chapter.implicit, true);
});

test('splitting a flat story keeps exactly the same pages locked', () => {
  const s = flat(5, 2, 29);
  const chs = splitFlatStory(s, { id: (n) => `c${n}` });
  assert.deepEqual(chs.map((c) => [c.id, c.free, c.price, c.pages.length]), [['c1', true, 0, 2], ['c2', false, 29, 3]]);
  const after = { ...s, chapters: chs, pages: undefined };
  assert.equal(pageCount(after), pageCount(s));
  assert.equal(freePages(after), freePages(s), 'the same pages stay free');
  for (let i = 0; i < 5; i++) {
    assert.equal(isPageLocked(after, i, false), isPageLocked(s, i, false), `page ${i + 1} keeps its lock`);
    assert.equal(isPageLocked(after, i, true), false, 'a reader who bought it keeps everything');
  }
  // a wholly free story splits into one free chapter, not two
  assert.deepEqual(splitFlatStory(flat(3, 3, 0)).map((c) => [c.free, c.pages.length]), [[true, 3]]);
  // a story that is paid from its first page splits into one locked chapter
  assert.deepEqual(splitFlatStory(flat(3, 0, 10)).map((c) => [c.free, c.pages.length]), [[false, 3]]);
});

test('a flat story publishes the file it always had; splitting is what changes it', () => {
  const f = storyFile({ ...flat(), slug: 'old', lang: 'ru', genre: 'drama', status: 'published', updatedAt: 1 });
  assert.deepEqual(Object.keys(f).filter((k) => k === 'pages' || k === 'chapters'), ['pages']);
  assert.equal(f.freeUntil, 2);
  const split = storyFile({ ...flat(), chapters: splitFlatStory(flat()), pages: undefined, lang: 'ru', genre: 'drama', updatedAt: 1 });
  assert.equal(split.chapters.length, 2);
  assert.equal('pages' in split, false);
});

test('a chapter marked free never costs anything, and a zero price means free', () => {
  const s = { slug: 'x', price: 10, chapters: [
    { id: 'a', free: true, price: 99, pages: [{ text: '1' }] },
    { id: 'b', free: false, price: 0, pages: [{ text: '2' }] },
  ] };
  const [a, b] = chaptersOf(s);
  assert.equal(a.price, 0, 'a free chapter has no price to pay');
  assert.equal(b.free, true, 'a chapter nobody can be charged for is free');
  assert.equal(isPaidStory(s), false);
  assert.deepEqual(readerSlots(s, false).map((x) => x.type), ['page', 'chapter', 'page', 'end']);
});

test('chapter ids are filled in when a hand-written file leaves them out', () => {
  const chs = chaptersOf({ price: 5, chapters: [{ pages: [{ text: 'a' }] }, { pages: [{ text: 'b' }], price: 3 }] });
  assert.deepEqual(chs.map((c) => c.id), ['c1', 'c2']);
  assert.deepEqual(chs.map((c) => c.free), [true, false]);
});
