import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildCatalog, filterCatalog, facets, slugify, validateStory, storyFile, catalogEntry, sortCatalog, homeRows, homeLayout, wasUpdated, similarStories, completionOf, CATALOG_VERSION, TYPES, SLUG_RE } from '../js/core/catalog.js';
import { fixtureSiteFiles } from './fixtures/library.mjs';
import { renderPageText, excerpt } from '../js/core/format.js';
import { buildSiteFiles, referencedMedia } from '../js/core/sitebuild.js';
import { pageCount, chapterCount } from '../js/core/paywall.js';

const mk = (o) => ({ id: o.slug, title: o.slug, lang: 'ru', genre: 'romance', price: 10, freeUntil: 1, status: 'published', pages: [{ text: 'a' }, { text: 'b' }], updatedAt: 1, ...o });

test('catalog holds published stories only, ordered, with page counts', () => {
  const cat = buildCatalog([
    mk({ slug: 'b', order: 2 }),
    mk({ slug: 'draft', status: 'draft' }),
    mk({ slug: 'a', order: 1, pages: [{}, {}, {}], freeUntil: 2 }),
  ], { now: 5 });
  assert.equal(cat.format, 'pagelark-catalog');
  assert.equal(cat.version, 2);
  assert.equal(cat.generatedAt, 5);
  assert.deepEqual(cat.stories.map((s) => s.slug), ['a', 'b']);
  assert.equal(cat.stories[0].pageCount, 3);
  assert.equal(cat.stories[0].freeUntil, 2);
  assert.equal('pages' in cat.stories[0], false, 'no page text in the catalog');
  assert.equal('status' in cat.stories[0], false);
});

test('story file strips admin-only fields and clamps freeUntil', () => {
  const f = storyFile(mk({ slug: 'x', freeUntil: 99, slugAuto: true, status: 'published', pages: [{ text: 't', image: 'media/a.webp', id: 'p1' }] }));
  assert.equal(f.freeUntil, 1);
  assert.equal('status' in f, false);
  assert.equal('slugAuto' in f, false);
  assert.deepEqual(f.pages, [{ text: 't', image: 'media/a.webp', alt: '' }]);
});

test('filter by genre, language and words (case and ё insensitive)', () => {
  const entries = [
    { slug: 'a', title: 'Ёлка у моря', genre: 'romance', lang: 'ru', tags: ['зима'], description: '' },
    { slug: 'b', title: 'Хліб', genre: 'drama', lang: 'uk', tags: [], description: 'пекарня' },
    { slug: 'c', title: 'Wind', genre: 'fantasy', lang: 'en', tags: ['glass'], description: '' },
  ];
  assert.deepEqual(filterCatalog(entries, { genre: 'drama' }).map((e) => e.slug), ['b']);
  assert.deepEqual(filterCatalog(entries, { lang: 'en' }).map((e) => e.slug), ['c']);
  assert.deepEqual(filterCatalog(entries, { q: 'елка' }).map((e) => e.slug), ['a']);
  assert.deepEqual(filterCatalog(entries, { q: 'GLASS' }).map((e) => e.slug), ['c']);
  assert.deepEqual(filterCatalog(entries, { q: 'пекарня' }).map((e) => e.slug), ['b']);
  assert.deepEqual(filterCatalog(entries, { q: 'nothing' }), []);
  assert.deepEqual(facets(entries), { genres: ['romance', 'drama', 'fantasy'], langs: ['ru', 'uk', 'en'], types: ['story'], completions: ['ongoing'] });
});

test('slugify transliterates Cyrillic', () => {
  assert.equal(slugify('Последний паром'), 'posledniy-parom');
  assert.equal(slugify('Хліб о п’ятій'), 'hlib-o-pyatiy');
  assert.equal(slugify('  !!! '), 'story');
});

test('validation catches what would break the site', () => {
  assert.deepEqual(validateStory(mk({ slug: 'ok' })), []);
  assert.deepEqual(validateStory(mk({ slug: 'Bad Slug' })), ['slug']);
  assert.deepEqual(validateStory(mk({ slug: 'x', title: ' ', pages: [] , freeUntil: 0})), ['title', 'pages']);
  assert.deepEqual(validateStory(mk({ slug: 'x', freeUntil: 5 })), ['freeUntil']);
  assert.deepEqual(validateStory(mk({ id: '1', slug: 'dup' }), [mk({ id: '2', slug: 'dup' })]), ['slugTaken']);
});

