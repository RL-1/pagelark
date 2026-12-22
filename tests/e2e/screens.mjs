// Captures the review screenshots. Run: npm run screens  [-- <output dir>]
// Every site is served from fixtures, so the shots never depend on what has been
// published into data/: the full demo library, two and three stories, the one story
// the live site is really down to, and an empty catalog.
// Order: 390 dark first, then 390 light, sepia (reader only), 360 and 1280.
// Files are numbered in that order.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { startStatic } from '../../dev/server.mjs';
import { fixtureSiteFiles, emptySiteFiles, sparseSiteFiles } from '../fixtures/library.mjs';

const OUT = process.argv[2] || join(homedir(), 'Downloads/claude-2026-12-22/pagelark-v9');
mkdirSync(OUT, { recursive: true });
const servers = [];
async function site(overlay) {
  const srv = await startStatic(0, undefined, { overlay });
  servers.push(srv);
  return `http://127.0.0.1:${srv.address().port}`;
}
const FX = await site(await fixtureSiteFiles());
const TWO = await site(await fixtureSiteFiles({ count: 2 }));
const THREE = await site(await fixtureSiteFiles({ count: 3 }));
const ONE = await site(await sparseSiteFiles());
const NONE = await site(await emptySiteFiles());
const browser = await launch();
const errors = [];

/* A reader a few evenings in: coins in the wallet, one chapter unlocked, one story
   bought, two still open. Every figure here is the reader's own. */
const DAY = 24 * 3600 * 1000;
const H = 3600 * 1000;
const READER = {
  'pagelark:wallet': {
    balance: 128,
    log: [
      { id: 'l1', at: Date.now() - 2 * H, delta: -9, kind: 'spend', kindOf: 'chapter', slug: 'nochnoy-tramvay', title: 'Ночной трамвай до Лебяжьего', chapter: 'fx-nochnoy-tramvay-c2', chapterNumber: 2 },
      { id: 'l2', at: Date.now() - 3 * H, delta: -39, kind: 'spend', kindOf: 'story', slug: 'gorod-bez-teney', title: 'Город без теней' },
      { id: 'l3', at: Date.now() - 4 * H, delta: 26, kind: 'topup', test: true },
      { id: 'l4', at: Date.now() - 2 * DAY, delta: 150, kind: 'topup', test: true },
    ],
  },
  'pagelark:purchases': { 'gorod-bez-teney': { id: 'story_demo', provider: 'wallet', test: true, slug: 'gorod-bez-teney', price: 39, currency: 'coin', at: Date.now() - 3 * H } },
  'pagelark:unlocks': { 'nochnoy-tramvay': { 'fx-nochnoy-tramvay-c2': { id: 'chapter_demo', test: true, price: 9, at: Date.now() - 2 * H } } },
  'pagelark:progress': {
    'nochnoy-tramvay': { page: 3, total: 9, updatedAt: Date.now() - 2 * H },
    'dzerkalnyi-mist': { page: 5, total: 14, updatedAt: Date.now() - DAY },
  },
};

async function ctxFor(width, theme, { seed = READER, locale = 'ru-RU' } = {}) {
  const phone = width < 800;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 860 }, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 3 : 2, locale });
  await ctx.addInitScript(([t, s]) => {
    if (location.protocol === 'about:') return;
    if (!localStorage.getItem('pagelark:prefs')) localStorage.setItem('pagelark:prefs', JSON.stringify({ theme: t }));
    if (!localStorage.getItem('pagelark:seeded')) {
      for (const [k, v] of Object.entries(s || {})) localStorage.setItem(k, JSON.stringify(v));
      localStorage.setItem('pagelark:seeded', '1');
    }
  }, [theme, seed]);
  return ctx;
}

