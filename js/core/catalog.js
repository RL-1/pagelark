// Catalog building and filtering. Pure, shared by the reader, the admin and tests.

import { freePages, pageCount, isPaidStory, chapterCount, freeChapterCount, chapterPriceOf } from './paywall.js';
import { hasChapters, chaptersOf } from './chapters.js';

export const GENRES = ['romance', 'drama', 'fantasy', 'mystery', 'other'];
/** The type badge on a cover: how long the story is, the way a bookshop would shelve it. */
export const TYPES = ['story', 'novella', 'novel'];
/** Whether the serial is still growing. The admin sets it; nothing guesses. */
export const COMPLETIONS = ['ongoing', 'complete'];
export const SORTS = ['shelf', 'new', 'updated', 'free', 'title'];
/** "Free pages" filter steps: at least this many free pages; 'all' = the whole story is free. */
export const FREE_STEPS = ['3', '5', 'all'];
export const LANGS = ['ru', 'uk', 'en'];
export const CURRENCIES = ['coin'];
/** The catalog and story-file format version these functions write. */
export const CATALOG_VERSION = 2;

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugify(text) {
  const s = String(text || '')
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : ch))
    .join('')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’ʼ`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || 'story';
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const completionOf = (s) => (COMPLETIONS.includes(s?.completion) ? s.completion : 'ongoing');

/** Problems that block publishing a story. Codes map to i18n keys `valid.<code>`. */
export function validateStory(story, others = []) {
  const errors = [];
  if (!String(story.title || '').trim()) errors.push('title');
  if (!SLUG_RE.test(String(story.slug || ''))) errors.push('slug');
  else if (others.some((o) => o.id !== story.id && o.slug === story.slug)) errors.push('slugTaken');
  if (!LANGS.includes(story.lang)) errors.push('lang');
  if (!pageCount(story)) errors.push('pages');
  const price = Number(story.price);
  if (!Number.isFinite(price) || price < 0) errors.push('price');
  if (hasChapters(story)) {
    const ids = story.chapters.map((c) => String(c.id || ''));
    if (ids.some((x) => !x) || new Set(ids).size !== ids.length) errors.push('chapterIds');
  } else {
    const fu = Number(story.freeUntil);
    if (!Number.isInteger(fu) || fu < 0 || fu > pageCount(story)) errors.push('freeUntil');
  }
  return errors;
}

const pageFile = (p) => ({ text: p?.text || '', image: p?.image || '', alt: p?.alt || '' });

/**
 * The public JSON for one story (what data/stories/<slug>.json holds).
 *
 * A story with chapters publishes them. A story without any publishes exactly the
 * shape it always had — a flat `pages` array and `freeUntil` — so stories written
 * before chapters existed keep their file, and the reader reads both.
 */
export function storyFile(story) {
  const out = {
    slug: story.slug,
    title: story.title,
    author: story.author || '',
    lang: story.lang,
    genre: story.genre,
    type: TYPES.includes(story.type) ? story.type : 'story',
    completion: completionOf(story),
    featured: Boolean(story.featured),
    tags: story.tags || [],
    description: story.description || '',
    cover: story.cover || '',
    accent: story.accent || '',
    price: Number(story.price) || 0,
    currency: 'coin',
    createdAt: story.createdAt || story.updatedAt || 0,
    updatedAt: story.updatedAt || 0,
  };
  if (hasChapters(story)) {
    out.chapters = story.chapters.map((c, i) => ({
      id: String(c.id || `c${i + 1}`),
      title: String(c.title || ''),
      free: c.free === true || !(Number(c.price) > 0),
      price: c.free === true ? 0 : Math.max(0, Math.floor(Number(c.price) || 0)),
      pages: (c.pages || []).map(pageFile),
    }));
  } else {
    out.freeUntil = freePages(story);
    out.pages = (story.pages || []).map(pageFile);
  }
  return out;
}

export function catalogEntry(story) {
  const f = storyFile(story);
  delete f.pages;
  delete f.chapters;
  return {
    ...f,
    pageCount: pageCount(story),
    freeUntil: freePages(story),
    chapterCount: chapterCount(story),
    freeChapters: freeChapterCount(story),
    chapterPrice: chapterPriceOf(story),
    order: story.order ?? 0,
  };
}

/** A collection the admin curated: a name and the stories it holds, in order. */
export function collectionFile(collection, bySlug) {
  const slugs = (collection.slugs || []).filter((s) => bySlug.has(s));
  return { id: String(collection.id || ''), title: String(collection.title || ''), note: String(collection.note || ''), slugs };
}

/** Only published stories, ordered by the admin's order then newest first. */
export function buildCatalog(stories, { now = Date.now(), siteTitle = 'Pagelark', collections = [] } = {}) {
  const entries = stories
    .filter((s) => s.status === 'published')
    .map(catalogEntry)
    .sort((a, b) => a.order - b.order || b.updatedAt - a.updatedAt || a.slug.localeCompare(b.slug));
  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  const cols = [...collections]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((c) => collectionFile(c, bySlug))
    .filter((c) => c.id && c.title.trim() && c.slugs.length);
  return {
    format: 'pagelark-catalog',
    version: CATALOG_VERSION,
    site: { title: siteTitle },
    generatedAt: now,
    collections: cols,
    stories: entries,
  };
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ё/g, 'е');
}

export function filterCatalog(entries, { q = '', genre = '', lang = '', type = '', free = '', completion = '' } = {}) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (genre && e.genre !== genre) return false;
    if (lang && e.lang !== lang) return false;
    if (type && (e.type || 'story') !== type) return false;
    if (completion && completionOf(e) !== completion) return false;
    if (free === 'all' && isPaidStory(e)) return false;
    if (free && free !== 'all' && isPaidStory(e) && freePages(e) < Number(free)) return false;
    if (!terms.length) return true;
    const hay = norm([e.title, e.author, e.description, ...(e.tags || [])].join(' '));
    return terms.every((t) => hay.includes(t));
  });
}

const created = (e) => e.createdAt || e.updatedAt || 0;
/** "Updated" means edited at least a day after it first went up, so a new story is not also "updated". */
export const UPDATE_GAP = 24 * 3600 * 1000;
export const wasUpdated = (e) => (e.updatedAt || 0) - created(e) >= UPDATE_GAP;

export function sortCatalog(entries, sort = 'shelf') {
  const list = [...entries];
  const byShelf = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.updatedAt || 0) - (a.updatedAt || 0) || a.slug.localeCompare(b.slug);
  const cmp = {
    shelf: byShelf,
    new: (a, b) => created(b) - created(a) || byShelf(a, b),
    updated: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || byShelf(a, b),
    free: (a, b) => (isPaidStory(b) ? freePages(b) : 1e6) - (isPaidStory(a) ? freePages(a) : 1e6) || byShelf(a, b),
    title: (a, b) => String(a.title).localeCompare(String(b.title)) || byShelf(a, b),
  }[sort] || byShelf;
  return list.sort(cmp);
}

/**
 * Rows on the home page, built only from what the admin set (collections, featured,
 * dates, order) and the reader's own progress. Empty rows are left out.
 * Curated collections come first, because somebody chose what is in them.
 */
export function homeRows(entries, { reading = [], collections = [], limit = 12 } = {}) {
  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  const rows = [];
  const cont = reading.map((r) => bySlug.get(r.slug)).filter(Boolean);
  if (cont.length) rows.push({ id: 'continue', items: cont.slice(0, limit) });
  for (const c of collections) {
    const items = (c.slugs || []).map((s) => bySlug.get(s)).filter(Boolean);
    if (items.length) rows.push({ id: 'collection', collection: c, items: items.slice(0, limit) });
  }
  const featured = sortCatalog(entries.filter((e) => e.featured), 'shelf');
  if (featured.length) rows.push({ id: 'popular', items: featured.slice(0, limit) });
  if (entries.length) rows.push({ id: 'new', items: sortCatalog(entries, 'new').slice(0, limit) });
  const updated = sortCatalog(entries.filter(wasUpdated), 'updated');
  if (updated.length) rows.push({ id: 'updated', items: updated.slice(0, limit) });
  for (const g of GENRES) {
    const items = sortCatalog(entries.filter((e) => e.genre === g), 'shelf');
    if (items.length >= 2) rows.push({ id: 'genre', genre: g, items: items.slice(0, limit) });
  }
  return rows;
}

/**
 * The home page as a hierarchy rather than a wall of equal shelves:
 *
 * - `spot`: one story given the room to be read about — the one this reader was
 *   last reading, else the first story of the first collection, else the first
 *   featured story, else the first on the shelf. `others` are the rest of the
 *   stories in progress (shown compactly under it).
 * - `rows`: at most `maxRows` cover strips (collections, Popular, New, Updated),
 *   deduped so a story never sits in two consecutive rows (the spot counts as a
 *   row) and appears at most `perStory` times on the page. A row left with fewer
 *   than `minRow` stories is dropped: a strip of one card reads as a mistake.
 *   When the spot came from a collection (or Popular), that row comes first and
 *   carries `withSpot`, so the spot sits under the row's own name.
 * - `genres`: every genre in the catalog with its count and first covers, as a
 *   compact way into the filtered catalog instead of one shelf per genre.
 */
export function homeLayout(entries, { reading = [], collections = [], maxRows = 4, perStory = 2, minRow = 2, limit = 12 } = {}) {
  const out = { spot: null, rows: [], genres: [] };
  if (!entries.length) return out;
  const raw = homeRows(entries, { reading, collections, limit: Infinity });
  const cont = raw.find((r) => r.id === 'continue')?.items || [];
  const strips = raw.filter((r) => r.id !== 'continue' && r.id !== 'genre');
  // The row the spot was taken from, if any: its rest is read first, under the same heading.
  const source = cont.length ? null : strips.find((r) => r.id === 'collection') || strips.find((r) => r.id === 'popular') || null;
  if (cont.length) out.spot = { kind: 'continue', story: cont[0], others: cont.slice(1, 4) };
  else if (source) out.spot = { kind: source.id, story: source.items[0], others: [], ...(source.collection ? { collection: source.collection } : {}) };
  else out.spot = { kind: 'shelf', story: sortCatalog(entries, 'shelf')[0], others: [] };
  const seen = new Map();
  const mark = (s) => seen.set(s.slug, (seen.get(s.slug) || 0) + 1);
  mark(out.spot.story);
  out.spot.others.forEach(mark);
  let prev = new Set([out.spot.story.slug, ...out.spot.others.map((s) => s.slug)]);
  const ordered = source ? [source, ...strips.filter((r) => r !== source)] : strips;
  for (const row of ordered) {
    if (out.rows.length >= maxRows) break;
    const withSpot = row === source;
    const items = row.items.filter((s) => !prev.has(s.slug) && (seen.get(s.slug) || 0) < perStory).slice(0, limit);
    if (items.length < minRow) {
      // The spot's own row keeps its heading even when nothing is left to strip.
      if (withSpot) out.rows.push({ ...row, items: [], withSpot });
      continue;
    }
    items.forEach(mark);
    out.rows.push(withSpot ? { ...row, items, withSpot } : { ...row, items });
    prev = new Set(items.map((s) => s.slug));
  }
  for (const g of GENRES) {
    const items = sortCatalog(entries.filter((e) => e.genre === g), 'shelf');
    if (items.length) out.genres.push({ genre: g, count: items.length, items: items.slice(0, 3) });
  }
  return out;
}

/**
 * Stories like this one: shared tags first, then the same genre, then the same type.
 * Overlap only — there is no server here to count readers, so nothing is "recommended".
 */
export function similarStories(entries, story, { limit = 6 } = {}) {
  const tags = new Set((story?.tags || []).map((t) => norm(t)).filter(Boolean));
  const scored = entries
    .filter((e) => e.slug !== story?.slug)
    .map((e) => {
      const shared = (e.tags || []).filter((t) => tags.has(norm(t))).length;
      let score = shared * 3;
      if (e.genre === story?.genre) score += 2;
      if ((e.type || 'story') === (story?.type || 'story')) score += 1;
      return { e, score, shared };
    })
    .filter((x) => x.score >= 2);
  scored.sort((a, b) => b.score - a.score || (a.e.order ?? 0) - (b.e.order ?? 0) || a.e.slug.localeCompare(b.e.slug));
  return scored.slice(0, limit).map((x) => x.e);
}

/** Facets present in the catalog, so filters never offer an empty choice. */
export function facets(entries) {
  const genres = GENRES.filter((g) => entries.some((e) => e.genre === g));
  const langs = LANGS.filter((l) => entries.some((e) => e.lang === l));
  const types = TYPES.filter((t) => entries.some((e) => (e.type || 'story') === t));
  const completions = COMPLETIONS.filter((c) => entries.some((e) => completionOf(e) === c));
  return { genres, langs, types, completions };
}

export { hasChapters, chaptersOf };