test('page text format: paragraphs, dialogue, emphasis, scene break, no HTML', () => {
  const html = renderPageText('Line one\nstill one\n\n— Hi, *you*.\n- **Bold** reply\n\n* * *\n\n<script>x</script>');
  assert.equal(html, '<p>Line one still one</p>\n<p class="dlg">— Hi, <em>you</em>.</p>\n<p class="dlg">— <strong>Bold</strong> reply</p>\n<hr class="scene-break" aria-label="* * *">\n<p>&lt;script&gt;x&lt;/script&gt;</p>');
  assert.equal(excerpt('**a** b *c*', 10), 'a b c');
});

test('site build includes only published stories and their media', async () => {
  const stories = [
    mk({ slug: 'pub', cover: 'media/c.webp', pages: [{ text: 'x', image: 'media/p.webp' }], freeUntil: 0, updatedAt: 7 }),
    mk({ slug: 'draft', status: 'draft', cover: 'media/d.webp' }),
  ];
  const got = [];
  const { files, missing } = await buildSiteFiles({ stories, getMedia: async (p) => (got.push(p), p === 'media/p.webp' ? null : new Uint8Array([1])) });
  assert.deepEqual([...files.keys()].sort(), ['data/catalog.json', 'data/stories/pub.json', 'media/c.webp']);
  assert.deepEqual(missing, ['media/p.webp']);
  assert.ok(!got.includes('media/d.webp'));
  const cat = JSON.parse(new TextDecoder().decode(files.get('data/catalog.json')));
  assert.equal(cat.generatedAt, 7, 'timestamp follows content so rebuilding is stable');
  assert.deepEqual(referencedMedia(stories[0]).sort(), ['media/c.webp', 'media/p.webp']);
});

/* The catalog in data/ is whatever the owner has published from the live admin, so the
   test checks that it is well formed and self-contained, not that it is empty. */
test('the published catalog is well formed and every story it names is on disk', () => {
  const cat = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url)));
  assert.equal(cat.format, 'pagelark-catalog');
  assert.ok(Array.isArray(cat.stories));
  for (const e of cat.stories) {
    assert.ok(SLUG_RE.test(e.slug), `slug ${e.slug}`);
    assert.ok(TYPES.includes(e.type), `type ${e.type}`);
    const url = new URL(`../data/stories/${e.slug}.json`, import.meta.url);
    assert.ok(existsSync(url), `data/stories/${e.slug}.json exists`);
    const s = JSON.parse(readFileSync(url));
    assert.equal(pageCount(s), e.pageCount);
    for (const p of referencedMedia(s)) assert.ok(existsSync(new URL('../' + p, import.meta.url)), p);
  }
});

test('the fixture library builds a consistent site (11 stories, every image present)', async () => {
  const files = await fixtureSiteFiles();
  const cat = JSON.parse(new TextDecoder().decode(files.get('data/catalog.json')));
  assert.equal(cat.stories.length, 11);
  for (const e of cat.stories) {
    const s = JSON.parse(new TextDecoder().decode(files.get(`data/stories/${e.slug}.json`)));
    assert.equal(pageCount(s), e.pageCount);
    assert.equal(chapterCount(s), e.chapterCount);
    assert.ok(TYPES.includes(e.type));
    assert.ok(e.createdAt > 0 && e.updatedAt >= e.createdAt);
    for (const p of referencedMedia(s)) assert.ok(files.has(p), p);
  }
  assert.ok(cat.stories.some((s) => s.featured) && cat.stories.some((s) => !s.featured));
  assert.ok(cat.stories.some((s) => s.chapterCount > 1), 'serials with chapters');
  assert.ok(cat.stories.some((s) => s.chapterCount === 1), 'and stories that are one flat list of pages');
  assert.ok(cat.stories.some((s) => s.completion === 'complete') && cat.stories.some((s) => s.completion === 'ongoing'));
  assert.ok(cat.collections.length >= 2 && cat.collections.every((c) => c.slugs.length));
  assert.deepEqual(new Set(cat.stories.map((s) => s.lang)), new Set(['ru', 'uk', 'en']));
});

