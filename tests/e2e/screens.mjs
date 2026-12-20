// Captures the review screenshots. Run: npm run screens  [-- <output dir>]
// Three sites, all served from fixtures so the shots never depend on what has
// been published into data/: an empty catalog, the one story the live site is
// really down to, and the full demo library.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { startStatic, repoFiles } from '../../dev/server.mjs';
import { createMockGitHub } from '../../dev/mock-github.mjs';
import { fixtureSiteFiles, emptySiteFiles, sparseSiteFiles } from '../fixtures/library.mjs';

const OUT = process.argv[2] || join(homedir(), 'Downloads/claude-2026-12-20/pagelark-v7/after');
mkdirSync(OUT, { recursive: true });
const blank = await emptySiteFiles();
const live = await startStatic(0, undefined, { overlay: blank });
const LIVE = `http://127.0.0.1:${live.address().port}`;
const one = await startStatic(0, undefined, { overlay: await sparseSiteFiles() });
const ONE = `http://127.0.0.1:${one.address().port}`;
const fx = await startStatic(0, undefined, { overlay: await fixtureSiteFiles() });
// Two, three and four stories: the home page between the debut shelf and the full one.
const few = {};
for (const n of [2, 3, 4]) {
  const srv = await startStatic(0, undefined, { overlay: await fixtureSiteFiles({ count: n }) });
  few[n] = { srv, url: `http://127.0.0.1:${srv.address().port}` };
}
const FX = `http://127.0.0.1:${fx.address().port}`;
const mock = createMockGitHub({ owner: 'owner', repo: 'pagelark', files: await repoFiles(undefined, blank), log: () => {} });
const MOCK = `http://127.0.0.1:${await mock.listen(0)}`;
const browser = await launch();
const errors = [];
/* A full-page capture stitches the page from the top, but the sticky top bar is drawn
   where the viewport is: after a click has scrolled the page, it would land mid-page.
   So a full-page shot is always taken from the top. */
async function shot(p, name, opts = {}) {
  if (opts.fullPage) { await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(120); }
  await p.screenshot({ path: join(OUT, name + '.png'), ...opts });
  console.log('saved', name);
}
const settle = (p, ms = 600) => p.waitForTimeout(ms);

async function ctxFor(width, theme, { locale = 'ru-RU', lang, seed } = {}) {
  const phone = width < 800;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 860 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 3 : 2, locale });
  await ctx.addInitScript(([t, l, s]) => {
    if (!localStorage.getItem('pagelark:prefs')) localStorage.setItem('pagelark:prefs', JSON.stringify(l ? { theme: t, lang: l } : { theme: t }));
    for (const [k, v] of Object.entries(s || {})) localStorage.setItem(k, JSON.stringify(v));
  }, [theme, lang, seed]);
  return ctx;
}

/* A reader a few evenings in: coins in the wallet, one chapter unlocked, one story
   bought, one finished and one still open. Every figure here is the reader's own. */
