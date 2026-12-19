// End-to-end run in a real browser (Chromium via playwright-core):
//   reader: read the free pages, hit the paywall, test-buy, continue to the end
//   admin:  create a story, add pages and an image, publish to the mock GitHub
// Run: npm run e2e   (starts its own servers on free ports and stops them)

import assert from 'node:assert/strict';
import { launch } from './browser.mjs';
import { startStatic, repoFiles } from '../../dev/server.mjs';
import { createMockGitHub } from '../../dev/mock-github.mjs';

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

const site = await startStatic(0);
const SITE = `http://127.0.0.1:${site.address().port}`;
const mock = createMockGitHub({ owner: 'owner', repo: 'pagelark', files: await repoFiles() });
const MOCK = `http://127.0.0.1:${await mock.listen(0)}`;
const browser = await launch();
const errors = [];

try {
  /* ---------------- reader ---------------- */
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ru-RU', deviceScaleFactor: 2 });
  const r = await phone.newPage();
  r.on('pageerror', (e) => errors.push('reader: ' + e.message));

  await step('catalog lists the three sample stories with free-page labels', async () => {
    await r.goto(SITE + '/');
    await r.waitForSelector('.piece');
    assert.equal(await r.locator('.piece').count(), 3);
    assert.match(await r.locator('.piece').first().innerText(), /4 страницы бесплатно/);
    assert.match(await r.locator('.keycard').innerText(), /Оплата в тестовом режиме/);
  });

  await step('catalog filters by language and search', async () => {
    await r.click('.chip[data-filter=lang][data-value=uk]');
    assert.equal(await r.locator('.piece').count(), 1);
    await r.click('.chip[data-filter=lang][data-value=uk]');
    await r.fill('input[name=q]', 'ветер');
    await r.waitForFunction(() => document.querySelectorAll('.piece').length === 1);
    await r.fill('input[name=q]', '');
    await r.waitForFunction(() => document.querySelectorAll('.piece').length === 3);
  });

  await step('story page shows the label grid and a read button', async () => {
    await r.click('.piece >> nth=0');
    await r.waitForSelector('.story-title');
    assert.equal(await r.locator('.story-title').innerText(), 'Последний паром на Сольвику');
    assert.match(await r.locator('.label-grid').innerText(), /12 страниц/);
  });

  await step('reads the 4 free pages by button, tap and swipe', async () => {
    await r.click('[data-act=read]');
    await r.waitForSelector('.leaf-page');
    assert.match(await r.locator('.folio').innerText(), /Страница 1 из 12/);
    await r.click('.rbar [data-act=next]');
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 2'));
    // tap the right edge of the page
    const box = await r.locator('#stage').boundingBox();
    await r.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.5);
    await r.waitForFunction(() => document.querySelector('.folio').textContent.includes('Страница 3'));
    // swipe left with touch pointer events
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
    await other.goto(SITE + '/#/r/posledniy-parom/9');
    await other.waitForSelector('.leaf-paywall');
    await other.close();
  });

  await step('position is remembered after reload', async () => {
    await r.goto(SITE + '/#/s/posledniy-parom');
    await r.waitForSelector('[data-act=read]');
    assert.match(await r.locator('[data-act=read]').innerText(), /Продолжить со стр\. 4/);
  });

  await step('cancelling the test purchase keeps the story locked', async () => {
    await r.click('[data-act=read]');
    await r.click('.rbar [data-act=next]');
    await r.click('.pw-buy');
    await r.waitForSelector('dialog.sheet[open]');
    assert.match(await r.locator('dialog.sheet').innerText(), /Тестовая покупка/);
    await r.click('dialog.sheet .btn-quiet');
    await r.waitForSelector('dialog.sheet', { state: 'detached' });
    assert.equal(await r.evaluate(() => localStorage.getItem('pagelark:purchases')), null);
  });

  await step('test purchase unties the ribbon and opens page 5', async () => {
    await r.click('.pw-buy');
    await r.click('dialog.sheet .btn-spot');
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

  await step('library lists the bought story', async () => {
    await r.goto(SITE + '/#/library');
    await r.waitForSelector('.shelf-row');
    assert.match(await r.locator('.library').innerText(), /Последний паром на Сольвику/);
    assert.match(await r.locator('.library').innerText(), /тест/);
  });

  await step('interface switches to Ukrainian and English', async () => {
    await r.goto(SITE + '/');
    await r.click('[data-act=settings]');
    await r.click('.segmented label:has(input[value=uk])');
    await r.waitForFunction(() => document.querySelector('.keycard h1')?.textContent === 'Сьогодні в коробці');
    await r.click('[data-act=settings]');
    await r.click('.segmented label:has(input[value=en])');
    await r.waitForFunction(() => document.querySelector('.keycard h1')?.textContent === 'In the box today');
    assert.equal(await r.evaluate(() => document.documentElement.lang), 'en');
  });
  await phone.close();

  /* ---------------- admin ---------------- */
  const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  const a = await desk.newPage();
  a.on('pageerror', (e) => errors.push('admin: ' + e.message));
  a.on('dialog', (d) => d.accept());

  await step('admin loads the published stories from the site on first open', async () => {
    await a.goto(SITE + '/admin/');
    await a.waitForSelector('.sitem');
    assert.equal(await a.locator('.sitem').count(), 3);
  });

  await step('creates a story with details', async () => {
    await a.click('.aside [data-act=new]');
    await a.fill('[data-field=title]', 'The Night Train Letters');
    assert.equal(await a.inputValue('[data-field=slug]'), 'the-night-train-letters');
    await a.selectOption('[data-field=lang]', 'en');
    await a.selectOption('[data-field=genre]', 'drama');
    await a.fill('[data-field=description]', 'A conductor keeps the letters nobody collects.');
    await a.fill('[data-field=price]', '15');
  });

  await step('adds three pages with formatting and an image, moves the paywall to after page 1', async () => {
    await a.click('[data-tab=pages]');
    await a.fill('#ptext', 'The train left at nine.\n\n— Tickets, please.');
    await a.click('[data-fmt=italic]');
    await a.click('[data-act=page-add]');
    await a.fill('#ptext', 'Page two, **behind the ribbon**.');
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

  await step('marks it published; drafts stay out', async () => {
    await a.click('.aseg label:has(input[value=published])');
    await a.evaluate(() => window.__pagelarkAdmin.flush());
  });

  await step('publishes to the mock GitHub in one commit', async () => {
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
    assert.deepEqual(cat.stories.map((s) => s.slug).sort(), ['hlib-o-pyatiy', 'posledniy-parom', 'the-night-train-letters', 'vetrenaya-ulitsa']);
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

  assert.deepEqual(errors, [], 'no page errors');
  passed++;
  results.push('  ok   no uncaught page errors');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await mock.close();
  site.close();
  console.log(results.join('\n'));
  console.log(`\n${passed} e2e checks passed${process.exitCode ? ', 1 failed' : ''}`);
  if (errors.length) console.log('page errors:', errors);
}