test('published files carry type, featured and dates; unknown type falls back to story', () => {
  const f = storyFile(mk({ slug: 'x', type: 'comic', featured: 1, createdAt: 3, updatedAt: 9 }));
  assert.equal(f.type, 'story');
  assert.equal(f.featured, true);
  assert.equal(f.createdAt, 3);
  assert.equal(storyFile(mk({ slug: 'y', updatedAt: 9 })).createdAt, 9, 'old stories use updatedAt');
  assert.equal(catalogEntry(mk({ slug: 'z', type: 'novel' })).type, 'novel');
});

const DAY = 24 * 3600 * 1000;
const entries = [
  { slug: 'a', title: 'Б', genre: 'romance', lang: 'ru', type: 'story', order: 2, price: 10, freeUntil: 2, pageCount: 6, createdAt: 10 * DAY, updatedAt: 10 * DAY, featured: true },
  { slug: 'b', title: 'А', genre: 'romance', lang: 'en', type: 'novel', order: 1, price: 10, freeUntil: 5, pageCount: 9, createdAt: 20 * DAY, updatedAt: 20 * DAY + 60_000 },
  { slug: 'c', title: 'В', genre: 'drama', lang: 'uk', type: 'novella', order: 3, price: 0, freeUntil: 4, pageCount: 4, createdAt: 5 * DAY, updatedAt: 30 * DAY },
];

test('filter by type and by free pages', () => {
  assert.deepEqual(filterCatalog(entries, { type: 'novel' }).map((e) => e.slug), ['b']);
  assert.deepEqual(filterCatalog(entries, { free: '3' }).map((e) => e.slug), ['b', 'c'], 'a free story counts as enough free pages');
  assert.deepEqual(filterCatalog(entries, { free: '5' }).map((e) => e.slug), ['b', 'c']);
  assert.deepEqual(filterCatalog(entries, { free: 'all' }).map((e) => e.slug), ['c']);
  assert.deepEqual(facets(entries).types, ['story', 'novella', 'novel']);
});

test('sorting: shelf order, newest, recently updated, most free pages, title', () => {
  assert.deepEqual(sortCatalog(entries, 'shelf').map((e) => e.slug), ['b', 'a', 'c']);
  assert.deepEqual(sortCatalog(entries, 'new').map((e) => e.slug), ['b', 'a', 'c']);
  assert.deepEqual(sortCatalog(entries, 'updated').map((e) => e.slug), ['c', 'b', 'a']);
  assert.deepEqual(sortCatalog(entries, 'free').map((e) => e.slug), ['c', 'b', 'a']);
  assert.deepEqual(sortCatalog(entries, 'title').map((e) => e.slug), ['b', 'a', 'c']);
  assert.deepEqual(sortCatalog(entries, 'nonsense').map((e) => e.slug), ['b', 'a', 'c']);
  assert.equal(entries[0].slug, 'a', 'input not mutated');
});

test('home rows come only from admin fields and local reading, empty rows left out', () => {
  const rows = homeRows(entries, { reading: [{ slug: 'c' }, { slug: 'gone' }] });
  assert.deepEqual(rows.map((r) => r.id + (r.genre ? ':' + r.genre : '')), ['continue', 'popular', 'new', 'updated', 'genre:romance']);
  assert.deepEqual(rows[0].items.map((e) => e.slug), ['c']);
  assert.deepEqual(rows[1].items.map((e) => e.slug), ['a']);
  assert.deepEqual(rows[3].items.map((e) => e.slug), ['c'], 'a one-minute edit is not an update');
  assert.equal(wasUpdated(entries[1]), false);
  assert.deepEqual(homeRows([]), []);
  assert.deepEqual(homeRows(entries.map((e) => ({ ...e, featured: false }))).map((r) => r.id).includes('popular'), false);
});

/* ---- chapters, status and collections (catalog v2) ---- */

const chaptered = (o = {}) => mk({
  slug: 'ch', chapters: [
    { id: 'a', title: 'Первая', free: true, price: 0, pages: [{ text: '1' }, { text: '2' }] },
    { id: 'b', title: 'Вторая', free: false, price: 9, pages: [{ text: '3' }, { text: '4' }, { text: '5' }] },
  ],
  pages: undefined, price: 20, ...o,
});