const DAY = 24 * 3600 * 1000;
const READER = {
  'pagelark:wallet': {
    balance: 128,
    log: [
      { id: 'l1', at: Date.now() - 2 * 3600 * 1000, delta: -9, kind: 'spend', kindOf: 'chapter', slug: 'nochnoy-tramvay', title: 'Ночной трамвай до Лебяжьего', chapter: 'fx-nochnoy-tramvay-c2', chapterNumber: 2 },
      { id: 'l2', at: Date.now() - 3 * 3600 * 1000, delta: -39, kind: 'spend', kindOf: 'story', slug: 'posledniy-parom', title: 'Последний паром на Сольвику' },
      { id: 'l3', at: Date.now() - 4 * 3600 * 1000, delta: 50, kind: 'topup', test: true },
      { id: 'l4', at: Date.now() - 2 * DAY, delta: 150, kind: 'topup', test: true },
    ],
  },
  'pagelark:purchases': { 'posledniy-parom': { id: 'story_demo', provider: 'wallet', test: true, slug: 'posledniy-parom', price: 39, currency: 'coin', at: Date.now() - 3 * 3600 * 1000 } },
  'pagelark:unlocks': { 'nochnoy-tramvay': { 'fx-nochnoy-tramvay-c2': { id: 'chapter_demo', test: true, price: 9, at: Date.now() - 2 * 3600 * 1000 } } },
  'pagelark:progress': {
    'nochnoy-tramvay': { page: 3, total: 9, updatedAt: Date.now() - 2 * 3600 * 1000 },
    'posledniy-parom': { page: 11, total: 12, updatedAt: Date.now() - 3 * 3600 * 1000 },
    'dzerkalnyi-mist': { page: 5, total: 14, updatedAt: Date.now() - DAY },
  },
};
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
  /* ---------- the sparse site: one story, no cover art ---------- */
  for (const [w, theme] of [[390, 'dark'], [390, 'light'], [360, 'dark'], [1280, 'dark'], [1280, 'light']]) {
    const ctx = await ctxFor(w, theme);
    const p = await page(ctx);
    await go(p, ONE + '/', 800);
    await shot(p, `05-one-home-${w}-${theme}`, { fullPage: true });
    if (w === 390 && theme === 'dark') {
      await go(p, ONE + '/#/catalog'); await shot(p, '06-one-catalog-390-dark');
      await go(p, ONE + '/#/s/sorok-vosmaya-zima'); await shot(p, '07-one-story-390-dark', { fullPage: true });
      await go(p, ONE + '/#/r/sorok-vosmaya-zima/1', 800); await shot(p, '08-one-reader-390-dark');
    }
    await ctx.close();
  }

  /* ---------- sparse sites: two, three and four stories ---------- */
  for (const [w, theme] of [[390, 'dark'], [360, 'light'], [1280, 'dark']]) {
    const ctx = await ctxFor(w, theme);
    const p = await page(ctx);
    for (const n of [2, 3, 4]) {
      await go(p, few[n].url + '/', 800);
      await shot(p, `09-${n}-stories-home-${w}-${theme}`, { fullPage: true });
    }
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
    await shot(p, '14b-test-topup-sheet-390-dark');
    await p.click('dialog.sheet .pack:nth-child(2)'); await p.click('dialog.sheet [data-act=topup-go]'); await settle(p, 330);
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
  /* ---------- chapters, the wallet and the library, as a real reader sees them ---------- */
  for (const [w, theme] of [[390, 'dark'], [1280, 'dark'], [390, 'light'], [360, 'dark']]) {
    const ctx = await ctxFor(w, theme, { seed: READER });
    const p = await page(ctx);
    const tag = `${w}-${theme}`;
    await go(p, FX + '/#/s/nochnoy-tramvay', 800);
    await shot(p, `70-serial-story-${tag}`);
    await p.click('#tab-pages'); await settle(p, 300);
    await shot(p, `71-chapter-list-${tag}`, { fullPage: true });
    await p.locator('.chrow').nth(2).locator('.chrow-in').click(); await settle(p, 400);
    await shot(p, `72-chapter-open-${tag}`, { fullPage: true });
    await go(p, FX + '/#/r/nochnoy-tramvay/6', 900);
    await shot(p, `73-chapter-paywall-${tag}`);
    await go(p, FX + '/#/library?tab=wallet', 700);
    await shot(p, `74-wallet-${tag}`, { fullPage: true });
    await p.click('[data-act=topup]'); await settle(p, 500);
    await shot(p, `75-topup-sheet-${tag}`);
    await p.keyboard.press('Escape'); await settle(p, 300);
    for (const tab of ['reading', 'read', 'bought']) {
      await go(p, FX + `/#/library?tab=${tab}`, 600);
      await shot(p, `76-library-${tab}-${tag}`);
    }
    await go(p, FX + '/', 900);
    await shot(p, `77-home-collections-${tag}`, { fullPage: w !== 1280 });
    await go(p, FX + '/#/s/posledniy-parom', 800);
    await p.evaluate(() => document.querySelector('.row-similar')?.scrollIntoView({ block: 'center' }));
    await settle(p, 500);
    await shot(p, `78-similar-stories-${tag}`);
    await go(p, FX + '/#/r/dzerkalnyi-mist/9', 900);
    await shot(p, `79-chapter-card-${tag}`);
    await ctx.close();
  }

  /* ---------- the workshop ---------- */
  const adminCtx = async (width, { locale = 'ru-RU', theme = 'dark', lang } = {}) => {
    const phone = width < 800;
    const ctx = await browser.newContext({ viewport: { width, height: phone ? 860 : 900 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 2, locale });
    await ctx.addInitScript(([th, l]) => {
      localStorage.setItem('pagelark:admin-view', JSON.stringify({ theme: th, preview: true }));
      if (l) localStorage.setItem('pagelark:admin-lang', l);
    }, [theme, lang]);
    return ctx;
  };

  // first run: no stories anywhere
  {
    const ctx = await adminCtx(1280);
    const p = await page(ctx);
    await go(p, LIVE + '/admin/', 900);
    await shot(p, '50-admin-first-run-1280');
    await ctx.close();
  }
  // the story the owner really wrote: readiness, empty pages, publishing
  for (const theme of ['dark', 'light']) {
    const ctx = await adminCtx(1280, { theme });
    const p = await page(ctx);
    await go(p, ONE + '/admin/', 1200);
    await shot(p, `51-admin-readiness-1280-${theme}`);
    await p.click('[data-go=pages]'); await settle(p, 900);
    await shot(p, `52-admin-empty-page-1280-${theme}`);
    await p.click('[data-act=view-publish]'); await settle(p, 600);
    await shot(p, `53-admin-publish-1280-${theme}`, { fullPage: true });
    if (theme === 'dark') {
      await p.fill('[name=owner]', 'owner');
      await p.fill('[name=repo]', 'pagelark');
      await p.fill('[name=branch]', 'main');
      await p.fill('[name=token]', 'local-test-token');
      await p.evaluate(() => { document.querySelector('.aadv').open = true; });
      await p.fill('[name=apiBase]', MOCK);
      await p.click('[data-act=pub-check]');
      await p.waitForSelector('.adiff'); await settle(p, 400);
      await shot(p, '54-admin-publish-diff-1280', { fullPage: true });
      await p.click('[data-act=pub-go]');
      await p.waitForSelector('.adone', { timeout: 15000 }); await settle(p, 500);
      await shot(p, '55-admin-published-1280', { fullPage: true });
    }
    await ctx.close();
  }
  // the full library, and the Ukrainian workshop
  for (const [lang, name] of [[undefined, 'ru'], ['uk', 'uk']]) {
    const ctx = await adminCtx(1280, { locale: lang === 'uk' ? 'uk-UA' : 'ru-RU', lang });
    const p = await page(ctx);
    await go(p, FX + '/admin/', 400);
    await p.waitForSelector('.sitem img'); await settle(p, 1300);
    await shot(p, `56-admin-details-1280-${name}`);
    await p.click('[data-tab=pages]'); await p.click('[data-page="3"]'); await settle(p, 1000);
    await shot(p, `57-admin-page-editor-1280-${name}`);
    if (name === 'ru') {
      await p.click('[data-act=preview-toggle]'); await settle(p, 900);
      await shot(p, '58-admin-preview-paywall-1280');
    }
    await ctx.close();
  }
  // chapters and collections in the workshop
  for (const [w, theme] of [[1280, 'dark'], [1280, 'light'], [390, 'dark'], [360, 'dark']]) {
    const ctx = await adminCtx(w, { theme });
    const p = await page(ctx);
    const tag = `${w}-${theme}`;
    await go(p, FX + '/admin/', 500);
    await settle(p, 1400);
    // on a phone the rail and the editor take turns, so go back to the rail first
    if (w < 800) { await p.click('[data-act=to-list]'); await settle(p, 400); }
    await p.click('.sitem:has-text("Ночной трамвай")'); await settle(p, 800);
    await shot(p, `62-admin-serial-details-${tag}`, { fullPage: true });
    await p.click('[data-tab=pages]'); await settle(p, 900);
    await shot(p, `63-admin-chapters-${tag}`, { fullPage: true });
    await p.click('.ach[data-chapter="1"]'); await settle(p, 700);
    await shot(p, `64-admin-chapter-paid-${tag}`, { fullPage: true });
    await p.click('[data-act=view-collections]'); await settle(p, 900);
    await shot(p, `65-admin-collections-${tag}`, { fullPage: true });
    await ctx.close();
  }
  // the split: a story with no chapters, and the workshop offering to divide it
  {
    const ctx = await adminCtx(1280);
    const p = await page(ctx);
    await go(p, ONE + '/admin/', 1200);
    await p.click('[data-tab=pages]'); await settle(p, 800);
    await shot(p, '66-admin-no-chapters-1280-dark', { fullPage: true });
    await ctx.close();
  }

  // a phone: the library, then the editor
  for (const w of [390, 360]) {
    const ctx = await adminCtx(w);
    const p = await page(ctx);
    await go(p, ONE + '/admin/', 1200);
    await shot(p, `59-admin-editor-${w}`, { fullPage: true });
    await p.click('[data-act=to-list]'); await settle(p, 300);
    await shot(p, `60-admin-library-${w}`);
    if (w === 390) {
      await p.click('.sitem'); await settle(p, 500);
      await p.click('[data-tab=pages]'); await settle(p, 600);
      await shot(p, '61-admin-pages-390', { fullPage: true });
    }
    await ctx.close();
  }
  if (errors.length) { console.log('page errors:', errors); process.exitCode = 1; }
} finally {
  await browser.close();
  await mock.close();
  live.close();
  one.close();
  fx.close();
  for (const f of Object.values(few)) f.srv.close();
}