let n = 0;
async function shot(p, name, opts = {}) {
  // A full-page capture stitches the page from the top, but a fixed bar is drawn where the
  // viewport is; for these shots the tab bar is pinned to the end of the page instead.
  if (opts.fullPage) {
    await p.evaluate(() => {
      window.scrollTo(0, 0);
      const bar = document.getElementById('tabbar');
      if (bar && getComputedStyle(bar).display !== 'none' && innerWidth < 1024) {
        bar.style.cssText = `position:absolute;top:${document.documentElement.scrollHeight - bar.offsetHeight}px;bottom:auto`;
      }
    });
    await p.waitForTimeout(150);
  }
  const file = `${String(++n).padStart(3, '0')}-${name}.png`;
  await p.screenshot({ path: join(OUT, file), ...opts });
  if (opts.fullPage) await p.evaluate(() => document.getElementById('tabbar')?.removeAttribute('style'));
  console.log('saved', file);
}
const open = async (p, url, ms = 700) => { await p.goto('about:blank'); await p.goto(url); await p.waitForTimeout(ms); };
const sheet = async (p, sel) => { await p.click(sel); await p.waitForSelector('dialog.sheet[open]'); await p.waitForTimeout(550); };
const scrollTo = async (p, y) => { await p.evaluate((v) => window.scrollTo(0, v), y); await p.waitForTimeout(300); };

/* The phone set: every screen and every sheet. */
async function phoneSet(width, theme, { full = true } = {}) {
  const tag = `${width}-${theme}`;
  const ctx = await ctxFor(width, theme);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  await open(p, FX + '/');
  await shot(p, `${tag}-home`);
  if (full) await shot(p, `${tag}-home-full`, { fullPage: true });
  await scrollTo(p, 640);
  await shot(p, `${tag}-home-scrolled`);
  await open(p, FX + '/#/catalog');
  await shot(p, `${tag}-search`);
  if (full) {
    await sheet(p, '[data-act=filters]'); await shot(p, `${tag}-search-filters-sheet`);
    await open(p, FX + '/#/catalog?q=zzzz'); await shot(p, `${tag}-search-no-results`);
  }
  await open(p, FX + '/#/s/nochnoy-tramvay');
  await shot(p, `${tag}-story`);
  if (full) await shot(p, `${tag}-story-full`, { fullPage: true });
  await p.click('#tab-pages'); await scrollTo(p, 520);
  await shot(p, `${tag}-story-chapters`);
  if (full) {
    await open(p, FX + '/#/s/posledniy-parom');
    await p.click('#tab-pages'); await scrollTo(p, 520);
    await shot(p, `${tag}-story-pages`);
  }
  await open(p, FX + '/#/r/posledniy-parom/2');
  await shot(p, `${tag}-reader`);
  if (full) {
    await sheet(p, '[data-act=settings]'); await shot(p, `${tag}-reader-aa-sheet`);
    await open(p, FX + '/#/r/posledniy-parom/1'); await shot(p, `${tag}-reader-opening`);
    await open(p, FX + '/#/r/nochnoy-tramvay/3');
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForSelector('.rv-next'); await p.waitForTimeout(500);
    await shot(p, `${tag}-reader-next-chapter`);
  }
  await open(p, FX + '/#/r/posledniy-parom/5', 1100);
  await shot(p, `${tag}-paywall`);
  await open(p, FX + '/#/r/nochnoy-tramvay/6', 1100);
  await shot(p, `${tag}-paywall-chapter`);
  await open(p, FX + '/#/library');
  await shot(p, `${tag}-library`);
  if (full) { await open(p, FX + '/#/library?tab=bought'); await shot(p, `${tag}-library-bought`); }
  await open(p, FX + '/#/profile');
  await shot(p, `${tag}-profile`);
  if (full) {
    await sheet(p, '#app [data-act=topup]'); await shot(p, `${tag}-profile-topup-sheet`);
    await open(p, FX + '/#/profile');
    await sheet(p, '#app [data-act=prefs] >> nth=0'); await shot(p, `${tag}-profile-prefs-sheet`);
  }
  await open(p, FX + '/#/wallet');
  await shot(p, `${tag}-wallet`);
  await ctx.close();

  // the sparse shelves and the empty one, with a reader who has not started yet
  const fresh = await ctxFor(width, theme, { seed: {} });
  const q = await fresh.newPage();
  q.on('pageerror', (e) => errors.push(`${tag} sparse: ${e.message}`));
  if (full) {
    // no coins yet: Buy opens the test top-up sheet over the paywall
    await open(q, FX + '/#/r/posledniy-parom/5', 1100); await shot(q, `${tag}-paywall-no-coins`);
    await sheet(q, '.pw-buy'); await shot(q, `${tag}-paywall-topup-sheet`);
  }
  await open(q, ONE + '/'); await shot(q, `${tag}-sparse-one-story`, { fullPage: true });
  if (full) {
    await open(q, TWO + '/'); await shot(q, `${tag}-sparse-two-stories`, { fullPage: true });
    await open(q, THREE + '/'); await shot(q, `${tag}-sparse-three-stories`, { fullPage: true });
    await open(q, ONE + '/#/catalog'); await shot(q, `${tag}-sparse-one-story-search`);
  }
  await open(q, NONE + '/'); await shot(q, `${tag}-empty-home`, { fullPage: true });
  if (full) {
    await open(q, NONE + '/#/catalog'); await shot(q, `${tag}-empty-search`);
    await open(q, NONE + '/#/library'); await shot(q, `${tag}-empty-library`);
  }
  await fresh.close();
}