test('a chaptered story publishes chapters; a flat one keeps the old shape exactly', () => {
  const f = storyFile(chaptered());
  assert.equal('pages' in f, false, 'no flat page list for a chaptered story');
  assert.equal('freeUntil' in f, false);
  assert.deepEqual(f.chapters.map((c) => [c.id, c.title, c.free, c.price, c.pages.length]), [
    ['a', 'Первая', true, 0, 2],
    ['b', 'Вторая', false, 9, 3],
  ]);
  const flat = storyFile(mk({ slug: 'flat', freeUntil: 1 }));
  assert.equal('chapters' in flat, false, 'a story with no chapters publishes pages, as always');
  assert.equal(flat.freeUntil, 1);
  assert.equal(flat.pages.length, 2);
  assert.equal(flat.currency, 'coin', 'one currency: coins');
});

test('the catalog entry carries the chapter counts the reader needs', () => {
  const e = catalogEntry(chaptered());
  assert.equal(e.pageCount, 5);
  assert.equal(e.chapterCount, 2);
  assert.equal(e.freeChapters, 1);
  assert.equal(e.chapterPrice, 9);
  assert.equal(e.freeUntil, 2, 'two free pages overall');
  assert.equal('chapters' in e, false, 'no chapter text in the catalog');
  assert.equal(catalogEntry(mk({ slug: 'f', freeUntil: 1 })).chapterCount, 1);
});

test('story status is ongoing unless the admin says otherwise, and filters', () => {
  assert.equal(completionOf({}), 'ongoing');
  assert.equal(completionOf({ completion: 'nonsense' }), 'ongoing');
  assert.equal(storyFile(mk({ slug: 'x', completion: 'complete' })).completion, 'complete');
  const list = [
    { slug: 'a', completion: 'complete', title: '', tags: [], description: '' },
    { slug: 'b', title: '', tags: [], description: '' },
  ];
  assert.deepEqual(filterCatalog(list, { completion: 'complete' }).map((e) => e.slug), ['a']);
  assert.deepEqual(filterCatalog(list, { completion: 'ongoing' }).map((e) => e.slug), ['b']);
  assert.deepEqual(facets(list).completions, ['ongoing', 'complete']);
});

test('collections hold only published stories, in the admin order, and empty ones are dropped', () => {
  const cat = buildCatalog([mk({ slug: 'a' }), mk({ slug: 'b' }), mk({ slug: 'd', status: 'draft' })], {
    now: 1,
    collections: [
      { id: 'c2', title: 'Вторая', note: '', slugs: ['b', 'a'], order: 2 },
      { id: 'c1', title: 'Первая', note: 'Подпись', slugs: ['a', 'd', 'nope'], order: 1 },
      { id: 'c3', title: 'Пустая', slugs: ['d'], order: 3 },
      { id: 'c4', title: '  ', slugs: ['a'], order: 4 },
    ],
  });
  assert.deepEqual(cat.collections.map((c) => c.id), ['c1', 'c2'], 'ordered, empty and untitled dropped');
  assert.deepEqual(cat.collections[0].slugs, ['a'], 'drafts and unknown slugs leave the collection');
  assert.equal(cat.collections[0].note, 'Подпись');
  assert.deepEqual(buildCatalog([mk({ slug: 'a' })], { now: 1 }).collections, []);
});

test('home rows put the curated collections above the automatic ones', () => {
  const rows = homeRows(entries, { reading: [], collections: [{ id: 'c1', title: 'Зимнее', slugs: ['c', 'a', 'gone'] }] });
  assert.deepEqual(rows.map((r) => r.id), ['collection', 'popular', 'new', 'updated', 'genre']);
  assert.deepEqual(rows[0].items.map((e) => e.slug), ['c', 'a']);
  assert.equal(rows[0].collection.title, 'Зимнее');
  assert.deepEqual(homeRows(entries, { collections: [{ id: 'x', title: 'Нет таких', slugs: ['missing'] }] }).map((r) => r.id).includes('collection'), false);
});

