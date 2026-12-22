// End-to-end run in a real browser (Chromium via playwright-core), against two sites:
//   live:     the real files, as shipped: an empty catalog
//             reader shows the empty shelf; admin starts empty, "load from site" says so,
//             then creates a story with type and featured, and publishes it to the mock GitHub
//   fixtures: the same code with the test library from tests/fixtures served in data/ and media/
//             reader app: tab bar, carousel, catalog chips and the filter sheet, story page,
//             free pages, the paywall sheet, test purchase and top-up, chapters, wallet,
//             library, reading settings, languages, theme, 360 and desktop; the admin loads
//             the published stories on first open
// Run: npm run e2e   (starts its own servers on free ports and stops them)

import assert from 'node:assert/strict';
import { launch } from './browser.mjs';
import { startStatic, repoFiles } from '../../dev/server.mjs';
import { createMockGitHub } from '../../dev/mock-github.mjs';
import { fixtureSiteFiles, emptySiteFiles, sparseSiteFiles } from '../fixtures/library.mjs';

let passed = 0;
const results = [];
async function step(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`  ok   ${name}`);
  } catch (e) {
    results.push(`  FAIL ${name}\n       ${e.message.split('\n')[0]}`);
    throw e;
  }
}

const overlay = await fixtureSiteFiles();
// The empty and the one-story sites are served from fixtures, so the tests stay the same
// whatever the owner has published into data/ from the live admin.
const blank = await emptySiteFiles();
const live = await startStatic(0, undefined, { overlay: blank });
const LIVE = `http://127.0.0.1:${live.address().port}`;
const one = await startStatic(0, undefined, { overlay: await sparseSiteFiles() });
const ONE = `http://127.0.0.1:${one.address().port}`;
const fx = await startStatic(0, undefined, { overlay });
const FX = `http://127.0.0.1:${fx.address().port}`;
const mock = createMockGitHub({ owner: 'owner', repo: 'pagelark', files: await repoFiles(undefined, blank) });
const MOCK = `http://127.0.0.1:${await mock.listen(0)}`;
const browser = await launch();
const errors = [];
const phoneOpts = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ru-RU', deviceScaleFactor: 2, reducedMotion: 'reduce' };

