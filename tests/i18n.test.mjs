import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DICT, UI_LANGS, createI18n, detectLang } from '../js/core/i18n.js';
import { GENRES, LANGS, CURRENCIES, TYPES, SORTS, FREE_STEPS, COMPLETIONS } from '../js/core/catalog.js';

const placeholders = (v) => [...JSON.stringify(v).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((x) => x !== 'n').sort().join(',');

test('every language has every key, none empty, same placeholders', () => {
  const keys = Object.keys(DICT.en).sort();
  for (const lang of UI_LANGS) {
    const d = DICT[lang];
    assert.deepEqual(Object.keys(d).sort(), keys, `${lang} has the same keys as en`);
    for (const k of keys) {
      const v = d[k];
      assert.ok(typeof v === 'string' ? v.trim() : v && Object.values(v).every((x) => x.trim()), `${lang}.${k} not empty`);
      assert.equal(placeholders(v), placeholders(DICT.en[k]), `${lang}.${k} placeholders`);
      if (typeof v === 'object') {
        const cats = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
        for (const c of cats) if (c !== 'other' || !v.other) assert.ok(v[c] || v.other, `${lang}.${k} has plural form ${c}`);
      }
    }
  }
});

test('every key used in the code exists', () => {
  const files = [];
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.js') && files.push(`${dir}/${e.name}`); };
  walk(new URL('../js', import.meta.url).pathname);
  const used = new Set();
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z.]+)'/g)) if (!m[1].endsWith('.')) used.add(m[1]);
  const dyn = [
    ...GENRES.map((g) => 'genre.' + g), ...LANGS.map((l) => 'langname.' + l), ...LANGS.map((l) => 'langshort.' + l),
    ...CURRENCIES.map((c) => 'admin.f.currency.' + c), ...TYPES.map((x) => 'type.' + x), ...SORTS.map((x) => 'sort.' + x),
    ...FREE_STEPS.filter((x) => x !== 'all').map((x) => 'catalog.free' + x), 'home.continue', 'home.popular', 'home.new', 'home.updated', 'theme.light', 'theme.sepia', 'theme.dark', 'admin.status.draft', 'admin.status.published',
    ...['title', 'slug', 'slugTaken', 'lang', 'pages', 'price', 'freeUntil'].map((v) => 'valid.' + v),
    ...['network', 'token', 'forbidden', 'notFound', 'emptyRepo', 'conflict', 'unknown'].map((v) => 'pub.err.' + v),
    ...['ref', 'diff', 'blobs', 'tree', 'commit', 'update', 'done'].map((v) => 'pub.step.' + v),
    'pub.kind.add', 'pub.kind.update', 'pub.kind.delete',
    // built from data, or reached through i18n.tp, so the regex above cannot see them
    ...COMPLETIONS.map((c) => 'status.' + c),
    ...['reading', 'read', 'bought', 'wallet'].map((x) => 'library.tab.' + x),
    'library.readingEmpty', 'library.readEmpty', 'library.boughtEmpty',
    'wallet.kind.topup', 'wallet.kind.chapter', 'wallet.kind.story',
    'card.chapters', 'unit.coins', 'unit.pages', 'catalog.count', 'pages', 'coins',
    'library.chaptersOwned', 'chapter.lockedN', 'paywall.short', 'admin.emptyPages', 'admin.ready.chaptersTodo', 'pub.collections',
    'admin.tab.chapters', 'admin.tab.pages',
  ];
  for (const k of [...used, ...dyn]) assert.ok(k in DICT.en, `missing key ${k}`);
  assert.ok(used.size > 100, `found ${used.size} keys in code`);
});

test('plurals and language detection', () => {
  const ru = createI18n('ru');
  assert.equal(ru.t('pages', { n: 1 }), '1 страница');
  assert.equal(ru.t('pages', { n: 3 }), '3 страницы');
  assert.equal(ru.t('pages', { n: 12 }), '12 страниц');
  assert.equal(ru.t('pages', { n: 21 }), '21 страница');
  const uk = createI18n('uk');
  assert.equal(uk.t('pages', { n: 5 }), '5 сторінок');
  assert.equal(createI18n('en').t('pages', { n: 1 }), '1 page');
  assert.equal(detectLang(['uk-UA', 'en']), 'uk');
  assert.equal(detectLang(['de-DE', 'ru']), 'ru');
  assert.equal(detectLang(['fr']), 'en');
  const x = createI18n('xx');
  assert.equal(x.lang, 'en');
});