test('similar stories come from shared tags and genre, never from invented numbers', () => {
  const list = [
    { slug: 'me', title: 'Me', genre: 'romance', type: 'story', tags: ['зима', 'море'], order: 0 },
    { slug: 'tags', title: 'T', genre: 'drama', type: 'novel', tags: ['Зима', 'море'], order: 1 },
    { slug: 'genre', title: 'G', genre: 'romance', type: 'story', tags: [], order: 2 },
    { slug: 'type', title: 'Y', genre: 'drama', type: 'story', tags: [], order: 3 },
    { slug: 'none', title: 'N', genre: 'mystery', type: 'novel', tags: ['лето'], order: 4 },
  ];
  const like = similarStories(list, list[0]);
  assert.deepEqual(like.map((e) => e.slug), ['tags', 'genre'], 'tags beat genre; one shared trait is not enough');
  assert.equal(similarStories(list, list[0], { limit: 1 }).length, 1);
  assert.deepEqual(similarStories([], list[0]), []);
});

test('validation: chapter ids must be there and unique; freeUntil is not checked for chapters', () => {
  assert.deepEqual(validateStory(chaptered()), []);
  assert.deepEqual(validateStory(chaptered({ freeUntil: 99 })), [], 'freeUntil is meaningless once there are chapters');
  const dup = chaptered();
  dup.chapters[1].id = 'a';
  assert.deepEqual(validateStory(dup), ['chapterIds']);
  const blank = chaptered();
  blank.chapters[0].id = '';
  assert.deepEqual(validateStory(blank), ['chapterIds']);
});

test('site build walks chapter pages for media', async () => {
  const s = chaptered({ cover: 'media/c.webp' });
  s.chapters[1].pages[0].image = 'media/p.webp';
  assert.deepEqual(referencedMedia(s).sort(), ['media/c.webp', 'media/p.webp']);
  const { files } = await buildSiteFiles({ stories: [s], getMedia: async () => new Uint8Array([1]) });
  assert.deepEqual([...files.keys()].sort(), ['data/catalog.json', 'data/stories/ch.json', 'media/c.webp', 'media/p.webp']);
});

test('home layout: one spot, a few deduped rows, genres as a way in', async () => {
  const files = await fixtureSiteFiles();
  const cat = JSON.parse(new TextDecoder().decode(files.get('data/catalog.json')));
  const check = (home) => {
    const seen = new Map();
    const add = (s) => seen.set(s.slug, (seen.get(s.slug) || 0) + 1);
    add(home.spot.story);
    home.spot.others.forEach(add);
    let prev = new Set([home.spot.story.slug, ...home.spot.others.map((s) => s.slug)]);
    assert.ok(home.rows.length <= 4, 'a few strong rows, not a wall');
    for (const row of home.rows) {
      for (const s of row.items) assert.ok(!prev.has(s.slug), `${s.slug} sits in two rows in a row`);
      row.items.forEach(add);
      if (row.items.length) prev = new Set(row.items.map((s) => s.slug));
      assert.ok(row.withSpot || row.items.length >= 2, 'no strip of one card');
    }
    for (const [slug, n] of seen) assert.ok(n <= 2, `${slug} shown ${n} times`);
  };
  const editorial = homeLayout(cat.stories, { collections: cat.collections });
  assert.equal(editorial.spot.kind, 'collection');
  assert.equal(editorial.spot.story.slug, 'nochnoy-tramvay', 'the first story of the first collection');
  assert.equal(editorial.rows[0].withSpot, true, 'the rest of that collection follows under its name');
  assert.equal(editorial.rows.some((r) => r.id === 'genre'), false, 'no shelf per genre');
  assert.deepEqual(editorial.genres.map((g) => g.genre), ['romance', 'drama', 'fantasy', 'mystery']);
  assert.equal(editorial.genres.reduce((n, g) => n + g.count, 0), cat.stories.length);
  check(editorial);
  const reading = homeLayout(cat.stories, { collections: cat.collections, reading: [{ slug: 'dzerkalnyi-mist' }, { slug: 'kofe-na-dvoikh' }] });
  assert.equal(reading.spot.kind, 'continue');
  assert.equal(reading.spot.story.slug, 'dzerkalnyi-mist', 'the reader’s own story comes first');
  assert.deepEqual(reading.spot.others.map((s) => s.slug), ['kofe-na-dvoikh']);
  check(reading);
  const bare = homeLayout(cat.stories.map((s) => ({ ...s, featured: false })));
  assert.equal(bare.spot.kind, 'shelf');
  check(bare);
  assert.deepEqual(homeLayout([]), { spot: null, rows: [], genres: [] });
});