try {
  /* ================= live site: empty catalog ================= */
  const empty = await browser.newContext(phoneOpts);
  const e = await empty.newPage();
  e.on('pageerror', (err) => errors.push('empty reader: ' + err.message));

  await step('empty site: home is an onboarding screen, light by default, tab bar, no admin link', async () => {
    await e.goto(LIVE + '/');
    await e.waitForSelector('.shelf-empty');
    assert.equal(await e.locator('.shelf-empty h2').innerText(), 'Полка пока пустая');
    assert.equal(await e.locator('.card').count(), 0);
    assert.equal(await e.locator('a[href*="admin"]').count(), 0);
    assert.equal(await e.evaluate(() => document.documentElement.dataset.theme), 'light');
    assert.equal(await e.locator('#tabbar .tab').count(), 4, 'four tabs');
    assert.equal(await e.locator('#tabbar [aria-current=page]').getAttribute('href'), '#/');
    assert.match(await e.locator('.home').innerText(), /Тестовая оплата[\s\S]*Деньги не списываются/, 'home still says payments are test-only');
  });

  await step('empty site: catalog and library say so plainly', async () => {
    await e.goto(LIVE + '/#/catalog');
    await e.waitForSelector('.catalog');
    assert.match(await e.locator('#empty').innerText(), /пока нет историй/);
    assert.equal(await e.locator('.fchips').count(), 0, 'no filters for an empty shelf');
    await e.goto(LIVE + '/#/library');
    await e.waitForSelector('.library .empty');
    assert.equal(await e.locator('.library .empty .btn').count(), 0, 'no "choose a story" button when there is none');
    await e.goto(LIVE + '/#/s/no-such-story');
    await e.waitForSelector('.empty-page');
  });
  await empty.close();


  const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  const a = await desk.newPage();
  a.on('pageerror', (err) => errors.push('admin: ' + err.message));
  a.on('dialog', (d) => d.accept());

  await step('admin works from empty: no stories, "load from site" reports an empty site', async () => {
    await a.goto(LIVE + '/admin/');
    await a.waitForSelector('.aempty');
    assert.equal(await a.locator('.sitem').count(), 0);
    await a.click('[data-act=load-site]');
    await a.waitForFunction(() => /нет опубликованных историй/.test(document.getElementById('toast').textContent));
    assert.equal(await a.locator('.sitem').count(), 0);
  });

  await step('creates a story with details, type and the Popular flag', async () => {
    await a.click('.aside [data-act=new]');
    await a.fill('[data-field=title]', 'The Night Train Letters');
    assert.equal(await a.inputValue('[data-field=slug]'), 'the-night-train-letters');
    await a.selectOption('[data-field=lang]', 'en');
    await a.selectOption('[data-field=genre]', 'drama');
    await a.selectOption('[data-field=type]', 'novella');
    await a.check('[data-field=featured]');
    await a.fill('[data-field=description]', 'A conductor keeps the letters nobody collects.');
    await a.fill('[data-field=price]', '15');
    const s = await a.evaluate(() => window.__pagelarkAdmin.state.stories[0]);
    assert.equal(s.type, 'novella');
    assert.equal(s.featured, true);
    assert.ok(s.createdAt > 0);
  });

  await step('adds three pages with formatting and an image, moves the paywall to after page 1', async () => {
    await a.click('[data-tab=pages]');
    await a.fill('#ptext', 'The train left at nine.\n\n— Tickets, please.');
    await a.click('[data-fmt=italic]');
    await a.click('[data-act=page-add]');
    await a.fill('#ptext', 'Page two, **behind the lock**.');
    // a real PNG made by the browser itself
    const png = await a.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } });
    await a.setInputFiles('input[data-upload=page]', { name: 'art.png', mimeType: 'image/png', buffer: png });
    await a.waitForSelector('.aimage-thumb');
    await a.click('[data-act=page-add]');
    await a.fill('#ptext', 'Page three. The end.');
    await a.click('[data-act=paywall-here]'); // on page 3: free pages 1-2
    await a.waitForFunction(() => window.__pagelarkAdmin.state.stories.find((x) => x.slug === 'the-night-train-letters').freeUntil === 2);
    await a.click('[data-page="1"]');
    await a.click('[data-act=paywall-here]'); // back to: only page 1 free
    await a.waitForSelector('.aribbon');
    assert.equal(await a.locator('.apage').count(), 3);
    const s = await a.evaluate(() => window.__pagelarkAdmin.state.stories.find((x) => x.slug === 'the-night-train-letters'));
    assert.equal(s.freeUntil, 1);
    assert.match(s.pages[1].image, /^media\/[a-z0-9]+\.(webp|jpg)$/);
  });

  await step('reorders pages and the live preview shows the edited page', async () => {
    await a.click('[data-page="2"]');
    await a.click('[data-act=page-up]');
    await a.click('[data-act=page-down]');
    const frame = a.frameLocator('#preview');
    await frame.locator('.prose').filter({ hasText: 'Page three' }).waitFor({ timeout: 5000 });
  });

  await step('marks it published', async () => {
    await a.click('.aseg label:has(input[value=published])');
    await a.evaluate(() => window.__pagelarkAdmin.flush());
  });

  await step('publishes to the mock GitHub in one commit, with type, featured and dates', async () => {
    await a.click('[data-act=view-publish]');
    await a.fill('[name=owner]', 'owner');
    await a.fill('[name=repo]', 'pagelark');
    await a.fill('[name=branch]', 'main');
    await a.fill('[name=token]', 'local-test-token');
    await a.evaluate(() => { document.querySelector('.aadv').open = true; });
    await a.fill('[name=apiBase]', MOCK);
    await a.click('[data-act=pub-check]');
    await a.waitForSelector('.adiff');
    const diff = await a.locator('.adiff').innerText();
    assert.match(diff, /data\/stories\/the-night-train-letters\.json/);
    assert.match(diff, /data\/catalog\.json/);
    assert.equal(await a.locator('.adiff li').count(), 3, 'catalog + story + image');
    await a.click('[data-act=pub-go]');
    await a.waitForSelector('.adone', { timeout: 10000 });
    assert.equal(mock.history.length, 1);
    const c = mock.history[0];
    assert.deepEqual(c.changed.filter((p) => p.startsWith('data/')).sort(), ['data/catalog.json', 'data/stories/the-night-train-letters.json']);
    assert.equal(c.changed.filter((p) => p.startsWith('media/')).length, 1);
    const cat = await (await fetch(`${MOCK}/__mock/file?path=data/catalog.json`)).json();
    assert.deepEqual(cat.stories.map((s) => s.slug), ['the-night-train-letters']);
    assert.equal(cat.stories[0].type, 'novella');
    assert.equal(cat.stories[0].featured, true);
    assert.ok(cat.stories[0].createdAt > 0);
    const story = await (await fetch(`${MOCK}/__mock/file?path=data/stories/the-night-train-letters.json`)).json();
    assert.equal(story.freeUntil, 1);
    assert.equal(story.pages.length, 3);
    assert.match(story.pages[0].text, /Tickets/);
    assert.match(await a.locator('.apub-result').innerText(), /owner\.github\.io\/pagelark/);
  });

  await step('a second check finds nothing to publish', async () => {
    await a.click('[data-act=pub-check]');
    await a.waitForFunction(() => /Публиковать нечего/.test(document.querySelector('.apub-result').textContent));
    assert.equal(mock.history.length, 1);
  });

  await step('unpublishing deletes the story files in the next commit', async () => {
    await a.click('.sitem:has-text("The Night Train Letters")');
    await a.click('.aseg label:has(input[value=draft])');
    await a.evaluate(() => window.__pagelarkAdmin.flush());
    await a.click('[data-act=view-publish]');
    await a.click('[data-act=pub-check]');
    await a.waitForSelector('.adiff-delete');
    await a.click('[data-act=pub-go]');
    await a.waitForSelector('.adone');
    assert.equal(mock.history.length, 2);
    assert.ok(mock.history[1].deleted.includes('data/stories/the-night-train-letters.json'));
  });

  await step('a wrong token gets a plain error', async () => {
    await a.fill('[name=token]', 'bad');
    await a.click('[data-act=pub-check]');
    await a.waitForFunction(() => /не принял токен/.test(document.querySelector('.apub-result').textContent));
  });
  await desk.close();

  /* ================= one story: the shape the site is in now ================= */
  const solo = await browser.newContext(phoneOpts);
  const o = await solo.newPage();
  o.on('pageerror', (err) => errors.push('one story: ' + err.message));

  await step('one story: the home page shows it as one big slide, no rows of one card', async () => {
    await o.goto(ONE + '/');
    await o.waitForSelector('.slide');
    assert.equal(await o.locator('.slide').count(), 1);
    assert.equal(await o.locator('.dots').count(), 0, 'no page dots for a single slide');
    assert.equal(await o.locator('.row .card').count(), 0, 'no shelf row for a single story');
    assert.match(await o.locator('.slide').innerText(), /2 стр\. бесплатно/);
    assert.match(await o.locator('.slide-go').innerText(), /Читать/);
  });

  await step('a story with no cover gets a drawn placeholder, not a blank box', async () => {
    assert.equal(await o.locator('.slide .cover-blank').count(), 1);
    assert.equal(await o.locator('.cover-ini').first().innerText(), 'СВ');
    await o.goto(ONE + '/#/catalog');
    await o.waitForSelector('#grid .card');
    assert.equal(await o.locator('#grid .cover-blank').count(), 1);
  });

  await step('one story: nothing overflows at 360, long title included', async () => {
    const narrow = await browser.newContext({ ...phoneOpts, viewport: { width: 360, height: 780 } });
    const n = await narrow.newPage();
    n.on('pageerror', (err) => errors.push('one story 360: ' + err.message));
    for (const [hash, sel] of [['/', '.slide'], ['/#/catalog', '#grid .card'], ['/#/s/sorok-vosmaya-zima', '.hero'], ['/#/r/sorok-vosmaya-zima/1', '.rpage'], ['/#/plans', '.plan-grid']]) {
      await n.goto(ONE + hash);
      await n.waitForSelector(sel);
      const over = await n.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - 360);
      assert.ok(over <= 1, `${hash} overflows by ${over}px`);
    }
    await narrow.close();
  });
  await solo.close();


  /* ---- the workshop on that one story: readiness, empty pages, panes ---- */
  const oneAdmin = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU' });
  const oa = await oneAdmin.newPage();
  oa.on('pageerror', (err) => errors.push('one story admin: ' + err.message));

  await step('the editor says what the story is still missing', async () => {
    await oa.goto(ONE + '/admin/');
    await oa.waitForSelector('.aready');
    // title, author, description and status are filled in; the cover and one empty page are not
    assert.equal(await oa.locator('.aready-list li.is-todo').count(), 2);
    assert.match(await oa.locator('.aready-gauge').innerText(), /4 из 6/);
    assert.match(await oa.locator('.aready').innerText(), /1 пустая страница/);
    assert.match(await oa.locator('.aready').innerText(), /Платная часть начнётся со страницы 3/);
  });

  await step('the readiness list jumps to the first empty page, which is flagged in the list', async () => {
    await oa.click('[data-go=pages]');
    await oa.waitForSelector('.apage');
    assert.equal(await oa.locator('.apage.is-empty').count(), 1);
    assert.equal(await oa.locator('.apage.is-on').getAttribute('data-page'), '2', 'jumped to the empty page');
    assert.match(await oa.locator('.aempties').innerText(), /1 пустая страница/);
    assert.equal(await oa.inputValue('#ptext'), '');
  });

  await step('publishing names the story and warns about the empty page without blocking', async () => {
    await oa.click('[data-act=view-publish]');
    await oa.waitForSelector('.awhich');
    assert.match(await oa.locator('.awhich').innerText(), /Сорок восьмая зима/);
    assert.match(await oa.locator('.awhich').innerText(), /5 страниц/);
    assert.match(await oa.locator('.awarn').innerText(), /1 пустая страница/);
    assert.equal(await oa.locator('[data-act=pub-check]').isDisabled(), false, 'an empty page never blocks');
  });
  await oneAdmin.close();

  /* ---- splitting the owner's flat story into chapters keeps its paid boundary ---- */
  const splitCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ru-RU' });
  const sp = await splitCtx.newPage();
  sp.on('pageerror', (err) => errors.push('split admin: ' + err.message));
  sp.on('dialog', (d) => d.accept());

  await step('a story with no chapters shows one chapter holding all its pages', async () => {
    await sp.goto(ONE + '/admin/');
    await sp.waitForSelector('.aready');
    assert.match(await sp.locator('.aready').innerText(), /Одна глава, без названия/);
    await sp.click('[data-tab=pages]');
    await sp.waitForSelector('.ach');
    assert.equal(await sp.locator('.ach').count(), 1);
    assert.match(await sp.locator('.ach').innerText(), /Все страницы[\s\S]*5 страниц/);
    assert.equal(await sp.locator('.apage').count(), 5, 'the page list is still right there');
    assert.equal(await sp.locator('.aribbon').count(), 1, 'and the paid boundary is still a ribbon');
    assert.equal(await sp.locator('.achead').count(), 0, 'no chapter settings for a story without chapters');
  });

  await step('splitting it makes two chapters: the free pages and the paid ones', async () => {
    await sp.click('[data-act=ch-split]');
    await sp.waitForSelector('.achead');
    assert.equal(await sp.locator('.ach').count(), 2);
    const st = await sp.evaluate(() => window.__pagelarkAdmin.state.stories[0]);
    assert.equal(st.chapters.length, 2);
    assert.deepEqual(st.chapters.map((c) => [c.free, c.price, c.pages.length]), [[true, 0, 2], [false, 29, 3]]);
    assert.equal('pages' in st, false, 'the flat list is gone, its pages are in the chapters');
  });

  await step('chapters can be named, priced, added and reordered, and pages move between them', async () => {
    await sp.fill('[data-chfield=title]', 'Снег');
    await sp.waitForFunction(() => /Снег/.test(document.querySelector('.ach-title').textContent));
    await sp.click('[data-act=ch-add]');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters.length === 3
      && document.querySelector('[data-chfield=title]')?.value === '');
    await sp.fill('[data-chfield=title]', 'Весна');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters[2].title === 'Весна');
    await sp.fill('[data-field=chprice]', '7');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters[2].price === 7
      && document.querySelector('.ach[data-chapter="2"]'));
    await sp.click('[data-act=ch-up]');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters[1].title === 'Весна');
    let st = await sp.evaluate(() => window.__pagelarkAdmin.state.stories[0]);
    assert.deepEqual(st.chapters.map((c) => c.title), ['Снег', 'Весна', '']);
    // move the open page out of chapter 2 and into chapter 3
    await sp.selectOption('[data-act=move-page]', '2');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters[1].pages.length === 0);
    st = await sp.evaluate(() => window.__pagelarkAdmin.state.stories[0]);
    assert.deepEqual(st.chapters.map((c) => c.pages.length), [2, 0, 4]);
    assert.equal(await sp.locator('.ach').nth(1).innerText().then((x) => /0 страниц/.test(x)), true);
  });

  await step('the money fields set which chapters are free and what a chapter costs', async () => {
    await sp.click('[data-tab=details]');
    await sp.waitForSelector('[data-field=freeChapters]');
    assert.match(await sp.locator('.aready').innerText(), /3 главы, бесплатных: 1/);
    await sp.fill('[data-field=chapterPrice]', '12');
    await sp.fill('[data-field=freeChapters]', '2');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].chapters.filter((c) => c.free).length === 2);
    const st = await sp.evaluate(() => window.__pagelarkAdmin.state.stories[0]);
    assert.deepEqual(st.chapters.map((c) => [c.free, c.price]), [[true, 0], [true, 0], [false, 12]]);
    assert.match(await sp.locator('[data-bundle]').innerText(), /Целиком: 29 звёзд|Целиком: 29/);
    await sp.selectOption('[data-field=completion]', 'complete');
    await sp.waitForFunction(() => window.__pagelarkAdmin.state.stories[0].completion === 'complete');
  });

  await step('publishing a chaptered story writes chapters into its file', async () => {
    await sp.evaluate(() => window.__pagelarkAdmin.flush());
    await sp.click('[data-act=view-publish]');
    await sp.fill('[name=owner]', 'owner');
    await sp.fill('[name=repo]', 'pagelark');
    await sp.fill('[name=branch]', 'main');
    await sp.fill('[name=token]', 'local-test-token');
    await sp.evaluate(() => { document.querySelector('.aadv').open = true; });
    await sp.fill('[name=apiBase]', MOCK);
    await sp.click('[data-act=pub-check]');
    await sp.waitForSelector('.adiff');
    await sp.click('[data-act=pub-go]');
    await sp.waitForSelector('.adone', { timeout: 10000 });
    const story = await (await fetch(`${MOCK}/__mock/file?path=data/stories/sorok-vosmaya-zima.json`)).json();
    assert.equal(story.chapters.length, 3);
    assert.deepEqual(story.chapters.map((c) => [c.title, c.free, c.price, c.pages.length]), [['Снег', true, 0, 2], ['Весна', true, 0, 0], ['', false, 12, 4]]);
    assert.equal('pages' in story, false);
    assert.equal(story.completion, 'complete');
    const cat = await (await fetch(`${MOCK}/__mock/file?path=data/catalog.json`)).json();
    assert.equal(cat.version, 2);
    assert.equal(cat.stories[0].chapterCount, 3);
    assert.equal(cat.stories[0].freeChapters, 2);
  });
  await splitCtx.close();

  await step('the workshop on a phone: one pane at a time, nothing overflows at 360', async () => {
    const mob = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
    const m = await mob.newPage();
    m.on('pageerror', (err) => errors.push('admin 360: ' + err.message));
    await m.goto(ONE + '/admin/');
    await m.waitForSelector('.ahead h1');
    assert.equal(await m.locator('.aside').isVisible(), false, 'the editor fills the screen');
    let over = await m.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `the workshop overflows by ${over}px`);
    await m.click('[data-act=to-list]');
    assert.equal(await m.locator('.aside').isVisible(), true);
    assert.equal(await m.locator('.amain').isVisible(), false);
    await m.click('.sitem');
    assert.equal(await m.locator('.amain').isVisible(), true);
    // the chapter rail and the collections view have to fit too
    await m.click('[data-tab=pages]');
    await m.waitForSelector('.ach');
    over = await m.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `the chapters tab overflows by ${over}px`);
    await m.click('[data-act=view-collections]');
    await m.waitForSelector('.acols');
    await m.click('[data-act=col-new]');
    await m.waitForSelector('.acol');
    over = await m.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `the collections view overflows by ${over}px`);
    await mob.close();
  });

  /* ================= fixture site: a full shelf ================= */
  const phone = await browser.newContext(phoneOpts);
  const r = await phone.newPage();
  r.on('pageerror', (err) => errors.push('reader: ' + err.message));

  await step('home: a cover carousel with dots, genre chips, then deduped rows', async () => {
    await r.goto(FX + '/');
    await r.waitForSelector('.slide');
    const slides = await r.locator('.slide').count();
    assert.ok(slides >= 3 && slides <= 6, `${slides} slides`);
    assert.equal(await r.locator('.dots button, .dots i, .dots span').count() > 0, true, 'page dots');
    assert.equal(await r.locator('.row-continue').count(), 0, 'nothing to continue yet');
    assert.equal(await r.locator('.gchip').count(), 4, 'four genres');
    assert.match(await r.locator('.gchip').first().innerText(), /Романтика\s*3/);
    const rows = await r.locator('.home .row h2').allInnerTexts();
    assert.equal(rows[0], 'Читать ночью', 'the first collection leads');
    assert.ok(rows.includes('Новинки'));
    const col = r.locator('.row').first();
    assert.match(await col.innerText(), /Выбор редакции/, 'the note the admin wrote');
    assert.ok(await col.locator('.card').count() >= 3);
    // A story never sits in two rows in a row.
    const slugs = await r.$$eval('.home .row', (secs) => secs.map((sec) => [...sec.querySelectorAll('.card-link')].map((a) => a.getAttribute('href'))));
    for (let i = 1; i < slugs.length; i++) for (const h of slugs[i]) assert.ok(!slugs[i - 1].includes(h), `${h} repeats in consecutive rows`);
    // The card: the cover with its badge, the title, one meta line.
    const card = r.locator('.home .row .card').filter({ hasText: 'Последний паром на Сольвику' }).first();
    assert.match(await card.innerText(), /Бесплатно 4 стр\.[\s\S]*Последний паром на Сольвику[\s\S]*Романтика/);
    await r.locator('.gchip').nth(1).evaluate((a) => a.click());
    await r.waitForFunction(() => location.hash.includes('genre=drama') && document.querySelectorAll('#grid .card').length === 3);
    assert.equal(await r.locator('#tabbar [aria-current=page]').getAttribute('href'), '#/catalog', 'the search tab is lit');
    await r.goto(FX + '/#/catalog?sort=shelf');
    await r.goto(FX + '/');
  });

  await step('catalog: 11 stories; quick chips, the filter sheet, search and sort', async () => {
    await r.click('#tabbar a[href="#/catalog"]');
    await r.waitForSelector('#grid .card');
    assert.equal(await r.locator('#grid .card').count(), 11);
    assert.match(await r.locator('#cat-count').innerText(), /11/);
    await r.click('.fchips [data-filter=genre][data-value=fantasy]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 3);
    await r.click('.fchips [data-filter=genre][data-value=""]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 11);
    await r.click('[data-act=filters]');
    await r.waitForSelector('dialog.sheet[open] .fsheet, dialog.sheet[open].fsheet');
    await r.click('dialog.sheet [data-filter=lang][data-value=uk]');
    await r.click('dialog.sheet [data-filter=type][data-value=story]');
    assert.match(await r.locator('dialog.sheet [data-act=show]').innerText(), /1/);
    await r.click('dialog.sheet [data-act=show]');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    assert.equal(await r.locator('#grid .card').count(), 1);
    assert.equal(await r.locator('#fcount').innerText(), '2');
    await r.click('[data-act=filters]');
    await r.click('dialog.sheet .freset');
    await r.click('dialog.sheet [data-act=show]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 11);
    await r.click('.fchips [data-filter=free][data-value=all]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 2);
    await r.click('.fchips [data-filter=free][data-value=all]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 11);
    await r.fill('#cat-q', 'ветер');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 1);
    await r.fill('#cat-q', 'zzzz');
    await r.waitForSelector('#empty:not([hidden])');
    await r.click('#empty [data-act=reset]');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 11);
    await r.selectOption('select[name=sort]', 'title');
    assert.match(await r.locator('#grid .card').first().innerText(), /Бабусина шафа/, 'Russian collation: Cyrillic titles first');
    await r.goto(FX + '/#/catalog?genre=mystery');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 2);
  });

  await step('story page: badges, stats, tabs, a page list locked from the paywall on', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.waitForSelector('.tp-title');
    assert.equal(await r.locator('.tp-title').innerText(), 'Последний паром на Сольвику');
    assert.match(await r.locator('.tp-eyebrow').innerText(), /Повесть/);
    assert.match(await r.locator('.stats').innerText(), /страниц\s*12[\s\S]*бесплатно\s*4[\s\S]*39/);
    assert.match(await r.locator('.facts').innerText(), /Повесть/);
    assert.equal(await r.locator('body').getAttribute('data-tabs'), 'off', 'a pushed screen hides the tab bar');
    assert.equal(await r.locator('#panel-pages').isHidden(), true);
    await r.click('#tab-pages');
    assert.equal(await r.locator('#panel-about').isHidden(), true);
    assert.equal(await r.locator('.prow').count(), 12);
    assert.equal(await r.locator('.prow.is-locked').count(), 8);
    assert.match(await r.locator('.pgate').innerText(), /Платная часть: 8 страниц[\s\S]*39/i);
    assert.equal(await r.locator('.prow.is-locked a').count(), 0, 'locked pages are not links');
    assert.match(await r.locator('.actbar').innerText(), /Купить[\s\S]*39[\s\S]*Читать/);
  });

  await step('reads the free pages as one column: the page count follows the scroll, a tap hides the bars', async () => {
    await r.click('.actbar [data-act=read]');
    await r.waitForSelector('.rpage');
    assert.match(await r.locator('.folio').innerText(), /1 из 12/);
    assert.equal(await r.locator('.rpage').count(), 4, 'the four free pages, one under another');
    assert.equal(await r.locator('.chnav').count(), 0, 'no chapter switcher in a story without chapters');
    // a tap on the text hides the bars, another brings them back
    const box = await r.locator('#pg-1 .prose').boundingBox();
    await r.mouse.click(box.x + box.width / 2, box.y + 12);
    await r.waitForFunction(() => document.querySelector('.reader').classList.contains('immersive'));
    await r.mouse.click(box.x + box.width / 2, box.y + 12);
    await r.waitForFunction(() => !document.querySelector('.reader').classList.contains('immersive'));
    await r.evaluate(() => document.getElementById('pg-4').scrollIntoView());
    await r.waitForFunction(() => /4 из 12/.test(document.querySelector('.folio').textContent));
    await r.waitForFunction(() => location.hash.endsWith('/posledniy-parom/4'));
    assert.match(await r.locator('#pg-4').innerText(), /Дом вдовы стоял над бухтой/);
  });

  await step('page 5 sits behind the paywall in the same column; a deep link cannot skip it', async () => {
    await r.evaluate(() => document.getElementById('paywall').scrollIntoView());
    await r.waitForSelector('#paywall .pw-buy');
    assert.equal(await r.locator('#pg-5').count(), 0, 'no paid page in the column');
    const pw = await r.locator('#paywall').innerText();
    assert.match(pw, /Ещё 8 страниц/);
    assert.match(pw, /Оплата в тестовом режиме/);
    assert.match(pw, /С тарифом «Читатель»/, 'the paywall points at a plan');
    assert.match(await r.locator('#paywall .pw-buy').innerText(), /тест/);
    const other = await phone.newPage();
    await other.goto(FX + '/#/r/posledniy-parom/9');
    await other.waitForSelector('#paywall');
    assert.equal(await other.locator('#pg-9').count(), 0);
    await other.close();
  });

  await step('position is remembered: the story page offers to continue, home shows it', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.waitForSelector('[data-act=read]');
    assert.match(await r.locator('[data-act=read]').innerText(), /Продолжить[\s\S]*Стр\. 4 из 12/);
    await r.goto(FX + '/#/');
    await r.waitForSelector('.row-continue');
    assert.match(await r.locator('.row-continue .cont').first().innerText(), /Последний паром[\s\S]*Стр\. 4 из 12/);
    assert.match(await r.locator('.row-continue .cont').first().getAttribute('href'), /#\/r\/posledniy-parom\/4$/);
  });

  await step('with no coins the paywall offers the test top-up, and closing it buys nothing', async () => {
    await r.goto(FX + '/#/r/posledniy-parom/5');
    await r.waitForSelector('#paywall .pw-buy');
    assert.match(await r.locator('#paywall .pw-balance').innerText(), /На счету:[\s\S]*\b0\b[\s\S]*Не хватает 39/);
    await r.click('#paywall .pw-buy');
    await r.waitForSelector('dialog.sheet[open]');
    assert.match(await r.locator('dialog.sheet').innerText(), /Тестовое пополнение/);
    assert.equal(await r.locator('dialog.sheet .pack').count(), 4);
    await r.keyboard.press('Escape');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    assert.equal(await r.evaluate(() => localStorage.getItem('pagelark:purchases')), null);
    assert.equal(await r.evaluate(() => localStorage.getItem('pagelark:wallet')), null);
    await r.waitForSelector('#paywall .pw-buy');
  });

  await step('topping up with coins buys the story and opens page 5 in place', async () => {
    await r.click('#paywall .pw-buy');
    await r.click('dialog.sheet .pack:nth-child(2)');
    await r.click('dialog.sheet [data-act=topup-go]');
    await r.waitForSelector('#pg-5', { timeout: 5000 });
    await r.waitForFunction(() => /5 из 12/.test(document.querySelector('.folio')?.textContent || ''), null, { timeout: 5000 });
    assert.match(await r.locator('#pg-5').innerText(), /Это почерк отца/);
    assert.equal(await r.locator('#paywall').count(), 0, 'the paywall is gone from the column');
    const p = JSON.parse(await r.evaluate(() => localStorage.getItem('pagelark:purchases')));
    assert.equal(p['posledniy-parom'].test, true);
    const w = JSON.parse(await r.evaluate(() => localStorage.getItem('pagelark:wallet')));
    assert.equal(w.balance, 200 - 39, 'the pack paid for the story, the rest stays in the wallet');
    assert.deepEqual(w.log.map((e) => e.delta), [-39, 200]);
  });

  await step('continues through the paid pages to the end of the story', async () => {
    assert.equal(await r.locator('.rpage').count(), 12);
    await r.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await r.waitForSelector('.theend');
    await r.waitForFunction(() => /12 из 12/.test(document.querySelector('.folio').textContent));
  });

  await step('after purchase: the page list opens, the badge says bought, the library lists it', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.click('#tab-pages');
    assert.equal(await r.locator('.prow.is-locked').count(), 0);
    assert.match(await r.locator('.pgate').innerText(), /Куплено/i);
    assert.equal(await r.locator('.actbar [data-act=buy]').count(), 0);
    await r.goto(FX + '/#/library?tab=bought');
    await r.waitForSelector('.shelf-row');
    assert.match(await r.locator('.library').innerText(), /Последний паром на Сольвику/);
    assert.match(await r.locator('.library').innerText(), /тест/);
  });

  /* ---- chapters: the structure the serial platforms are built on ---- */

  await step('a serial shows a chapter list, not a page list', async () => {
    await r.goto(FX + '/#/s/nochnoy-tramvay');
    await r.waitForSelector('.tp-title');
    assert.match(await r.locator('#tab-pages').innerText(), /Главы/);
    await r.click('#tab-pages');
    assert.equal(await r.locator('.chrow').count(), 4);
    assert.equal(await r.locator('.chrow.is-locked').count(), 3);
    assert.match(await r.locator('.chrow').first().innerText(), /1[\s\S]*Без номера[\s\S]*3 страницы/);
    assert.match(await r.locator('.chrow.is-locked').first().innerText(), /Кондуктор[\s\S]*9/);
    assert.equal(await r.locator('.pgate').count(), 1, 'one card, before the first locked chapter');
    assert.match(await r.locator('.stats').innerText(), /глав\S*\s*4/);
    assert.match(await r.locator('.tp-badges').innerText(), /В процессе/);
  });

  await step('a chapter row opens that chapter: its title on top, ‹ Глава 1 › in the bar', async () => {
    await r.locator('.chrow').first().locator('a').click();
    await r.waitForSelector('.rpage');
    assert.match(await r.locator('.folio').innerText(), /1 из 3/);
    assert.equal(await r.locator('.rpage').count(), 3, 'one chapter per column');
    assert.match(await r.locator('.rv-head').innerText(), /Глава 1 из 4[\s\S]*Без номера[\s\S]*3 страницы/i);
    assert.match(await r.locator('.chnav-cur').innerText(), /Глава 1/);
    assert.equal(await r.locator('.chnav [data-act=prev-chapter]').count(), 0, 'no chapter before the first');
  });

  await step('the chapter ends on the next one; it opens chapter 2 at its paywall', async () => {
    await r.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert.match(await r.locator('.rv-next').textContent(), /Следующая глава[\s\S]*Кондуктор[\s\S]*2 страницы[\s\S]*9/);
    await r.click('.rv-next');
    await r.waitForFunction(() => location.hash === '#/r/nochnoy-tramvay/4');
    await r.waitForSelector('#paywall .pw-buy');
    assert.match(await r.locator('.rv-head').innerText(), /Глава 2 из 4[\s\S]*Кондуктор[\s\S]*2 страницы/i);
    assert.match(await r.locator('#paywall .pw-title').innerText(), /Глава закрыта/);
    assert.match(await r.locator('#paywall').innerText(), /Глава 2 · Кондуктор/);
    assert.match(await r.locator('.chnav-cur').innerText(), /Глава 2/);
    assert.equal(await r.locator('.chnav [data-act=next-chapter]').count(), 1, 'the next chapter is still ahead');
    await r.click('.chnav-cur');
    await r.waitForSelector('dialog.sheet[open] .chrow');
    assert.equal(await r.locator('dialog.sheet .chrow').count(), 4);
    assert.match(await r.locator('dialog.sheet .chrow.is-here').innerText(), /Кондуктор[\s\S]*Читаете/);
    await r.keyboard.press('Escape');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
  });

  await step('unlocking one chapter spends coins and opens that chapter only', async () => {
    const before = await r.evaluate(() => JSON.parse(localStorage.getItem('pagelark:wallet')).balance);
    assert.match(await r.locator('#paywall .pw-balance').innerText(), new RegExp(String(before)));
    await r.click('#paywall .pw-buy');
    await r.waitForSelector('#pg-4', { timeout: 6000 });
    await r.waitForFunction(() => /1 из 2/.test(document.querySelector('.folio')?.textContent || ''), null, { timeout: 6000 });
    assert.equal(await r.locator('#paywall').count(), 0);
    const after = await r.evaluate(() => JSON.parse(localStorage.getItem('pagelark:wallet')).balance);
    assert.equal(after, before - 9);
    const u = JSON.parse(await r.evaluate(() => localStorage.getItem('pagelark:unlocks')));
    assert.deepEqual(Object.keys(u['nochnoy-tramvay']), ['fx-nochnoy-tramvay-c2']);
    await r.goto(FX + '/#/s/nochnoy-tramvay');
    await r.click('#tab-pages');
    assert.equal(await r.locator('.chrow.is-locked').count(), 2, 'the other two chapters stay locked');
    assert.match(await r.locator('.chrow').nth(1).innerText(), /Открыта/);
  });

  await step('buying the whole story from a chapter paywall opens every chapter', async () => {
    await r.goto(FX + '/#/r/nochnoy-tramvay/6');
    await r.waitForSelector('#paywall .pw-whole');
    assert.match(await r.locator('#paywall .pw-whole').innerText(), /Купить всю историю \(тест\)[\s\S]*25/);
    assert.match(await r.locator('#paywall').innerText(), /Целиком дешевле/);
    await r.click('#paywall .pw-whole');
    await r.waitForSelector('#pg-6', { timeout: 6000 });
    await r.waitForFunction(() => /1 из 2/.test(document.querySelector('.folio')?.textContent || ''), null, { timeout: 6000 });
    await r.goto(FX + '/#/s/nochnoy-tramvay');
    await r.click('#tab-pages');
    assert.equal(await r.locator('.chrow.is-locked').count(), 0);
    assert.equal(await r.locator('.pgate').count(), 0);
  });

  await step('the wallet shows the balance, every coin that moved, and tops up', async () => {
    await r.goto(FX + '/#/library?tab=wallet');
    await r.waitForFunction(() => location.hash === '#/wallet', null, { timeout: 4000 });
    await r.waitForSelector('.wal-card');
    const balance = await r.evaluate(() => JSON.parse(localStorage.getItem('pagelark:wallet')).balance);
    assert.match(await r.locator('.wal-num').innerText(), new RegExp(String(balance)));
    assert.equal(await r.locator('.wal-row').count(), 4, 'top-up, story, chapter, story');
    assert.match(await r.locator('.wal-row').first().innerText(), /Ночной трамвай[\s\S]*25/);
    assert.match(await r.locator('.wal-card').innerText(), /Оплата в тестовом режиме/);
    await r.click('.wallet .pack:first-child');
    await r.click('[data-act=wallet-go]');
    await r.waitForFunction((b) => JSON.parse(localStorage.getItem('pagelark:wallet')).balance === b + 60, balance);
    await r.waitForFunction((b) => document.querySelector('.wal-num').textContent.includes(String(b + 60)), balance);
  });

  await step('the profile tab shows the balance and tops up through the sheet', async () => {
    await r.goto(FX + '/#/profile');
    await r.waitForSelector('.profile-card');
    const balance = await r.evaluate(() => JSON.parse(localStorage.getItem('pagelark:wallet')).balance);
    assert.match(await r.locator('.profile-card').innerText(), new RegExp(String(balance)));
    await r.click('#app [data-act=topup]');
    await r.click('dialog.sheet .pack:first-child');
    await r.click('dialog.sheet [data-act=topup-go]');
    await r.waitForFunction((b) => JSON.parse(localStorage.getItem('pagelark:wallet')).balance === b + 60, balance);
  });

  await step('plans: yearly billing, a checkout, coins at once, a top-up bonus, a cancel that waits', async () => {
    await r.goto(FX + '/#/plans');
    await r.waitForSelector('.plan-grid');
    assert.equal(await r.locator('.plan').count(), 4);
    assert.match(await r.locator('.plan.is-popular').innerText(), /Запойный[\s\S]*Популярный[\s\S]*650[\s\S]*6,99/);
    assert.match(await r.locator('.plan-reader').innerText(), /0,99[\s\S]*первый месяц/, 'the intro price for a first plan');
    await r.click('.billing label:has(input[value=year]) > span');
    await r.waitForFunction(() => /5,83/.test(document.querySelector('.plan-avid').textContent));
    assert.match(await r.locator('.plan-avid').innerText(), /69,90\s\$ раз в год/);
    await r.click('.billing label:has(input[value=month]) > span');
    await r.waitForFunction(() => /6,99/.test(document.querySelector('.plan-avid .plan-amt').textContent));
    const before = await r.evaluate(() => JSON.parse(localStorage.getItem('pagelark:wallet')).balance);
    await r.click('.plan-avid .plan-cta');
    await r.waitForSelector('dialog.checkout-sheet[open]');
    assert.match(await r.locator('dialog.checkout-sheet').innerText(), /6,99[\s\S]*Сразу на счёт[\s\S]*650[\s\S]*Оплата в тестовом режиме/);
    await r.keyboard.press('Escape');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    assert.equal(await r.evaluate(() => localStorage.getItem('pagelark:plan')), null, 'closing the checkout takes no plan');
    await r.click('.plan-avid .plan-cta');
    await r.click('dialog.checkout-sheet [data-act=plan-go]');
    await r.waitForFunction((b) => JSON.parse(localStorage.getItem('pagelark:wallet')).balance === b + 650, before);
    await r.waitForSelector('.plan-avid.is-current');
    assert.match(await r.locator('.plan-status').innerText(), /Ваш тариф: «Запойный»[\s\S]*Следующие 650 монет/);
    assert.match(await r.locator('#tabbar .side-plan').evaluate((a) => a.textContent), /Запойный/);
    await r.goto(FX + '/#/wallet');
    await r.waitForSelector('.wallet .pack');
    assert.match(await r.locator('.wallet .pack:first-child').innerText(), /60[\s\S]*\+12/, 'the plan bonus shows on the pack');
    await r.click('.wallet .pack:first-child');
    await r.click('[data-act=wallet-go]');
    await r.waitForFunction((b) => JSON.parse(localStorage.getItem('pagelark:wallet')).balance === b + 650 + 72, before);
    assert.match(await r.locator('.wal-row').first().innerText(), /бонус \+12/);
    await r.goto(FX + '/#/plans');
    await r.click('.plan-status [data-plan=free]');
    await r.click('dialog.sheet [data-act=plan-later]');
    await r.waitForFunction(() => /Отменён: действует до/.test(document.querySelector('.plan-status')?.textContent || ''));
    assert.equal(JSON.parse(await r.evaluate(() => localStorage.getItem('pagelark:plan'))).plan, 'avid', 'still on it until the period ends');
  });
  await step('the library splits into «Читаю», «Прочитано» and «Куплено»', async () => {
    await r.goto(FX + '/#/library');
    await r.waitForSelector('.libtab');
    // one story still open, one read to its last page, two paid for
    assert.deepEqual((await r.locator('.libtab').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()), ['Читаю 1', 'Прочитано 1', 'Куплено 2']);
    assert.equal(await r.locator('.shelf-row').count(), 1);
    assert.match(await r.locator('.shelf-row').innerText(), /Ночной трамвай/);
    await r.click('.libtab:nth-child(2)');
    await r.waitForFunction(() => document.querySelector('.shelf-row')?.textContent.includes('Дочитано'));
    assert.match(await r.locator('.shelf-row').innerText(), /Последний паром/);
    await r.click('.libtab:nth-child(3)');
    await r.waitForFunction(() => document.querySelectorAll('.shelf-row').length === 2);
    assert.match(await r.locator('.library').innerText(), /Сбросить тестовые покупки/);
  });

  await step('a story read to its last page moves to «Прочитано», and an untouched one is nowhere', async () => {
    await r.goto(FX + '/#/r/babusyna-shafa/5');
    await r.waitForSelector('.rpage');
    await r.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await r.waitForFunction(() => /5 из 5/.test(document.querySelector('.folio').textContent));
    await r.goto(FX + '/#/library?tab=read');
    await r.waitForFunction(() => document.querySelectorAll('.shelf-row').length === 2);
    assert.match(await r.locator('.library').innerText(), /Бабусина шафа/);
    assert.equal(await r.locator('.library').innerText().then((x) => /Кофе на двоих/.test(x)), false);
  });

  await step('«Похожие истории» come from shared genre and tags', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.waitForSelector('.row-similar');
    const titles = await r.locator('.row-similar .card-title').allInnerTexts();
    assert.ok(titles.length >= 1 && titles.length <= 8);
    assert.equal(titles.includes('Последний паром на Сольвику'), false, 'never itself');
  });

  await step('the catalog filters by story status, and complete stories say so', async () => {
    await r.goto(FX + '/#/catalog?completion=complete');
    await r.waitForSelector('#grid .card');
    assert.equal(await r.locator('#grid .card').count(), 2);
    assert.equal(await r.locator('#grid .cchip-done').count(), 2);
    assert.equal(await r.locator('#fcount').innerText(), '1');
    assert.equal(await r.locator('.fchips [data-filter=completion]').getAttribute('aria-pressed'), 'true');
    await r.goto(FX + '/#/catalog?completion=ongoing');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 9);
  });

  await step('the reader counts pages within the chapter and shows only the open ones', async () => {
    await r.goto(FX + '/#/r/vetrenaya-ulitsa/2');
    await r.waitForSelector('.rpage');
    // 13 pages, 5 free: the column holds those five, then the paywall.
    await r.waitForFunction(() => /2 из 13/.test(document.querySelector('.folio').textContent));
    assert.equal(await r.locator('.rpage').count(), 5);
    assert.equal(await r.locator('#paywall').count(), 1);
  });

  await step('reading settings: theme and text size, from the Aa sheet', async () => {
    await r.click('.rbar [data-act=settings]');
    await r.waitForSelector('dialog.sheet[open]');
    await r.click('dialog.sheet label:has(input[value=sepia])');
    await r.waitForFunction(() => document.documentElement.dataset.theme === 'sepia');
    const before = await r.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--read-size'));
    await r.click('dialog.sheet [data-font="1"]');
    await r.waitForFunction((b) => getComputedStyle(document.documentElement).getPropertyValue('--read-size') !== b, before);
    await r.click('dialog.sheet label:has(input[value=dark])');
    await r.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await r.click('dialog.sheet label:has(input[value=sans])');
    await r.waitForFunction(() => document.documentElement.dataset.face === 'sans');
    await r.click('dialog.sheet label:has(input[value=serif])');
    await r.waitForFunction(() => document.documentElement.dataset.face === 'serif');
    await r.keyboard.press('Escape');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
  });

  await step('nothing overflows sideways at 360', async () => {
    const narrow = await browser.newContext({ ...phoneOpts, viewport: { width: 360, height: 780 }, locale: 'uk-UA' });
    const n = await narrow.newPage();
    n.on('pageerror', (err) => errors.push('360: ' + err.message));
    // Against the device width itself: on a mobile viewport the layout viewport grows to
    // fit wide content, so clientWidth would grow with the overflow and hide it.
    const over = () => n.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - 360);
    for (const [hash, sel] of [
      ['/', '.row'], ['/#/catalog', '#grid .card'], ['/#/s/posledniy-parom', '.hero'],
      ['/#/library', '.library'], ['/#/wallet', '.wal-card'], ['/#/profile', '.profile-card'],
      ['/#/s/nochnoy-tramvay', '.hero'], ['/#/r/nochnoy-tramvay/4', '.pw-sheet'], ['/#/plans', '.plan-grid'],
    ]) {
      await n.goto(FX + hash);
      await n.waitForSelector(sel);
      const x = await over();
      assert.ok(x <= 1, `${hash} overflows by ${x}px`);
    }
    await n.goto(FX + '/#/s/nochnoy-tramvay');
    await n.click('#tab-pages');
    await n.waitForSelector('.chrow');
    const x = await over();
    assert.ok(x <= 1, `the chapter list overflows by ${x}px`);
    await narrow.close();
  });

  await step('desktop: a top bar instead of the tab bar, and search leads to matches', async () => {
    const wide = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU', reducedMotion: 'reduce' });
    const w = await wide.newPage();
    w.on('pageerror', (err) => errors.push('desktop: ' + err.message));
    await w.goto(FX + '/');
    await w.waitForSelector('.row');
    const bar = await w.locator('#tabbar').boundingBox();
    assert.ok(bar.y === 0 && bar.width === 1280 && bar.height < 90, 'the tab bar is a top bar');
    assert.equal(await w.locator('#tabbar .nav-link[href="#/plans"]').isVisible(), true, 'with Plans in it');
    await w.click('#tabbar a[href="#/catalog"]');
    await w.fill('#cat-q', 'lighthouse');
    await w.waitForFunction(() => document.querySelectorAll('#grid .card').length === 1);
    await w.goto(FX + '/#/s/posledniy-parom');
    await w.waitForSelector('.actbar [data-act=read]');
    assert.equal(await w.locator('.actbar [data-act=read]').isVisible(), true, 'the story actions sit in the header');
    await wide.close();
  });

  await step('interface switches to Ukrainian and English, and the theme to light, from the profile', async () => {
    await r.goto(FX + '/#/profile');
    await r.waitForSelector('.profile-card');
    await r.click('#app [data-act=prefs] >> nth=0');
    await r.click('dialog .prefs-pop label:has(input[value=uk]), dialog.prefs-pop label:has(input[value=uk])');
    await r.waitForFunction(() => document.querySelector('#tabbar a[href="#/profile"]')?.textContent.includes('Профіль'));
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    await r.goto(FX + '/');
    await r.waitForFunction(() => document.querySelector('#h-genres')?.textContent === 'Жанри');
    await r.goto(FX + '/#/profile');
    await r.waitForSelector('.profile-card');
    await r.click('#app [data-act=prefs] >> nth=0');
    await r.click('dialog label:has(input[value=en])');
    await r.waitForFunction(() => document.querySelector('#tabbar a[href="#/profile"]')?.textContent.includes('Profile'));
    assert.equal(await r.evaluate(() => document.documentElement.lang), 'en');
    await r.waitForSelector('dialog.sheet', { state: 'detached' }); // a new language closes the sheet
    await r.click('#app [data-act=prefs] >> nth=0');
    await r.click('dialog label:has(input[value=light]) > span');
    await r.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    // the status bar takes the screen's own light background (grouped grey on the profile)
    assert.match(await r.evaluate(() => document.querySelector('meta[name=theme-color]').content), /^#fdfcfc$/);
  });
  await phone.close();


  const desk2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  const a2 = await desk2.newPage();
  a2.on('pageerror', (err) => errors.push('admin (fixtures): ' + err.message));
  a2.on('dialog', (d) => d.accept());
  await step('admin loads the published stories, with type and featured, on first open', async () => {
    await a2.goto(FX + '/admin/');
    await a2.waitForSelector('.sitem');
    assert.equal(await a2.locator('.sitem').count(), 11);
    assert.equal(await a2.inputValue('[data-field=type]'), 'novella');
    assert.equal(await a2.isChecked('[data-field=featured]'), true);
  });

  await step('a published serial comes back with its chapters, titles and prices', async () => {
    await a2.click('.sitem:has-text("Ночной трамвай")');
    await a2.click('[data-tab=pages]');
    await a2.waitForSelector('.ach');
    assert.equal(await a2.locator('.ach').count(), 4);
    assert.match(await a2.locator('.ach').first().innerText(), /Без номера[\s\S]*Бесплатная/);
    assert.match(await a2.locator('.ach').nth(1).innerText(), /Кондуктор[\s\S]*Платная/);
    assert.equal(await a2.inputValue('[data-chfield=title]'), 'Без номера');
    await a2.click('.ach[data-chapter="1"]');
    await a2.waitForFunction(() => document.querySelector('[data-chfield=title]').value === 'Кондуктор');
    assert.equal(await a2.inputValue('[data-field=chprice]'), '9');
    assert.equal(await a2.locator('.apage').count(), 2, 'the pages of the open chapter only');
  });

  await step('the preview shows that chapter\u2019s own paywall when asked', async () => {
    await a2.click('[data-act=preview-toggle]');
    const frame = a2.frameLocator('#preview');
    await frame.locator('#paywall').waitFor({ timeout: 6000 });
    assert.match(await frame.locator('.pw-title').innerText(), /Глава закрыта/);
    assert.match(await frame.locator('#paywall').innerText(), /Кондуктор/);
    await a2.click('[data-act=preview-toggle]');
    await frame.locator('.rpage').first().waitFor({ timeout: 6000 });
  });

  await step('collections: the ones on the site come back, and a new one can be built', async () => {
    await a2.click('[data-act=view-collections]');
    await a2.waitForSelector('.acol');
    assert.equal(await a2.locator('.acol').count(), 2);
    assert.equal(await a2.inputValue('.acol:first-child [data-colfield=title]'), 'Читать ночью');
    assert.equal(await a2.locator('.acol:first-child .acol-row').count(), 4);
    await a2.click('.acol:first-child .acol-row:first-child [data-act=col-down]');
    await a2.waitForFunction(() => window.__pagelarkAdmin.state.collections[0].slugs[0] === 'gorod-bez-teney');
    await a2.click('.acol:first-child .acol-row:first-child [data-act=col-remove]');
    await a2.waitForFunction(() => window.__pagelarkAdmin.state.collections[0].slugs.length === 3);
    await a2.click('[data-act=col-new]');
    await a2.waitForFunction(() => window.__pagelarkAdmin.state.collections.length === 3);
    await a2.fill('.acol:last-child [data-colfield=title]', 'Короткое на вечер');
    await a2.fill('.acol:last-child [data-colfield=note]', 'По одной истории за раз');
    await a2.selectOption('.acol:last-child [data-act=col-add]', 'kofe-na-dvoikh');
    await a2.waitForFunction(() => window.__pagelarkAdmin.state.collections[2].slugs.length === 1);
    assert.equal(await a2.locator('.acol:last-child .acol-row').count(), 1);
    await a2.evaluate(() => window.__pagelarkAdmin.flushCols());
  });

  await step('the publish list names the collections that will show on the home page', async () => {
    await a2.click('[data-act=view-publish]');
    await a2.waitForSelector('.apub-cols');
    assert.match(await a2.locator('.apub-cols').innerText(), /Подборки на главной: 3[\s\S]*Короткое на вечер/);
  });
  await desk2.close();

  assert.deepEqual(errors, [], 'no page errors');
  passed++;
  results.push('  ok   no uncaught page errors');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await mock.close();
  live.close();
  one.close();
  fx.close();
  console.log(results.join('\n'));
  console.log(`\n${passed} e2e checks passed${process.exitCode ? ', 1 failed' : ''}`);
  if (errors.length) console.log('page errors:', errors);
}
