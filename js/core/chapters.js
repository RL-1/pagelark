// Chapters. A story holds chapters; a chapter holds pages.
//
// Back-compatibility is the point of this file. A story written before chapters
// existed has a flat `pages` array and a `freeUntil` page count; it is read here
// as ONE unnamed chapter holding those pages, with the same free/paid boundary
// inside it. Nothing in the reader, the workshop or the catalog has to know
// which shape the story is in: they all ask for `chaptersOf(story)`.
//
// A normalised chapter is:
//   { id, number, title, pages, pageCount, freeUntil, price, free, first, implicit }
//     freeUntil  how many of its pages are readable without paying (a whole free
//                chapter = all of them; a locked authored chapter = none; the one
//                implicit chapter of an old story = the story's own freeUntil)
//     price      what unlocking this chapter costs; 0 when it is free
//     first      the chapter's first page as a 0-based index in the whole story
//     implicit   true only for the chapter invented for a story with no chapters

/** True when the story carries authored chapters (and not just a flat page list). */
export function hasChapters(story) {
  return Array.isArray(story?.chapters) && story.chapters.length > 0;
}

const int = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);
const pagesOf = (x) => (Array.isArray(x?.pages) ? x.pages : []);

/**
 * Every chapter of a story, normalised. Always at least one, even for an empty story,
 * so callers never have to special-case the old shape.
 */
export function chaptersOf(story) {
  const storyPrice = int(story?.price);
  if (!hasChapters(story)) {
    const pages = pagesOf(story);
    const raw = Number(story?.freeUntil);
    // No freeUntil at all means the whole thing is free, which is what the old reader did.
    const freeUntil = storyPrice > 0
      ? (Number.isFinite(raw) ? Math.min(pages.length, int(raw)) : pages.length)
      : pages.length;
    return [{
      id: 'c1', number: 1, title: '', pages, pageCount: pages.length,
      freeUntil, price: freeUntil >= pages.length ? 0 : storyPrice,
      free: freeUntil >= pages.length, first: 0, implicit: true,
    }];
  }
  let first = 0;
  return story.chapters.map((c, i) => {
    const pages = pagesOf(c);
    const price = int(c.price);
    // A chapter nobody can be charged for is a free chapter, whatever the flag says.
    const free = c.free === true || price === 0;
    const out = {
      id: String(c.id || `c${i + 1}`),
      number: i + 1,
      title: String(c.title || ''),
      pages,
      pageCount: pages.length,
      freeUntil: free ? pages.length : 0,
      price: free ? 0 : price,
      free,
      first,
      implicit: false,
    };
    first += pages.length;
    return out;
  });
}

/** A story with one unnamed chapter reads exactly as it did before chapters existed. */
export function isFlat(story) {
  const chs = chaptersOf(story);
  return chs.length === 1 && chs[0].implicit;
}

/**
 * What this reader may open: the whole story (bought) and a set of unlocked chapters.
 * Accepts the old boolean `owned` so existing callers keep working.
 */
export function normalizeAccess(access) {
  if (access === true) return { owned: true, unlocked: new Set() };
  if (!access) return { owned: false, unlocked: new Set() };
  if (access instanceof Set) return { owned: false, unlocked: access };
  return { owned: Boolean(access.owned), unlocked: new Set(access.unlocked || []) };
}

/** A chapter is open when the story was bought, when it is free, or when it was unlocked. */
export function chapterUnlocked(chapter, access) {
  const a = normalizeAccess(access);
  return a.owned || chapter.price <= 0 || a.unlocked.has(chapter.id);
}

/** How many pages of this chapter the reader may turn to. */
export function readablePages(chapter, access) {
  return chapterUnlocked(chapter, access) ? chapter.pageCount : Math.min(chapter.freeUntil, chapter.pageCount);
}

/** The chapter a 0-based page of the whole story belongs to, and its place inside it. */
export function chapterOfPage(story, index) {
  const chs = chaptersOf(story);
  const i = Math.max(0, Math.floor(Number(index) || 0));
  for (const c of chs) if (i < c.first + c.pageCount) return { chapter: c, page: i - c.first };
  const last = chs[chs.length - 1];
  return { chapter: last, page: Math.max(0, last.pageCount - 1) };
}

/** Chapters the reader has paid for or been given, by id. */
export function unlockedIds(story, access) {
  return chaptersOf(story).filter((c) => chapterUnlocked(c, access)).map((c) => c.id);
}

/** Chapters still behind a lock for this reader. */
export function lockedChapters(story, access) {
  return chaptersOf(story).filter((c) => !chapterUnlocked(c, access));
}

/**
 * Turning a flat story into chapters without moving its paid boundary: the free
 * pages become one chapter and the rest another, so exactly the same pages stay
 * locked and anyone who bought the story keeps everything.
 */
export function splitFlatStory(story, { freeTitle = '', paidTitle = '', id = (n) => `c${n}` } = {}) {
  const [one] = chaptersOf(story);
  const pages = one.pages;
  const price = int(story?.price);
  if (one.free || one.freeUntil <= 0 || one.freeUntil >= pages.length) {
    return [{ id: id(1), title: one.free ? freeTitle : paidTitle, free: one.free, price: one.free ? 0 : price, pages: [...pages] }];
  }
  return [
    { id: id(1), title: freeTitle, free: true, price: 0, pages: pages.slice(0, one.freeUntil) },
    { id: id(2), title: paidTitle, free: false, price, pages: pages.slice(one.freeUntil) },
  ];
}
