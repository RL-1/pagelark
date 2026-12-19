// Captures the review screenshots. Run: npm run screens  [-- <output dir>]
// "live" shots use the real, empty site; the rest use the fixture library from tests/fixtures.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { startStatic } from '../../dev/server.mjs';
import { fixtureSiteFiles } from '../fixtures/library.mjs';

const OUT = process.argv[2] || join(homedir(), 'Downloads/claude-2026-12-19/pagelark-v2');
mkdirSync(OUT, { recursive: true });
const live = await startStatic(0);
const LIVE = `http://127.0.0.1:${live.address().port}`;
const fx = await startStatic(0, undefined, { overlay: await fixtureSiteFiles() });
const FX = `http://127.0.0.1:${fx.address().port}`;
const browser = await launch();
const errors = [];
const shot = (p, name, opts = {}) => p.screenshot({ path: join(OUT, name + '.png'), ...opts }).then(() => console.log('saved', name));
const settle = (p, ms = 600) => p.waitForTimeout(ms);

async function ctxFor(width, theme, { locale = 'ru-RU', lang } = {}) {
  const phone = width < 800;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 860 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 3 : 2, locale });
  await ctx.addInitScript(([t, l]) => {
    if (!localStorage.getItem('pagelark:prefs')) localStorage.setItem('pagelark:prefs', JSON.stringify(l ? { theme: t, lang: l } : { theme: t }));
  }, [theme, lang]);
  return ctx;
}
async function page(ctx) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}
const go = async (p, url, ms) => { await p.goto(url); await settle(p, ms); };

