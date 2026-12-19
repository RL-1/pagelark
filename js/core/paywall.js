// Paywall rules. Pure functions, no DOM, so they run in the browser and in node --test.
//
// A story has `pages` (array) and `freeUntil`: the number of pages that are free.
// freeUntil = 4 means pages 1-4 are free and page 5 is the first paid one.
// A story is paid only when it has a positive price and at least one page past freeUntil.

export function pageCount(story) {
  if (Array.isArray(story?.pages)) return story.pages.length;
  return Math.max(0, Number(story?.pageCount) || 0);
}

export function freePages(story) {
  const total = pageCount(story);
  const raw = Number(story?.freeUntil);
  if (!Number.isFinite(raw)) return total;
  return Math.min(total, Math.max(0, Math.floor(raw)));
}

export function isPaidStory(story) {
  return Number(story?.price) > 0 && freePages(story) < pageCount(story);
}

export function paidPages(story) {
  return isPaidStory(story) ? pageCount(story) - freePages(story) : 0;
}

/** index is 0-based. */
export function isPageLocked(story, index, owned) {
  if (owned || !isPaidStory(story)) return false;
  return index >= freePages(story);
}

/**
 * The slots the reader pages through: every readable page, then either the
 * paywall (when the rest is locked) or the end card.
 */
export function readerSlots(story, owned) {
  const total = pageCount(story);
  const slots = [];
  const locked = isPaidStory(story) && !owned;
  const readable = locked ? freePages(story) : total;
  for (let i = 0; i < readable; i++) slots.push({ type: 'page', index: i });
  slots.push(locked ? { type: 'paywall', index: readable } : { type: 'end', index: total });
  return slots;
}

/** Where a reader may land: a requested 0-based page is clamped to what they can read. */
export function clampReadable(story, index, owned) {
  const slots = readerSlots(story, owned);
  const i = Math.floor(Number(index) || 0);
  return Math.min(Math.max(0, i), slots.length - 1);
}
