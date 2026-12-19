// Paywall rules. Pure functions, no DOM, so they run in the browser and in node --test.
//
// Every story is read as a list of chapters (see chapters.js): a story written
// before chapters existed is one unnamed chapter holding its pages, with its
// `freeUntil` as the free page count inside that chapter. So these rules hold for
// both shapes:
//   - a chapter is open when the reader bought the story, when the chapter is free,
//     or when the reader unlocked that chapter;
//   - inside a closed chapter only its first `freeUntil` pages can be read, which
//     for an old flat story is exactly the paywall it has today.
//
// `access` is either the old boolean (bought the whole story) or
// { owned: boolean, unlocked: string[] | Set<string> }.

import { chaptersOf, chapterUnlocked, readablePages, chapterOfPage, normalizeAccess, isFlat } from './chapters.js';

export function pageCount(story) {
  if (Array.isArray(story?.chapters)) {
    return story.chapters.reduce((n, c) => n + (Array.isArray(c?.pages) ? c.pages.length : Math.max(0, Number(c?.pageCount) || 0)), 0);
  }
  if (Array.isArray(story?.pages)) return story.pages.length;
  return Math.max(0, Number(story?.pageCount) || 0);
}

/** How many pages of the whole story can be read without paying anything. */
export function freePages(story) {
  if (Array.isArray(story?.chapters) || Array.isArray(story?.pages)) {
    return chaptersOf(story).reduce((n, c) => n + Math.min(c.freeUntil, c.pageCount), 0);
  }
  // A catalog entry has no pages: it carries the counts the publish step wrote.
  const total = pageCount(story);
  const raw = Number(story?.freeUntil);
  if (!Number.isFinite(raw)) return total;
  return Math.min(total, Math.max(0, Math.floor(raw)));
}

/** A story is paid when something in it is behind a lock. */
export function isPaidStory(story) {
  return freePages(story) < pageCount(story);
}

export function paidPages(story) {
  return Math.max(0, pageCount(story) - freePages(story));
}

/** How many chapters there are. One, for a story written before chapters existed. */
export function chapterCount(story) {
  if (Array.isArray(story?.chapters)) return story.chapters.length;
  if (Number.isFinite(Number(story?.chapterCount))) return Math.max(1, Number(story.chapterCount));
  return 1;
}

export function freeChapterCount(story) {
  if (Array.isArray(story?.chapters) || Array.isArray(story?.pages)) return chaptersOf(story).filter((c) => c.free).length;
  return Math.max(0, Number(story?.freeChapters) || 0);
}

/** What one locked chapter costs, as the workshop set it. */
export function chapterPriceOf(story) {
  if (Array.isArray(story?.chapters) || Array.isArray(story?.pages)) {
    const locked = chaptersOf(story).find((c) => !c.free);
    return locked ? locked.price : 0;
  }
  return Math.max(0, Number(story?.chapterPrice) || 0);
}

/** index is 0-based over the whole story. */
export function isPageLocked(story, index, access) {
  const a = normalizeAccess(access);
  if (a.owned) return false;
  const { chapter, page } = chapterOfPage(story, index);
  if (chapterUnlocked(chapter, a)) return false;
  return page >= chapter.freeUntil;
}

/**
 * The slots the reader pages through, in order: for every chapter a title card
 * (except the first, whose title rides on the story's opening page), then every
 * page the reader may turn to, then a chapter paywall when the rest of that
 * chapter is locked. The end card comes only when the last chapter can be read
 * to its end — a reader stopped by a paywall has not finished the story.
 */
export function readerSlots(story, access) {
  const a = normalizeAccess(access);
  const chs = chaptersOf(story);
  const flat = chs.length === 1 && chs[0].implicit;
  const slots = [];
  for (const ch of chs) {
    if (!flat && ch.number > 1) slots.push({ type: 'chapter', index: ch.first, chapter: ch.id, ci: ch.number - 1 });
    const readable = readablePages(ch, a);
    for (let i = 0; i < readable; i++) slots.push({ type: 'page', index: ch.first + i, pi: i, chapter: ch.id, ci: ch.number - 1 });
    if (readable < ch.pageCount) slots.push({ type: 'paywall', index: ch.first + readable, chapter: ch.id, ci: ch.number - 1 });
  }
  const last = chs[chs.length - 1];
  if (readablePages(last, a) >= last.pageCount) slots.push({ type: 'end', index: pageCount(story) });
  return slots;
}

/**
 * Where a reader may land: a requested 0-based page becomes a slot index, clamped
 * so a deep link can never step over a paywall.
 */
export function clampReadable(story, index, access) {
  const slots = readerSlots(story, access);
  const want = Math.floor(Number(index) || 0);
  if (want <= 0) return 0;
  let best = 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.type === 'page' && s.index === want) return i;
    if (s.index <= want) best = i;
  }
  return best;
}

/** The slot that opens a chapter: its title card, its first page, or its paywall. */
export function slotForChapter(story, chapterId, access) {
  const slots = readerSlots(story, access);
  const i = slots.findIndex((s) => s.chapter === chapterId);
  return i < 0 ? 0 : i;
}

export { chaptersOf, chapterUnlocked, chapterOfPage, isFlat, normalizeAccess };