/* The desktop set: the sidebar, the wide grids, the two-column story header, the
   centred reader and sheets as cards. */
async function deskSet(theme) {
  const tag = `1280-${theme}`;
  const ctx = await ctxFor(1280, theme);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  await open(p, FX + '/'); await shot(p, `${tag}-home`);
  await shot(p, `${tag}-home-full`, { fullPage: true });
  await open(p, FX + '/#/catalog'); await shot(p, `${tag}-search`);
  await sheet(p, '[data-act=filters]'); await shot(p, `${tag}-search-filters-sheet`);
  await open(p, FX + '/#/s/nochnoy-tramvay'); await shot(p, `${tag}-story`);
  await open(p, FX + '/#/r/posledniy-parom/2'); await shot(p, `${tag}-reader`);
  await open(p, FX + '/#/r/posledniy-parom/5', 1100); await shot(p, `${tag}-paywall`);
  await open(p, FX + '/#/library'); await shot(p, `${tag}-library`);
  await open(p, FX + '/#/profile'); await shot(p, `${tag}-profile`);
  await open(p, FX + '/#/wallet'); await shot(p, `${tag}-wallet`);
  await ctx.close();
  const fresh = await ctxFor(1280, theme, { seed: {} });
  const q = await fresh.newPage();
  q.on('pageerror', (e) => errors.push(`${tag} sparse: ${e.message}`));
  await open(q, ONE + '/'); await shot(q, `${tag}-sparse-one-story`);
  await open(q, NONE + '/'); await shot(q, `${tag}-empty-home`);
  // the admin is not redesigned; one shot to show it still loads next to the new reader
  if (theme === 'dark') { await open(q, FX + '/admin/', 1200); await shot(q, `${tag}-admin-unchanged`); }
  await fresh.close();
}

try {
  await phoneSet(390, 'dark');
  await phoneSet(390, 'light');
  // sepia belongs to the reader: the reading surfaces only
  {
    const ctx = await ctxFor(390, 'sepia');
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`390-sepia: ${e.message}`));
    await open(p, FX + '/#/r/posledniy-parom/2'); await shot(p, '390-sepia-reader');
    await open(p, FX + '/#/r/posledniy-parom/5', 1100); await shot(p, '390-sepia-paywall');
    await ctx.close();
  }
  await phoneSet(360, 'dark', { full: false });
  await deskSet('dark');
  await deskSet('light');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  for (const s of servers) s.close();
  if (errors.length) { console.log('page errors:', errors); process.exitCode = 1; }
  console.log(`\n${n} screenshots in ${OUT}`);
}
