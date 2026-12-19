// End-to-end run in a real browser (Chromium via playwright-core), against two sites:
//   live:     the real files, as shipped: an empty catalog
//             reader shows the empty shelf; admin starts empty, "load from site" says so,
//             then creates a story with type and featured, and publishes it to the mock GitHub
//   fixtures: the same code with the test library from tests/fixtures served in data/ and media/
//             reader: shelves, catalog filters, title page, free pages, paywall, test purchase,
//             library, languages; admin loads the published stories on first open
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
const phoneOpts = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ru-RU', deviceScaleFactor: 2 };

try {
  /* ================= live site: empty catalog ================= */
  const empty = await browser.newContext(phoneOpts);
  const e = await empty.newPage();
  e.on('pageerror', (err) => errors.push('empty reader: ' + err.message));

  await step('empty site: home shows the empty shelf, dark by default, no admin link', async () => {
    await e.goto(LIVE + '/');
    await e.waitForSelector('.shelf-empty');
    assert.equal(await e.locator('.shelf-empty h1').innerText(), 'Полка пока пустая');
    assert.equal(await e.locator('.card').count(), 0);
    assert.equal(await e.locator('a[href*="admin"]').count(), 0);
    assert.equal(await e.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.match(await e.locator('.foot').innerText(), /Оплата в тестовом режиме/);
  });

  await step('empty site: catalog and library say so plainly', async () => {
    await e.goto(LIVE + '/#/catalog');
    await e.waitForSelector('.catalog');
    assert.match(await e.locator('#empty').innerText(), /пока нет историй/);
    assert.equal(await e.locator('.fpanel').count(), 0, 'no filters for an empty shelf');
    await e.goto(LIVE + '/#/library');
    await e.waitForSelector('.library .empty');
    assert.equal(await e.locator('.library .btn').count(), 0, 'no "choose a story" button when there is none');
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

  await step('one story: the home page shows it whole instead of a strip of one card', async () => {
    await o.goto(ONE + '/');
    await o.waitForSelector('.debut-item');
    assert.equal(await o.locator('.debut-item').count(), 1);
    assert.equal(await o.locator('.strip').count(), 0, 'no shelf strip for a single story');
    assert.match(await o.locator('.debut-item').innerText(), /2 бесплатно/);
    assert.match(await o.locator('.debut-act .btn-accent').innerText(), /Читать/);
  });

  await step('a story with no cover gets a drawn placeholder, not a blank box', async () => {
    assert.equal(await o.locator('.debut-cover .cover-blank').count(), 1);
    assert.equal(await o.locator('.cover-ini').first().innerText(), 'СВ');
    await o.goto(ONE + '/#/catalog');
    await o.waitForSelector('#grid .card');
    assert.equal(await o.locator('#grid .cover-blank').count(), 1);
  });

  await step('one story: nothing overflows at 360, long title included', async () => {
    const narrow = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
    const n = await narrow.newPage();
    n.on('pageerror', (err) => errors.push('one story 360: ' + err.message));
    for (const [hash, sel] of [['/', '.debut-item'], ['/#/catalog', '#grid .card'], ['/#/s/sorok-vosmaya-zima', '.tp-deal'], ['/#/r/sorok-vosmaya-zima/1', '.leaf']]) {
      await n.goto(ONE + hash);
      await n.waitForSelector(sel);
      const over = await n.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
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

  await step('the workshop on a phone: one pane at a time, nothing overflows at 360', async () => {
    const mob = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: 'ru-RU' });
    const m = await mob.newPage();
    m.on('pageerror', (err) => errors.push('admin 360: ' + err.message));
    await m.goto(ONE + '/admin/');
    await m.waitForSelector('.ahead h1');
    assert.equal(await m.locator('.aside').isVisible(), false, 'the editor fills the screen');
    const over = await m.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, `the workshop overflows by ${over}px`);
    await m.click('[data-act=to-list]');
    assert.equal(await m.locator('.aside').isVisible(), true);
    assert.equal(await m.locator('.amain').isVisible(), false);
    await m.click('.sitem');
    assert.equal(await m.locator('.amain').isVisible(), true);
    await mob.close();
  });

  /* ================= fixture site: a full shelf ================= */
  const phone = await browser.newContext(phoneOpts);
  const r = await phone.newPage();
  r.on('pageerror', (err) => errors.push('reader: ' + err.message));

  await step('home: shelves built from admin fields (Popular, New, Updated, genres)', async () => {
    await r.goto(FX + '/');
    await r.waitForSelector('.row');
    const rows = await r.locator('.row h2').allInnerTexts();
    assert.deepEqual(rows.slice(0, 3), ['Популярное', 'Новинки', 'Обновлённые']);
    assert.ok(rows.includes('Романтика'));
    assert.equal(await r.locator('.row-popular .card').count(), 6, 'six stories are marked featured');
    assert.match(await r.locator('.row-new .card').first().innerText(), /Кофе на двоих/, 'newest first');
    assert.match(await r.locator('.row-popular .card').first().innerText(), /Повесть[\s\S]*4 бесплатно[\s\S]*Последний паром на Сольвику/);
  });

  await step('catalog: 11 stories; filters by genre, type, language, free pages and search; sort', async () => {
    await r.click('.top-catalog');
    await r.waitForSelector('#grid .card');
    assert.equal(await r.locator('#grid .card').count(), 11);
    await r.click('.fbox > summary');
    await r.click('.chip[data-filter=lang][data-value=uk]');
    assert.equal(await r.locator('#grid .card').count(), 3);
    await r.click('.chip[data-filter=type][data-value=story]');
    assert.equal(await r.locator('#grid .card').count(), 1);
    assert.equal(await r.locator('#fcount').innerText(), '2');
    await r.click('.freset');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 11);
    await r.click('.fbox > summary');
    await r.click('.chip[data-filter=free][data-value=all]');
    assert.equal(await r.locator('#grid .card').count(), 2);
    await r.click('.chip[data-filter=free][data-value=""]');
    await r.fill('#cat-q', 'ветер');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 1);
    await r.fill('#cat-q', '');
    await r.selectOption('select[name=sort]', 'title');
    assert.match(await r.locator('#grid .card').first().innerText(), /Бабусина шафа/, 'Russian collation: Cyrillic titles first');
    await r.goto(FX + '/#/catalog?genre=mystery');
    await r.waitForFunction(() => document.querySelectorAll('#grid .card').length === 2);
  });

  await step('title page: badges, tabs, pages list with locks from the paywall on', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.waitForSelector('.tp-title');
    assert.equal(await r.locator('.tp-title').innerText(), 'Последний паром на Сольвику');
    assert.match(await r.locator('.tp-badges').innerText(), /Повесть/);
    assert.match(await r.locator('.facts').innerText(), /12 страниц/);
    assert.equal(await r.locator('#panel-pages').isHidden(), true);
    await r.click('#tab-pages');
    assert.equal(await r.locator('#panel-about').isHidden(), true);
    assert.equal(await r.locator('.prow').count(), 12);
    assert.equal(await r.locator('.prow.is-locked').count(), 8);
    assert.match(await r.locator('.pgate').innerText(), /Платная часть: 8 страниц[\s\S]*39/);
    assert.equal(await r.locator('.prow.is-locked a').count(), 0, 'locked pages are not links');
  });

  await step('reads the 4 free pages by button, tap and swipe', async () => {
    await r.click('[data-act=read]');
    await r.waitForSelector('.leaf-page');
    assert.match(await r.locator('.folio').innerText(), /Страница 1 из 12/);
    await r.click('.rbar [data-act=next]');
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 2'));
    const box = await r.locator('#stage').boundingBox();
    await r.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 3'));
    await r.locator('#stage').dispatchEvent('pointerdown', { pointerType: 'touch', clientX: 300, clientY: 400, isPrimary: true });
    await r.locator('#stage').dispatchEvent('pointermove', { pointerType: 'touch', clientX: 200, clientY: 405, isPrimary: true });
    await r.locator('#stage').dispatchEvent('pointerup', { pointerType: 'touch', clientX: 120, clientY: 408, isPrimary: true });
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 4'));
    assert.match(await r.locator('.leaf').last().innerText(), /Дом вдовы стоял над бухтой/);
  });

  await step('page 5 is the paywall; next is disabled; deep link cannot skip it', async () => {
    await r.click('.rbar [data-act=next]');
    await r.waitForSelector('.leaf-paywall .pw-buy');
    assert.equal(await r.locator('.rbar [data-act=next]').isDisabled(), true);
    assert.match(await r.locator('.leaf-paywall').innerText(), /Ещё 8 страниц/);
    assert.match(await r.locator('.leaf-paywall').innerText(), /Оплата в тестовом режиме/);
    const other = await phone.newPage();
    await other.goto(FX + '/#/r/posledniy-parom/9');
    await other.waitForSelector('.leaf-paywall');
    await other.close();
  });

  await step('position is remembered: the title page offers to continue, home shows it', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.waitForSelector('[data-act=read]');
    assert.match(await r.locator('[data-act=read]').innerText(), /Продолжить со стр\. 4/);
    await r.goto(FX + '/#/');
    await r.waitForSelector('.row-continue');
    assert.match(await r.locator('.row-continue').innerText(), /Стр\. 4 из 12/);
  });

  await step('cancelling the test purchase keeps the story locked', async () => {
    await r.goto(FX + '/#/r/posledniy-parom/5');
    await r.waitForSelector('.pw-buy');
    await r.click('.pw-buy');
    await r.waitForSelector('dialog.sheet[open]');
    assert.match(await r.locator('dialog.sheet').innerText(), /Тестовая покупка/);
    await r.click('dialog.sheet .btn-quiet');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    assert.equal(await r.evaluate(() => localStorage.getItem('pagelark:purchases')), null);
  });

  await step('test purchase lifts the lock and opens page 5', async () => {
    await r.click('.pw-buy');
    await r.click('dialog.sheet .btn-accent');
    await r.waitForFunction(() => document.querySelector('.folio')?.textContent.includes('Страница 5'), null, { timeout: 5000 });
    await r.waitForFunction(() => document.querySelectorAll('.leaf').length === 1);
    assert.match(await r.locator('.leaf').innerText(), /Это почерк отца/);
    const p = JSON.parse(await r.evaluate(() => localStorage.getItem('pagelark:purchases')));
    assert.equal(p['posledniy-parom'].test, true);
  });

  await step('continues through the paid pages to the end card', async () => {
    for (let i = 5; i < 12; i++) await r.keyboard.press('ArrowRight');
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 12'));
    await r.keyboard.press('ArrowRight');
    await r.waitForSelector('.theend');
  });

  await step('after purchase: pages list opens, card says bought, library lists it', async () => {
    await r.goto(FX + '/#/s/posledniy-parom');
    await r.click('#tab-pages');
    assert.equal(await r.locator('.prow.is-locked').count(), 0);
    assert.match(await r.locator('.pgate').innerText(), /Куплено/);
    await r.goto(FX + '/#/library');
    await r.waitForSelector('.shelf-row');
    assert.match(await r.locator('.library').innerText(), /Последний паром на Сольвику/);
    assert.match(await r.locator('.library').innerText(), /тест/);
  });

  await step('the dot gauge counts free, read and locked pages', async () => {
    await r.goto(FX + '/#/s/vetrenaya-ulitsa');
    await r.waitForSelector('.tp-gauge .meter');
    // 13 pages, 5 free: five filled dots, eight hatched.
    assert.equal(await r.locator('.tp-gauge .meter i').count(), 13);
    assert.equal(await r.locator('.tp-gauge .meter i.on').count(), 5);
    assert.equal(await r.locator('.tp-gauge .meter i.lock').count(), 8);
    await r.goto(FX + '/#/r/vetrenaya-ulitsa/2');
    await r.waitForSelector('.track-wrap .meter');
    assert.equal(await r.locator('.track-wrap .meter i.on').count(), 2, 'two pages read');
    assert.equal(await r.locator('.track-wrap .meter i.lock').count(), 8, 'paid part stays hatched');
  });

  await step('nothing overflows sideways at 360', async () => {
    const narrow = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: 'uk-UA' });
    const n = await narrow.newPage();
    n.on('pageerror', (err) => errors.push('360: ' + err.message));
    for (const [hash, sel] of [['/', '.row'], ['/#/catalog', '#grid .card'], ['/#/s/posledniy-parom', '.tp-deal'], ['/#/library', '.library']]) {
      await n.goto(FX + hash);
      await n.waitForSelector(sel);
      const over = await n.evaluate(() => document.body.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 1, `${hash} overflows by ${over}px`);
    }
    await narrow.close();
  });

  await step('top-bar search on desktop shows matches and leads to the catalog', async () => {
    const wide = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
    const w = await wide.newPage();
    w.on('pageerror', (err) => errors.push('desktop: ' + err.message));
    await w.goto(FX + '/');
    await w.waitForSelector('.row');
    await w.fill('#top-q', 'lighthouse');
    await w.waitForSelector('.search-pop .hit');
    assert.equal(await w.locator('.search-pop .hit').count(), 1);
    await w.press('#top-q', 'Enter');
    await w.waitForFunction(() => location.hash.startsWith('#/catalog') && document.querySelectorAll('#grid .card').length === 1);
    await wide.close();
  });

  await step('interface switches to Ukrainian and English from the top bar', async () => {
    await r.goto(FX + '/');
    await r.waitForSelector('.row');
    await r.click('[data-act=prefs]');
    await r.click('.prefs-pop label:has(input[value=uk])');
    await r.waitForFunction(() => document.querySelector('.row-popular h2')?.textContent === 'Популярне');
    await r.click('[data-act=prefs]');
    await r.click('.prefs-pop label:has(input[value=en])');
    await r.waitForFunction(() => document.querySelector('.row-popular h2')?.textContent === 'Popular');
    assert.equal(await r.evaluate(() => document.documentElement.lang), 'en');
    await r.click('[data-act=prefs]');
    await r.click('.prefs-pop label:has(input[value=light])');
    assert.equal(await r.evaluate(() => document.documentElement.dataset.theme), 'light');
  });
  await phone.close();

  const desk2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  const a2 = await desk2.newPage();
  a2.on('pageerror', (err) => errors.push('admin (fixtures): ' + err.message));
  await step('admin loads the published stories, with type and featured, on first open', async () => {
    await a2.goto(FX + '/admin/');
    await a2.waitForSelector('.sitem');
    assert.equal(await a2.locator('.sitem').count(), 11);
    assert.equal(await a2.inputValue('[data-field=type]'), 'novella');
    assert.equal(await a2.isChecked('[data-field=featured]'), true);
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
