import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCatalog, filterCatalog, facets, slugify, validateStory, storyFile } from '../js/core/catalog.js';
import { renderPageText, excerpt } from '../js/core/format.js';
import { buildSiteFiles, referencedMedia } from '../js/core/sitebuild.js';

const mk = (o) => ({ id: o.slug, title: o.slug, lang: 'ru', genre: 'romance', price: 10, freeUntil: 1, status: 'published', pages: [{ text: 'a' }, { text: 'b' }], updatedAt: 1, ...o });

test('catalog holds published stories only, ordered, with page counts', () => {
  const cat = buildCatalog([
    mk({ slug: 'b', order: 2 }),
    mk({ slug: 'draft', status: 'draft' }),
    mk({ slug: 'a', order: 1, pages: [{}, {}, {}], freeUntil: 2 }),
  ], { now: 5 });
  assert.equal(cat.format, 'pagelark-catalog');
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
  assert.deepEqual(facets(entries), { genres: ['romance', 'drama', 'fantasy'], langs: ['ru', 'uk', 'en'] });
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

test('the seeded catalog matches the seeded story files', () => {
  const cat = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url)));
  assert.equal(cat.stories.length, 3);
  for (const e of cat.stories) {
    const s = JSON.parse(readFileSync(new URL(`../data/stories/${e.slug}.json`, import.meta.url)));
    assert.equal(s.pages.length, e.pageCount);
    assert.ok(s.pages.length >= 10 && s.pages.length <= 15, `${e.slug} has 10-15 pages`);
    assert.ok(e.freeUntil > 0 && e.freeUntil < e.pageCount);
    for (const p of referencedMedia(s)) readFileSync(new URL(`../${p}`, import.meta.url));
  }
  assert.ok(cat.stories.some((s) => s.lang !== 'ru'), 'one story is not Russian');
});