try {
  /* ---------- live site: empty catalog ---------- */
  for (const [w, theme] of [[390, 'dark'], [390, 'light'], [360, 'dark'], [1280, 'dark'], [1280, 'light']]) {
    const ctx = await ctxFor(w, theme);
    const p = await page(ctx);
    await go(p, LIVE + '/');
    await shot(p, `01-live-empty-home-${w}-${theme}`);
    if (w === 390 && theme === 'dark') {
      await go(p, LIVE + '/#/catalog'); await shot(p, '02-live-empty-catalog-390-dark');
      await go(p, LIVE + '/#/library'); await shot(p, '03-live-empty-library-390-dark');
    }
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const p = await page(ctx);
    await go(p, LIVE + '/admin/', 900);
    await p.click('[data-act=load-site]'); await settle(p, 400);
    await shot(p, '04-live-admin-empty-load-from-site-1280');
    await ctx.close();
  }

  /* ---------- fixtures: phones ---------- */
  {
    const ctx = await ctxFor(390, 'dark');
    const p = await page(ctx);
    await go(p, FX + '/', 900);
    await shot(p, '10-home-390-dark');
    await shot(p, '10b-home-390-dark-full', { fullPage: true });
    await go(p, FX + '/#/catalog');
    await shot(p, '11-catalog-390-dark');
    await p.click('.fbox > summary'); await p.click('.chip[data-filter=genre][data-value=romance]'); await settle(p, 300);
    await shot(p, '11b-catalog-filters-open-390-dark');
    await go(p, FX + '/#/s/posledniy-parom');
    await shot(p, '12-story-390-dark');
    await p.click('#tab-pages'); await settle(p, 200);
    await shot(p, '12b-story-pages-tab-390-dark', { fullPage: true });
    await go(p, FX + '/#/r/posledniy-parom/1', 800);
    await shot(p, '13-reader-390-dark');
    await p.click('[data-act=settings]'); await settle(p, 450);
    await shot(p, '13b-reader-settings-390-dark');
    await p.keyboard.press('Escape');
    await go(p, FX + '/#/r/posledniy-parom/2'); await p.reload(); await settle(p, 300);
    await go(p, FX + '/#/r/posledniy-parom/4'); await p.reload(); await settle(p, 500);
    await p.click('.rbar [data-act=next]'); await settle(p, 600);
    await shot(p, '14-paywall-390-dark');
    await p.click('.pw-buy'); await settle(p, 450);
    await shot(p, '14b-test-purchase-sheet-390-dark');
    await p.click('dialog.sheet .btn-accent'); await settle(p, 330);
    await shot(p, '14c-unlocking-390-dark');
    await settle(p, 1200);
    await shot(p, '14d-after-purchase-page5-390-dark');
    await go(p, FX + '/#/r/kofe-na-dvoikh/2');
    await go(p, FX + '/#/library', 2800);
    await shot(p, '15-library-390-dark');
    await go(p, FX + '/', 700);
    await shot(p, '16-home-continue-row-390-dark');
    await p.click('[data-act=prefs]'); await settle(p, 300);
    await shot(p, '17-language-theme-menu-390-dark');
    await ctx.close();
  }
  for (const theme of ['light', 'sepia']) {
    const ctx = await ctxFor(390, theme);
    const p = await page(ctx);
    await go(p, FX + '/', 900);
    await shot(p, `20-home-390-${theme}`);
    await go(p, FX + '/#/s/hlib-o-pyatiy');
    await shot(p, `21-story-390-${theme}`);
    await go(p, FX + '/#/r/hlib-o-pyatiy/2', 800);
    await shot(p, `22-reader-390-${theme}`);
    await go(p, FX + '/#/r/hlib-o-pyatiy/5', 800);
    await shot(p, `23-paywall-390-${theme}`);
    if (theme === 'light') { await go(p, FX + '/#/catalog'); await shot(p, '24-catalog-390-light'); }
    await ctx.close();
  }
  for (const [theme, locale, lang] of [['dark', 'uk-UA', 'uk'], ['light', 'en-US', 'en']]) {
    const ctx = await ctxFor(360, theme, { locale, lang });
    const p = await page(ctx);
    await go(p, FX + '/', 900);
    await shot(p, `30-home-360-${theme}-${lang}`);
    await go(p, FX + '/#/catalog');
    await shot(p, `31-catalog-360-${theme}-${lang}`);
    await go(p, FX + '/#/s/letters-from-the-lighthouse');
    await shot(p, `32-story-360-${theme}-${lang}`);
    await go(p, FX + '/#/r/vetrenaya-ulitsa/1', 800);
    await shot(p, `33-reader-360-${theme}-${lang}`);
    await go(p, FX + '/#/r/vetrenaya-ulitsa/6', 800);
    await shot(p, `34-paywall-360-${theme}-${lang}`);
    await ctx.close();
  }

  /* ---------- fixtures: desktop ---------- */
  for (const theme of ['dark', 'light']) {
    const ctx = await ctxFor(1280, theme);
    const p = await page(ctx);
    await go(p, FX + '/', 900);
    await shot(p, `40-home-1280-${theme}`);
    if (theme === 'dark') await shot(p, '40b-home-1280-dark-full', { fullPage: true });
    await go(p, FX + '/#/catalog', 800);
    await shot(p, `41-catalog-1280-${theme}`);
    await go(p, FX + '/#/s/vetrenaya-ulitsa');
    await shot(p, `42-story-1280-${theme}`);
    await p.click('#tab-pages'); await settle(p, 200);
    await shot(p, `42b-story-pages-1280-${theme}`);
    await go(p, FX + '/#/r/vetrenaya-ulitsa/2', 800);
    await shot(p, `43-reader-1280-${theme}`);
    await go(p, FX + '/#/r/vetrenaya-ulitsa/6', 800);
    await shot(p, `44-paywall-1280-${theme}`);
    if (theme === 'dark') {
      await go(p, FX + '/');
      await p.fill('#top-q', 'ве'); await settle(p, 400);
      await shot(p, '45-search-popover-1280-dark');
    }
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const p = await page(ctx);
    await go(p, FX + '/admin/', 300);
    await p.waitForSelector('.sitem img'); await settle(p, 1200);
    await shot(p, '50-admin-details-type-featured-1280');
    await p.click('[data-tab=pages]'); await p.click('[data-page="3"]'); await settle(p, 900);
    await shot(p, '51-admin-page-editor-1280');
    await p.click('[data-act=preview-toggle]'); await settle(p, 900);
    await shot(p, '52-admin-preview-paywall-1280');
    await ctx.close();
  }
  if (errors.length) { console.log('page errors:', errors); process.exitCode = 1; }
} finally {
  await browser.close();
  live.close();
  fx.close();
}
