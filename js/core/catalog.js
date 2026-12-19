// Catalog building and filtering. Pure, shared by the reader, the admin and tests.

import { freePages, pageCount, isPaidStory } from './paywall.js';

export const GENRES = ['romance', 'drama', 'fantasy', 'mystery', 'other'];
/** The type badge on a cover: how long the story is, the way a bookshop would shelve it. */
export const TYPES = ['story', 'novella', 'novel'];
export const SORTS = ['shelf', 'new', 'updated', 'free', 'title'];
/** "Free pages" filter steps: at least this many free pages; 'all' = the whole story is free. */
export const FREE_STEPS = ['3', '5', 'all'];
export const LANGS = ['ru', 'uk', 'en'];
export const CURRENCIES = ['star', 'coin'];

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
  const fu = Number(story.freeUntil);
  if (!Number.isInteger(fu) || fu < 0 || fu > pageCount(story)) errors.push('freeUntil');
  return errors;
}

/** The public JSON for one story (what data/stories/<slug>.json holds). */
export function storyFile(story) {
  return {
    slug: story.slug,
    title: story.title,
    author: story.author || '',
    lang: story.lang,
    genre: story.genre,
    type: TYPES.includes(story.type) ? story.type : 'story',
    featured: Boolean(story.featured),
    tags: story.tags || [],
    description: story.description || '',
    cover: story.cover || '',
    accent: story.accent || '',
    price: Number(story.price) || 0,
    currency: story.currency || 'star',
    freeUntil: freePages(story),
    createdAt: story.createdAt || story.updatedAt || 0,
    updatedAt: story.updatedAt || 0,
    pages: (story.pages || []).map((p) => ({ text: p.text || '', image: p.image || '', alt: p.alt || '' })),
  };
}

export function catalogEntry(story) {
  const f = storyFile(story);
  delete f.pages;
  return { ...f, pageCount: pageCount(story), order: story.order ?? 0 };
}

/** Only published stories, ordered by the admin's order then newest first. */
export function buildCatalog(stories, { now = Date.now(), siteTitle = 'Pagelark' } = {}) {
  const entries = stories
    .filter((s) => s.status === 'published')
    .map(catalogEntry)
    .sort((a, b) => a.order - b.order || b.updatedAt - a.updatedAt || a.slug.localeCompare(b.slug));
  return { format: 'pagelark-catalog', version: 1, site: { title: siteTitle }, generatedAt: now, stories: entries };
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ё/g, 'е');
}

export function filterCatalog(entries, { q = '', genre = '', lang = '', type = '', free = '' } = {}) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (genre && e.genre !== genre) return false;
    if (lang && e.lang !== lang) return false;
    if (type && (e.type || 'story') !== type) return false;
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
 * Rows on the home page, built only from what the admin set (featured, dates, order)
 * and the reader's own progress. Empty rows are left out.
 */
export function homeRows(entries, { reading = [], limit = 12 } = {}) {
  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  const rows = [];
  const cont = reading.map((r) => bySlug.get(r.slug)).filter(Boolean);
  if (cont.length) rows.push({ id: 'continue', items: cont.slice(0, limit) });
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

/** Facets present in the catalog, so filters never offer an empty choice. */
export function facets(entries) {
  const genres = GENRES.filter((g) => entries.some((e) => e.genre === g));
  const langs = LANGS.filter((l) => entries.some((e) => e.lang === l));
  const types = TYPES.filter((t) => entries.some((e) => (e.type || 'story') === t));
  return { genres, langs, types };
}
