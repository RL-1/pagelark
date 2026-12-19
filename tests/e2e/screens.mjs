// Captures the review screenshots. Run: npm run screens  [-- <output dir>]
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { startStatic, repoFiles } from '../../dev/server.mjs';
import { createMockGitHub } from '../../dev/mock-github.mjs';

const OUT = process.argv[2] || join(homedir(), 'Downloads/claude-2026-12-19/pagelark');
mkdirSync(OUT, { recursive: true });
const site = await startStatic(0);
const SITE = `http://127.0.0.1:${site.address().port}`;
const mock = createMockGitHub({ files: await repoFiles(), delayMs: 450 });
const MOCK = `http://127.0.0.1:${await mock.listen(0)}`;
const browser = await launch();
const shot = (p, name, opts = {}) => p.screenshot({ path: join(OUT, name + '.png'), ...opts }).then(() => console.log('saved', name));
const settle = (p, ms = 500) => p.waitForTimeout(ms);

async function phone(width, theme, locale = 'ru-RU') {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, locale });
  await ctx.addInitScript((t) => { if (!localStorage.getItem('pagelark:prefs')) localStorage.setItem('pagelark:prefs', JSON.stringify({ theme: t })); }, theme);
  return ctx;
}

try {
  // 390 light: the main path
  let ctx = await phone(390, 'light');
  let p = await ctx.newPage();
  await p.goto(SITE + '/'); await p.waitForSelector('.piece img'); await settle(p);
  await shot(p, '01-catalog-390-light');
  await shot(p, '01b-catalog-390-light-full', { fullPage: true });
  await p.goto(SITE + '/#/s/posledniy-parom'); await settle(p);
  await shot(p, '02-story-390-light');
  await p.goto(SITE + '/#/r/posledniy-parom/1'); await settle(p, 700);
  await shot(p, '03-reader-390-light');
  for (const theme of ['sepia', 'dark']) {
    await p.evaluate((t) => { localStorage.setItem('pagelark:prefs', JSON.stringify({ theme: t })); }, theme);
    await p.goto(SITE + '/#/r/posledniy-parom/2'); await p.reload(); await settle(p, 700);
    await shot(p, `04-reader-390-${theme}`);
  }
  await p.evaluate(() => localStorage.setItem('pagelark:prefs', JSON.stringify({ theme: 'light' })));
  await p.goto(SITE + '/#/r/posledniy-parom/4'); await p.reload(); await settle(p);
  await p.click('[data-act=settings]'); await settle(p, 450);
  await shot(p, '05-reader-settings-390-light');
  await p.keyboard.press('Escape'); await settle(p, 200);
  await p.click('.rbar [data-act=next]'); await settle(p, 600);
  await shot(p, '06-paywall-390-light');
  await p.click('.pw-buy'); await settle(p, 450);
  await shot(p, '07-test-purchase-sheet-390');
  await p.click('dialog.sheet .btn-spot'); await settle(p, 330);
  await shot(p, '08-ribbon-untying-390');
  await settle(p, 1200);
  await shot(p, '09-after-purchase-page5-390');
  await p.goto(SITE + '/#/s/vetrenaya-ulitsa'); await settle(p);
  await p.goto(SITE + '/#/r/vetrenaya-ulitsa/3'); await settle(p);
  await p.goto(SITE + '/#/library'); await settle(p, 2800);
  await shot(p, '10-library-390-light');
  await p.goto(SITE + '/#/s/posledniy-parom'); await settle(p);
  await shot(p, '11-story-after-purchase-390');
  await ctx.close();

  // 360 dark and light
  ctx = await phone(360, 'dark');
  p = await ctx.newPage();
  await p.goto(SITE + '/'); await p.waitForSelector('.piece img'); await settle(p);
  await shot(p, '12-catalog-360-dark');
  await p.goto(SITE + '/#/s/hlib-o-pyatiy'); await settle(p);
  await shot(p, '13-story-360-dark-uk');
  await p.goto(SITE + '/#/r/hlib-o-pyatiy/1'); await settle(p);
  await shot(p, '14-reader-360-dark-uk');
  await p.goto(SITE + '/#/r/hlib-o-pyatiy/5'); await settle(p);
  await shot(p, '15-paywall-360-dark');
  await ctx.close();
  ctx = await phone(360, 'light', 'en-US');
  p = await ctx.newPage();
  await p.goto(SITE + '/'); await p.waitForSelector('.piece img'); await settle(p);
  await shot(p, '16-catalog-360-light-en');
  await p.goto(SITE + '/#/r/vetrenaya-ulitsa/1'); await settle(p);
  await shot(p, '17-reader-360-light');
  await ctx.close();

  // desktop reader
  ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  p = await ctx.newPage();
  await p.goto(SITE + '/'); await p.waitForSelector('.piece img'); await settle(p);
  await shot(p, '18-catalog-1280');
  await p.goto(SITE + '/#/s/vetrenaya-ulitsa'); await settle(p);
  await shot(p, '19-story-1280');
  await ctx.close();

  // admin 1280
  ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'ru-RU' });
  p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  await p.goto(SITE + '/admin/'); await p.waitForSelector('.sitem img'); await settle(p, 1200);
  await shot(p, '20-admin-story-details');
  await p.click('[data-tab=pages]'); await p.click('[data-page="3"]'); await settle(p, 900);
  await shot(p, '21-admin-page-editor');
  await p.click('[data-act=preview-toggle]'); await settle(p, 900);
  await shot(p, '22-admin-preview-paywall');
  // a small edit so there is something to publish
  await p.click('[data-tab=details]');
  await p.fill('[data-field=price]', '45');
  await p.click('.sitem >> nth=2');
  await p.click('.aseg label:has(input[value=draft])');
  await p.click('[data-act=view-publish]');
  await p.fill('[name=owner]', 'owner'); await p.fill('[name=repo]', 'pagelark'); await p.fill('[name=token]', 'local-test-token');
  await p.evaluate(() => { document.querySelector('.aadv').open = true; });
  await p.fill('[name=apiBase]', MOCK);
  await p.click('[data-act=pub-check]'); await p.waitForSelector('.adiff'); await settle(p, 300);
  await shot(p, '23-admin-publish-diff', { fullPage: true });
  await p.click('[data-act=pub-go]');
  await p.waitForSelector('.astep-now'); await p.waitForFunction(() => document.querySelector('.astep-now')?.textContent.match(/Создаю|Собираю|Загружаю/)); await settle(p, 200);
  await p.locator('.apub-result').scrollIntoViewIfNeeded(); await shot(p, '24-admin-publish-progress');
  await p.waitForSelector('.adone', { timeout: 20000 }); await settle(p, 300);
  await p.locator('.adone').scrollIntoViewIfNeeded(); await shot(p, '25-admin-publish-done');
  await ctx.close();
} finally {
  await browser.close();
  await mock.close();
  site.close();
}
