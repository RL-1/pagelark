// Pagelark reader: home shelves, catalog, title page, paged reader with chapter
// paywalls, wallet and library.
// Hash routes: #/  #/catalog[?genre=&sort=&q=]  #/s/<slug>  #/r/<slug>/<page>  #/library[?tab=]
// ?preview=1 turns the page into the admin's live preview (fed by postMessage).

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { createProgressStore, createPrefs } from '../core/progress.js';
import { TestPaymentProvider, createPurchaseStore, buyCoins, buyStory, unlockChapter } from '../core/payments.js';
import { createWallet, createUnlockStore, COIN_PACKS } from '../core/wallet.js';
import { filterCatalog, sortCatalog, homeLayout, facets, wasUpdated, similarStories, completionOf, SORTS, FREE_STEPS, TYPES } from '../core/catalog.js';
import { readerSlots, freePages, isPaidStory, paidPages, clampReadable, pageCount, chapterCount } from '../core/paywall.js';
import { chaptersOf, chapterUnlocked, chapterOfPage } from '../core/chapters.js';
import { renderPageText, excerpt } from '../core/format.js';
import { esc, icon, arrow, meterHtml, priceHtml, priceText, toast, openSheet, prefersReducedMotion, blankCoverHtml, dotNumHtml } from '../ui.js';

const app = document.getElementById('app');
const prefs = createPrefs();
const progress = createProgressStore();
const purchases = createPurchaseStore();
const wallet = createWallet();
const unlocks = createUnlockStore();
const i18n = createI18n(prefs.get().lang || detectLang());
const t = i18n.t;
const PREVIEW = new URLSearchParams(location.search).has('preview');
const FONT_STEPS = [16, 17, 18, 20, 22, 24];
const THEMES = ['dark', 'light', 'sepia'];

/* The provider is the only way money could ever enter: it sells coins, and coins
   then open chapters and whole stories. The pack sheet below is its confirmation
   surface, so the test provider adds no second dialog; a real provider would open
   its checkout here instead. */
const provider = new TestPaymentProvider({ confirm: async () => true });

/* ---------------- data ---------------- */

let catalog = null;
const storyCache = new Map();

async function loadCatalog() {
  if (catalog) return catalog;
  // GitHub Pages' CDN holds a file for 10 minutes, so a fresh publish would stay invisible that long.
  // A buster that changes once a minute keeps the wait short without asking for the file on every view.
  const bust = Math.floor(Date.now() / 60000);
  const res = await fetch(new URL(`data/catalog.json?v=${bust}`, document.baseURI), { cache: 'no-cache' });
  if (res.status === 404) return (catalog = { stories: [], collections: [] });
  if (!res.ok) throw new Error(res.status);
  catalog = await res.json();
  if (!Array.isArray(catalog.stories)) catalog.stories = [];
  if (!Array.isArray(catalog.collections)) catalog.collections = [];
  return catalog;
}

async function loadStory(slug) {
  if (storyCache.has(slug)) return storyCache.get(slug);
  const cat = await loadCatalog();
  const entry = cat.stories.find((s) => s.slug === slug);
  if (!entry) return null;
  const res = await fetch(new URL(`data/stories/${encodeURIComponent(slug)}.json?v=${entry.updatedAt || 0}`, document.baseURI));
  if (!res.ok) return null;
  const story = await res.json();
  storyCache.set(slug, story);
  return story;
}

const media = (path) => (path ? new URL(path, document.baseURI).href : '');
const owned = (slug) => purchases.has(slug);
/** What this reader may open in a story: the whole thing, plus the chapters they unlocked. */
const access = (slug) => ({ owned: owned(slug), unlocked: unlocks.list(slug) });
const storyType = (s) => (TYPES.includes(s.type) ? s.type : 'story');
const spot = (s) => esc(s.accent || '#c4583a');
const coinsText = (n) => `${n}\u00a0${i18n.tp('unit.coins', n)}`;
/** The round light at the end of a pill, holding the action's glyph. */
const orb = (name = 'arrow-out') => `<span class="orb" aria-hidden="true">${icon(name)}</span>`;
/** A story is finished when the reader turned its last page. */
const isFinished = (s, prog) => Boolean(prog) && pageCount(s) > 0 && prog.page >= pageCount(s) - 1;

/* ---------------- chrome ---------------- */

function applyLang() {
  document.documentElement.lang = i18n.lang;
  document.title = 'Pagelark';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#050506');
}

function currentTheme() {
  return document.documentElement.dataset.theme || 'dark';
}

function fontSize() {
  const f = prefs.get().font;
  return FONT_STEPS.includes(f) ? f : 18;
}

function topbar(here = '') {
  const link = (href, id, ic, label) =>
    `<a class="top-link top-${id}${here === id ? ' is-here' : ''}" href="${href}"${here === id ? ' aria-current="page"' : ''}>${icon(ic)}<span class="top-label">${esc(label)}</span></a>`;
  return `<header class="top">
    <div class="top-in">
      <a class="brand" href="#/" aria-label="Pagelark, ${esc(t('nav.home'))}">${icon('mark', 'brand-mark')}<span class="brand-word">Pagelark</span></a>
      ${link('#/catalog', 'catalog', 'grid', t('nav.catalog'))}
      <form class="top-search" role="search" data-search>
        ${icon('search', 'icon-s')}
        <label class="sr-only" for="top-q">${esc(t('nav.search'))}</label>
        <input id="top-q" type="search" name="q" value="${esc(here === 'catalog' ? filters.q : '')}" placeholder="${esc(t('search.placeholder'))}" autocomplete="off" enterkeyhint="search" aria-controls="search-pop" aria-expanded="false">
        <div class="search-pop" id="search-pop" hidden></div>
      </form>
      <a class="top-link top-search-btn" href="#/catalog?focus=1" aria-label="${esc(t('nav.search'))}">${icon('search')}</a>
      ${link('#/library', 'library', 'ribbon', t('nav.library'))}
      <div class="prefs-wrap">
        <button class="top-lang" data-act="prefs" aria-haspopup="true" aria-expanded="false" aria-label="${esc(t('nav.prefs'))}">${icon('globe', 'icon-s')}<span>${esc(t('langshort.' + i18n.lang))}</span>${icon('chevron', 'icon-xs top-chev')}</button>
      </div>
    </div>
  </header>`;
}

/* A quiet band of four facts about the site, then the mark and the test-mode tag. */
function footer() {
  const item = (ic, title, sub) =>
    `<div class="fband-item">${icon(ic, 'icon-s')}<span><b>${esc(t(title))}</b><i>${esc(t(sub))}</i></span></div>`;
  return `<footer class="foot"><div class="wrap">
    <div class="fband">
      ${item('pages', 'band.free', 'band.freeSub')}
      ${item('coin', 'band.test', 'band.testSub')}
      ${item('globe', 'band.langs', 'band.langsSub')}
      ${item('moon', 'band.themes', 'band.themesSub')}
    </div>
    <div class="foot-in">
      <span class="foot-brand">${icon('mark', 'icon-s')}Pagelark</span>
      <p>${esc(t('home.foot'))}</p>
    </div>
  </div></footer>`;
}

/* Language and theme popover, anchored under the top-bar button. */
function togglePrefs(btn) {
  const wrap = btn.closest('.prefs-wrap');
  if (wrap.querySelector('.prefs-pop')) return closePrefs();
  const theme = currentTheme();
  wrap.insertAdjacentHTML('beforeend', `<div class="prefs-pop" role="dialog" aria-label="${esc(t('nav.prefs'))}">
    <fieldset><legend>${esc(t('lang.label'))}</legend>
      <div class="prefs-langs">${UI_LANGS.map((l) => `<label class="prefs-opt"><input type="radio" name="lang" value="${l}"${i18n.lang === l ? ' checked' : ''}><span lang="${l}">${esc(t('langname.' + l))}</span>${icon('check', 'icon-s prefs-tick')}</label>`).join('')}</div>
    </fieldset>
    <fieldset><legend>${esc(t('theme.label'))}</legend>
      <div class="segmented">${THEMES.map((id) => `<label><input type="radio" name="theme" value="${id}"${theme === id ? ' checked' : ''}><span>${esc(t('theme.' + id))}</span></label>`).join('')}</div>
    </fieldset>
  </div>`);
  btn.setAttribute('aria-expanded', 'true');
  const pop = wrap.querySelector('.prefs-pop');
  pop.querySelector('input:checked')?.focus();
  pop.addEventListener('change', (e) => {
    if (e.target.name === 'theme') { prefs.set({ theme: e.target.value }); setTheme(e.target.value); }
    if (e.target.name === 'lang') {
      prefs.set({ lang: e.target.value });
      i18n.lang = e.target.value;
      applyLang();
      closePrefs();
      route();
    }
  });
}
function closePrefs({ focus = false } = {}) {
  const pop = document.querySelector('.prefs-pop');
  if (!pop) return;
  const btn = pop.parentElement.querySelector('[data-act=prefs]');
  pop.remove();
  btn?.setAttribute('aria-expanded', 'false');
  if (focus) btn?.focus();
}

/* Reader settings: theme, text size, language. */
function openReaderSettings() {
  const theme = currentTheme();
  const size = fontSize();
  const swatch = (id) => `<label class="swatch swatch-${id}"><input type="radio" name="theme" value="${id}"${theme === id ? ' checked' : ''}><span class="swatch-face" aria-hidden="true">Аа</span><span>${esc(t('theme.' + id))}</span></label>`;
  openSheet(
    `<div class="sheet-head"><h2>${esc(t('reader.settings'))}</h2><button class="iconbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body settings">
       <fieldset><legend>${esc(t('theme.label'))}</legend><div class="swatches">${['light', 'sepia', 'dark'].map(swatch).join('')}</div></fieldset>
       <fieldset><legend>${esc(t('reader.font'))}</legend>
         <div class="stepper">
           <button class="iconbtn" data-font="-1" aria-label="${esc(t('reader.smaller'))}">${icon('minus')}</button>
           <span class="stepper-sample" style="font-size:${size}px">Аа</span>
           <button class="iconbtn" data-font="1" aria-label="${esc(t('reader.larger'))}">${icon('plus')}</button>
         </div>
       </fieldset>
       <fieldset><legend>${esc(t('lang.label'))}</legend>
         <div class="segmented">${UI_LANGS.map((l) => `<label><input type="radio" name="lang" value="${l}"${i18n.lang === l ? ' checked' : ''}><span lang="${l}">${esc(t('langname.' + l))}</span></label>`).join('')}</div>
       </fieldset>
     </div>`,
    {
      label: t('reader.settings'),
      onMount(d) {
        d.addEventListener('change', (e) => {
          if (e.target.name === 'theme') { prefs.set({ theme: e.target.value }); setTheme(e.target.value); }
          if (e.target.name === 'lang') {
            prefs.set({ lang: e.target.value });
            i18n.lang = e.target.value;
            applyLang();
            d.close();
            route();
          }
        });
        d.addEventListener('click', (e) => {
          const b = e.target.closest('[data-font]');
          if (!b) return;
          const i = FONT_STEPS.indexOf(fontSize());
          const next = FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, i + Number(b.dataset.font)))];
          prefs.set({ font: next });
          document.documentElement.style.setProperty('--read-size', next + 'px');
          d.querySelector('.stepper-sample').style.fontSize = next + 'px';
        });
      },
    },
  );
}

/* ---------------- the wallet ---------------- */

/** The one place money enters: a pack of test coins. */
/**
 * The test top-up, built like a payment screen: the amount large in dots, the packs as
 * one grouped list with a radio each, and one luminous button pinned at the foot.
 */
async function openTopUp() {
  const balance = wallet.balance();
  const start = COIN_PACKS[Math.min(1, COIN_PACKS.length - 1)];
  const amount = (n) => `<span class="dfig">${dotNumHtml(n, { cls: 'topup-dn', text: coinsText(n) })}<span class="dfig-unit" aria-hidden="true">${icon('coin', 'icon-s')}${esc(i18n.tp('unit.coins', n))}</span></span>`;
  const goLabel = (n) => `${esc(t('wallet.topUpBy'))} ${priceHtml(t, n)}${orb('plus')}`;
  const picked = await openSheet(
    `<div class="sheet-head topup-head"><button class="iconbtn sheet-back" data-close aria-label="${esc(t('reader.close'))}">${icon('back')}</button><h2>${esc(t('wallet.topUpTitle'))}</h2></div>
     <div class="sheet-body topup">
       <div class="topup-amount">
         <span class="dotfield" aria-hidden="true"></span>
         <p class="topup-figure" aria-live="polite">${amount(start)}</p>
         <span class="testtag">${esc(t('app.testMode'))}</span>
       </div>
       <p class="topup-text">${esc(t('wallet.topUpBody'))}</p>
       <div class="packs group" role="radiogroup" aria-label="${esc(t('wallet.topUpTitle'))}">
         ${COIN_PACKS.map((n) => `<label class="pack">
           <span class="pack-icon" aria-hidden="true">${icon('coin', 'icon-s')}</span>
           <span class="pack-text"><b>${esc(coinsText(n))}</b><i>${esc(t('wallet.after', { n: balance + n }))}</i></span>
           <input type="radio" name="pack" value="${n}"${n === start ? ' checked' : ''}><span class="radio" aria-hidden="true"></span>
         </label>`).join('')}
       </div>
       <div class="topup-go">
         <button class="btn btn-lumen btn-orb" data-act="topup-go" data-close="${start}" autofocus>${goLabel(start)}</button>
       </div>
     </div>`,
    {
      label: t('wallet.topUpTitle'),
      cls: 'vault on-vault sheet-money',
      onMount(d) {
        const go = d.querySelector('[data-act=topup-go]');
        const fig = d.querySelector('.topup-figure');
        d.querySelector('.packs').addEventListener('change', (e) => {
          const n = Number(e.target.value);
          go.dataset.close = String(n);
          go.innerHTML = goLabel(n);
          fig.innerHTML = amount(n);
        });
      },
    },
  );
  const n = Number(picked);
  if (!Number.isFinite(n) || n <= 0) return null;
  const r = await buyCoins({ provider, wallet, coins: n, title: t('wallet.topUpTitle') });
  if (r.status === 'paid') toast(t('wallet.topUpDone'));
  else if (r.status === 'failed') toast(t('buy.failed'));
  return r;
}

/**
 * The purse: the balance large in dots over a little light, the one luminous button
 * to top up (pinned to the foot of the screen on a phone), and every coin that moved
 * as one grouped list.
 */
function walletCard() {
  const balance = wallet.balance();
  const log = wallet.history();
  const rowIcon = (e) => e.kind === 'topup' ? icon('plus', 'icon-s')
    : e.kindOf === 'chapter' ? `<span class="wal-ch">${esc(String(e.chapterNumber ?? 1))}</span>`
    : icon('pages', 'icon-s');
  return `<section class="wal" aria-labelledby="wal-h">
    <div class="wal-card">
      <span class="dotfield" aria-hidden="true"></span>
      <h2 class="wal-h" id="wal-h">${esc(t('wallet.balance'))}</h2>
      <p class="wal-fig"><span class="dfig">${dotNumHtml(balance, { cls: 'wal-num', text: coinsText(balance) })}<span class="dfig-unit" aria-hidden="true">${icon('coin', 'icon-s')}${esc(i18n.tp('unit.coins', balance))}</span></span></p>
      <span class="testtag">${esc(t('app.testMode'))}</span>
      <p class="wal-note">${esc(t('wallet.note'))}</p>
    </div>
    <div class="wal-act">
      <button class="btn btn-lumen btn-orb" data-act="topup">${esc(t('wallet.topUp'))}${orb('plus')}</button>
    </div>
    <h2 class="shelf-h">${esc(t('wallet.history'))}</h2>
    ${log.length
      ? `<ul class="wal-log group">${log.map((e) => {
          const what = e.kind === 'topup' ? t('wallet.kind.topup')
            : e.kindOf === 'chapter' ? t('wallet.kind.chapter', { n: e.chapterNumber ?? 1 })
            : t('wallet.kind.story');
          const name = e.kind === 'topup' ? '' : String(e.title || e.slug || '');
          return `<li class="wal-row">
            <span class="wal-icon${e.delta > 0 ? ' is-plus' : ''}" aria-hidden="true">${rowIcon(e)}</span>
            <span class="wal-row-text"><b>${esc(name || what)}</b><i>${esc(name ? `${what} · ${i18n.date(e.at)}` : i18n.date(e.at))}</i></span>
            <span class="wal-delta${e.delta > 0 ? ' is-plus' : ''}">${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}${icon('coin', 'icon-xs')}</span>
          </li>`;
        }).join('')}</ul>`
      : `<p class="wal-empty">${esc(t('wallet.historyEmpty'))}</p>`}
    ${balance || log.length ? `<p class="reset-row"><button class="textlink" data-act="reset-wallet">${esc(t('wallet.reset'))}</button></p>` : ''}
  </section>`;
}

/* ---------------- cards ---------------- */

/** The gauge under a cover: how much of this story is free, as dots. Its word sits in the meta line. */
function cardGauge(s) {
  const total = pageCount(s);
  const own = owned(s.slug);
  const free = isPaidStory(s) ? freePages(s) : total;
  return meterHtml({ total, filled: own ? total : free, locked: own ? 0 : total - free, max: 12 });
}

/** The word that says what the card's dots count: «4 бесплатно», «Бесплатно» or «Куплено». */
function freeWord(s) {
  const own = owned(s.slug);
  const paid = isPaidStory(s);
  return {
    short: own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'),
    full: own ? t('catalog.owned') : paid ? t('story.freeLine', { n: freePages(s) }) : t('card.allFree'),
  };
}

function coverHtml(s, cls = 'cover', lazy = true) {
  return s.cover
    ? `<img class="${cls}" src="${esc(media(s.cover))}" alt="" width="600" height="900"${lazy ? ' loading="lazy"' : ''} decoding="async">`
    : blankCoverHtml(s, cls);
}

/**
 * A cover in its own light: the art floating over a soft glow taken from itself
 * (the blurred picture, or the story's spot colour when it has none). The one lit
 * object on a screen — the home spot, the debut shelf, the story page.
 */
function litHtml(s, { cls = '', href = '', inner = '' } = {}) {
  const tag = href ? 'a' : 'div';
  const attrs = href ? ` href="${href}" tabindex="-1" aria-hidden="true"` : '';
  return `<${tag} class="lit${cls ? ' ' + cls : ''}"${attrs} style="--spot:${spot(s)}">
    <span class="lit-glow" aria-hidden="true">${s.cover ? `<img src="${esc(media(s.cover))}" alt="" decoding="async">` : ''}</span>
    <span class="lit-card">${coverHtml(s, 'cover', false)}${inner}</span>
  </${tag}>`;
}

/**
 * Three figures, value over a small label: chapters (for a serial) or the free pages
 * (for a story without chapters), the length, and the price — or, when there is
 * nothing to pay, a word for the access the reader has.
 */
function trioHtml(s, { own = owned(s.slug), cls = '' } = {}) {
  const chs = chapterCount(s);
  const paid = isPaidStory(s);
  const items = [];
  if (chs > 1) items.push({ v: String(chs), label: i18n.tp('card.chapters', chs).replace(/^\d+\s*/, '') });
  items.push({ v: String(pageCount(s)), label: i18n.tp('unit.pages', pageCount(s)) });
  if (paid && !own) {
    if (chs <= 1) items.push({ v: String(freePages(s)), label: t('stat.free') });
    items.push({ v: `${s.price}${icon('coin', 'icon-s')}`, label: t('unit.price'), sr: priceText(t, s.price) });
  } else {
    items.push({ v: esc(own ? t('catalog.owned') : t('card.allFree')), label: t('stat.access'), word: true });
  }
  return `<dl class="trio${cls ? ' ' + cls : ''}">${items.slice(0, 3).map((x) => `<div class="trio-i"><dt>${esc(x.label)}</dt><dd${x.word ? ' class="is-word"' : ''}>${x.sr ? `<span aria-hidden="true">${x.v}</span><span class="sr-only">${esc(x.sr)}</span>` : x.v}</dd></div>`).join('')}</dl>`;
}

/**
 * A cover card: the cover, the title leading, the dot gauge as the signature, and
 * one meta line — the gauge's word, then the genre (or `meta`, e.g. a date). The
 * story's language is named only when it is not the interface's. Everything else
 * (status, updates, page counts) lives on the story page.
 */
function cardHtml(s, { meta = '', size = '' } = {}) {
  const prog = progress.get(s.slug);
  const total = pageCount(s);
  const bar = prog && total ? `<span class="cbar" aria-hidden="true"><span style="width:${Math.round(((prog.page + 1) / total) * 100)}%"></span></span>` : '';
  const done = completionOf(s) === 'complete'
    ? `<span class="cchip cchip-done">${icon('seal', 'icon-xs')}${esc(t('status.complete'))}</span>` : '';
  const word = freeWord(s);
  const rest = meta || `${esc(t('genre.' + s.genre))}${s.lang !== i18n.lang ? `<span class="dot" aria-hidden="true"></span>${esc(t('langshort.' + s.lang))}` : ''}`;
  return `<li class="card${size ? ' card-' + size : ''}" style="--spot:${spot(s)}">
    <a class="card-link" href="#/s/${encodeURIComponent(s.slug)}">
      <span class="card-cover">${coverHtml(s)}
        <span class="cbadge">${esc(t('type.' + storyType(s)))}</span>${done}${bar}
      </span>
      <span class="card-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="card-gauge">${cardGauge(s)}</span>
      <span class="card-meta"><span class="card-free${owned(s.slug) ? ' is-owned' : ''}" aria-hidden="true">${esc(word.short)}</span><span class="sr-only">${esc(word.full)}</span><span class="dot" aria-hidden="true"></span><span class="card-rest">${rest}</span></span>
    </a>
  </li>`;
}

/* ---------------- home ---------------- */

/**
 * Continue reading, given the weight a serial reader needs: which chapter, how
 * far in, and the way straight back to the page they stopped on.
 */
function contItem(s) {
  const prog = progress.get(s.slug);
  const acc = access(s.slug);
  const total = pageCount(s);
  const page = (prog?.page ?? 0) + 1;
  const read = Math.min(page, total);
  // Which chapter this reader stopped in is theirs to know: the reader wrote it down.
  const chapters = chapterCount(s) > 1 && prog?.chapter && prog?.chapters > 1;
  return `<li class="cont-item" style="--spot:${spot(s)}">
    <a class="cont-cover" href="#/s/${encodeURIComponent(s.slug)}" tabindex="-1" aria-hidden="true">${coverHtml(s, 'cover', false)}</a>
    <div class="cont-text">
      <h3 class="cont-title"><a href="#/s/${encodeURIComponent(s.slug)}" lang="${esc(s.lang)}">${esc(s.title)}</a></h3>
      <p class="cont-where">${chapters ? `<b>${esc(t('chapter.of', { n: prog.chapter, total: prog.chapters }))}</b><span class="dot" aria-hidden="true"></span>` : ''}${esc(t('card.at', { n: page, total }))}</p>
      <span class="cont-bar">${meterHtml({ total: Math.max(1, total), filled: read, locked: acc.owned ? 0 : paidPages(s), max: 16 })}</span>
    </div>
    <a class="btn btn-accent btn-sm cont-go" href="#/r/${encodeURIComponent(s.slug)}/${(prog?.page ?? 0) + 1}">${esc(t('story.continue', { n: page }))}${arrow()}</a>
  </li>`;
}

/**
 * The one moment of emphasis on the home page: a story given room — its cover large,
 * its title in the reading face, two lines about it, how much is free (or how far
 * this reader got), and the way in. A calm card, not a pale one: nothing is paid here.
 */
function spotHtml(s, kind) {
  const prog = progress.get(s.slug);
  const acc = access(s.slug);
  const own = acc.owned;
  const paid = isPaidStory(s);
  const total = pageCount(s);
  const resumeAt = prog ? clampReadable(s, prog.page, acc) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < total;
  const href = `#/s/${encodeURIComponent(s.slug)}`;
  const blurb = String(s.description || '').trim();
  const chs = chapterCount(s);
  const reading = kind === 'continue' && prog;
  const read = reading ? Math.min((prog.page ?? 0) + 1, total) : 0;
  const chapterWhere = reading && chs > 1 && prog.chapter && prog.chapters > 1;
  const meta = [t('genre.' + s.genre)];
  if (s.lang !== i18n.lang) meta.push(t('langshort.' + s.lang));
  const legendLeft = reading
    ? `${chapterWhere ? `${esc(t('chapter.of', { n: prog.chapter, total: prog.chapters }))} · ` : ''}${esc(t('card.at', { n: read, total }))}`
    : esc(own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'));
  return `<div class="spot litstage" style="--spot:${spot(s)}">
    <span class="dotfield" aria-hidden="true"></span>
    ${litHtml(s, { cls: 'spot-cover', href })}
    <div class="spot-head">
      <h3 class="spot-title"><a href="${href}" lang="${esc(s.lang)}">${esc(s.title)}</a></h3>
      ${s.author ? `<p class="spot-author">${esc(s.author)}</p>` : ''}
      <p class="spot-meta">${meta.map((x) => `<span>${esc(x)}</span>`).join('<span class="dot" aria-hidden="true"></span>')}</p>
    </div>
    ${trioHtml(s, { own, cls: 'spot-trio' })}
    <div class="spot-body">
      ${blurb ? `<p class="spot-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 220))}</p>` : ''}
      <div class="gauge spot-gauge">
        ${reading
          ? meterHtml({ total: Math.max(1, total), filled: read, locked: own ? 0 : paidPages(s), max: 18, cls: 'meter-lg' })
          : meterHtml({ total, filled: own || !paid ? total : freePages(s), locked: own || !paid ? 0 : paidPages(s), max: 18, cls: 'meter-lg' })}
        <p class="gauge-legend">
          <span><b>${legendLeft}</b></span>
          ${paid && !own ? `<span class="gauge-locked">${esc(t('story.paidShort', { n: paidPages(s) }))}</span>` : ''}
        </p>
      </div>
      <div class="spot-act">
        ${reading
          ? `<a class="btn btn-accent btn-orb" href="#/r/${encodeURIComponent(s.slug)}/${read}">${esc(t('story.continue', { n: read }))}${orb()}</a>`
          : `<a class="btn btn-accent btn-orb" href="#/r/${encodeURIComponent(s.slug)}/${canResume ? resumeAt + 1 : 1}">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}${orb()}</a>`}
        <a class="btn btn-quiet" href="${href}">${esc(t('story.tabAbout'))}</a>
      </div>
    </div>
  </div>`;
}

const rowTitle = (row) => (row.id === 'collection' ? row.collection.title : t('home.' + row.id));

function rowHead(id, title, { note = '', more = '', arrows = true, lang = '' } = {}) {
  return `<div class="row-head wrap">
      <div class="row-heading">
        <h2 id="${id}"${lang === null ? '' : ` lang="${esc(lang || i18n.lang)}"`}>${esc(title)}</h2>
        ${note ? `<p class="row-note">${esc(note)}</p>` : ''}
      </div>
      <div class="row-tools">
        ${more ? `<a class="row-more" href="${more}">${esc(t('home.seeAll'))}${arrow()}</a>` : ''}
        ${arrows ? `<button class="row-arrow" data-scroll="-1" aria-label="${esc(t('home.scrollPrev'))}" tabindex="-1">${icon('back', 'icon-s')}</button>
        <button class="row-arrow" data-scroll="1" aria-label="${esc(t('home.scrollNext'))}" tabindex="-1">${icon('next', 'icon-s')}</button>` : ''}
      </div>
    </div>`;
}

/** The section that holds the spot when it is the reader's own: the story, then the others in progress. */
function continueHtml(spotted) {
  return `<section class="row row-continue row-spot" aria-labelledby="row-continue">
    ${rowHead('row-continue', t('home.continue'), { arrows: false })}
    <div class="wrap">${spotHtml(spotted.story, 'continue')}</div>
    ${spotted.others.length ? `<ul class="cont-list wrap">${spotted.others.map(contItem).join('')}</ul>` : ''}
  </section>`;
}

function rowHtml(row, spotted) {
  const note = row.id === 'collection' ? String(row.collection.note || '') : '';
  const more = { new: '#/catalog?sort=new', updated: '#/catalog?sort=updated' }[row.id];
  const items = row.items.map((s) => {
    if (row.id === 'updated') return cardHtml(s, { meta: `<span aria-hidden="true">${esc(i18n.date(s.updatedAt))}</span><span class="sr-only">${esc(t('card.updated', { date: i18n.date(s.updatedAt) }))}</span>` });
    return cardHtml(s, { size: row.id === 'popular' || row.id === 'collection' ? 'lg' : '' });
  }).join('');
  const id = `row-${row.id}${row.collection ? '-' + row.collection.id : ''}`;
  return `<section class="row row-${row.id}${row.withSpot ? ' row-spot' : ''}" aria-labelledby="${id}">
    ${rowHead(id, rowTitle(row), { note, more, arrows: items.length > 0, lang: row.id === 'collection' ? null : '' })}
    ${row.withSpot ? `<div class="wrap">${spotHtml(spotted.story, spotted.kind)}</div>` : ''}
    ${items ? `<ul class="strip">${items}</ul>` : ''}
  </section>`;
}

/** Genres as a compact way into the catalog: name, count and a small fan of covers. */
function genresHtml(genres, total) {
  // Tiles of one story each are a list, not a way in: they wait until a genre holds two.
  if (genres.length < 2 || !genres.some((g) => g.count > 1)) return '';
  const tile = (g) => `<li><a class="gtile" href="#/catalog?genre=${g.genre}">
      <span class="gtile-text"><b>${esc(t('genre.' + g.genre))}</b><span>${esc(i18n.tp('catalog.count', g.count))}</span></span>
      <span class="gtile-fan" aria-hidden="true">${g.items.map((s) => `<span class="gtile-cover" style="--spot:${spot(s)}">${coverHtml(s, 'cover')}</span>`).join('')}</span>
    </a></li>`;
  return `<section class="row row-genres" aria-labelledby="row-genres">
    ${rowHead('row-genres', t('home.genres'), { arrows: false })}
    <ul class="gtiles wrap">
      ${genres.map(tile).join('')}
      <li><a class="gtile gtile-all" href="#/catalog">
        <span class="gtile-text"><b>${esc(t('home.allStories'))}</b><span>${esc(i18n.tp('catalog.count', total))}</span></span>
        ${arrow()}
      </a></li>
    </ul>
  </section>`;
}

/**
 * A shelf with one, two or three stories on it. A strip of one card looks like a
 * mistake, so the few stories there are get shown whole: cover, blurb, how much is
 * free, and the way in.
 */
function debutItem(s) {
  const prog = progress.get(s.slug);
  const acc = access(s.slug);
  const own = acc.owned;
  const paid = isPaidStory(s);
  const total = pageCount(s);
  const resumeAt = prog ? clampReadable(s, prog.page, acc) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < total;
  const href = `#/s/${encodeURIComponent(s.slug)}`;
  const blurb = String(s.description || '').trim();
  const chs = chapterCount(s);
  return `<li class="debut-item litstage" style="--spot:${spot(s)}">
    <span class="dotfield" aria-hidden="true"></span>
    ${litHtml(s, { cls: 'debut-cover', href, inner: `<span class="cbadge">${esc(t('type.' + storyType(s)))}</span>` })}
    <div class="debut-head">
      <h3 class="debut-title"><a href="${href}" lang="${esc(s.lang)}">${esc(s.title)}</a></h3>
      ${s.author ? `<p class="debut-author">${esc(s.author)}</p>` : ''}
      <p class="debut-tags"><span class="pilltag">${esc(t('genre.' + s.genre))}</span><span class="pilltag">${esc(t('status.' + completionOf(s)))}</span></p>
    </div>
    ${trioHtml(s, { own, cls: 'debut-trio' })}
    <div class="debut-body">
      ${blurb ? `<p class="debut-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 180))}</p>` : ''}
      <div class="gauge debut-gauge">
        ${meterHtml({ total, filled: own ? total : paid ? freePages(s) : total, locked: own || !paid ? 0 : paidPages(s), cls: 'meter-lg' })}
        <p class="gauge-legend">
          <span><b>${esc(own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'))}</b></span>
          ${paid && !own ? `<span class="gauge-locked">${esc(t('story.paidShort', { n: paidPages(s) }))}</span>` : ''}
        </p>
      </div>
    </div>
    <div class="debut-act">
      <a class="btn btn-accent btn-orb" href="#/r/${encodeURIComponent(s.slug)}/${canResume ? resumeAt + 1 : 1}">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}${orb()}</a>
      <a class="btn btn-quiet" href="${href}">${esc(t('story.tabAbout'))}</a>
    </div>
  </li>`;
}

function debutShelf(entries) {
  return `<section class="debut wrap" aria-labelledby="debut-h">
    <h2 class="debut-h" id="debut-h">${esc(t('home.shelf'))}</h2>
    <ul class="debut-list">${sortCatalog(entries, 'shelf').map(debutItem).join('')}</ul>
  </section>`;
}

function emptyShelf() {
  return `<section class="shelf-empty wrap" aria-labelledby="empty-title">
    <span class="dotfield" aria-hidden="true"></span>
    <svg class="shelf-art" viewBox="0 0 320 150" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-linecap="round">
        <path d="M20 118h280" stroke-width="3"/>
        <path d="M40 118v16M280 118v16" stroke-width="3"/>
        <rect x="62" y="44" width="34" height="74" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
        <rect x="104" y="58" width="30" height="60" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
        <rect x="142" y="36" width="36" height="82" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
      </g>
      <svg class="shelf-lark" x="206" y="52" width="66" height="66" viewBox="0 0 32 32"><use href="assets/icons.svg#mark"/></svg>
    </svg>
    <h1 id="empty-title"><span class="lead-a">${esc(t('home.emptyTitle'))}</span></h1>
    <p>${esc(t('home.emptyBody'))}</p>
  </section>`;
}

async function viewHome() {
  const cat = await loadCatalog();
  const bySlug = new Map(cat.stories.map((s) => [s.slug, s]));
  const reading = progress.all().filter((p) => (p.page > 0 || owned(p.slug)) && !isFinished(bySlug.get(p.slug), p));
  const few = cat.stories.length <= 3;
  const home = few ? null : homeLayout(cat.stories, { reading, collections: cat.collections || [] });
  app.innerHTML = `${topbar('home')}
  <main class="home">
    ${cat.stories.length
      ? `<div class="masthead wrap"><span class="dotfield" aria-hidden="true"></span><h1><span class="lead-a">${esc(t('home.leadA'))}</span><span class="lead-b">${esc(t('home.leadB'))}</span></h1></div>${
          few ? debutShelf(cat.stories)
          : `${home.spot.kind === 'continue' || home.spot.kind === 'shelf' ? (home.spot.kind === 'continue' ? continueHtml(home.spot) : `<section class="row row-spot" aria-label="${esc(home.spot.story.title)}"><div class="wrap">${spotHtml(home.spot.story, 'shelf')}</div></section>`) : ''}${
            home.rows.map((r) => rowHtml(r, home.spot)).join('')}${genresHtml(home.genres, cat.stories.length)}`}`
      : emptyShelf()}
  </main>
  ${footer()}`;
  bindStrips();
}

function bindStrips() {
  for (const row of app.querySelectorAll('.row')) {
    const strip = row.querySelector('.strip');
    const prev = row.querySelector('[data-scroll="-1"]');
    const next = row.querySelector('[data-scroll="1"]');
    if (!strip || !prev || !next) continue;
    const update = () => {
      prev.disabled = strip.scrollLeft < 4;
      next.disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 4;
      row.classList.toggle('is-static', prev.disabled && next.disabled);
    };
    strip.addEventListener('scroll', update, { passive: true });
    row.querySelectorAll('[data-scroll]').forEach((b) => b.addEventListener('click', () => {
      strip.scrollBy({ left: Number(b.dataset.scroll) * strip.clientWidth * 0.85, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }));
    update();
  }
}

/* ---------------- search popover (top bar) ---------------- */

async function onTopSearch(input) {
  const pop = input.form.querySelector('.search-pop');
  const q = input.value.trim();
  if (document.body.dataset.view === 'catalog') {
    filters.q = input.value;
    const own = app.querySelector('#cat-q');
    if (own) own.value = input.value;
    drawGridFn?.();
    return;
  }
  if (!q) { pop.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
  const cat = await loadCatalog();
  const hits = filterCatalog(cat.stories, { q }).slice(0, 6);
  pop.innerHTML = hits.length
    ? `<ul>${hits.map((s) => `<li><a class="hit" href="#/s/${encodeURIComponent(s.slug)}">${coverHtml(s, 'hit-cover')}<span class="hit-text"><span class="hit-title" lang="${esc(s.lang)}">${esc(s.title)}</span><span class="hit-meta">${esc(t('type.' + storyType(s)))} · ${esc(t('genre.' + s.genre))}</span></span></a></li>`).join('')}</ul>
       <a class="hit-all" href="#/catalog?q=${encodeURIComponent(q)}">${esc(t('search.all'))}${arrow()}</a>`
    : `<p class="hit-none">${esc(t('search.none'))}</p>`;
  pop.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'top-q') onTopSearch(e.target);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-search]');
  if (!f) return;
  e.preventDefault();
  const q = f.querySelector('input').value.trim();
  if (document.body.dataset.view === 'catalog') return;
  location.hash = `#/catalog${q ? '?q=' + encodeURIComponent(q) : ''}`;
});

/* ---------------- catalog ---------------- */

const EMPTY_FILTERS = { q: '', genre: '', lang: '', type: '', free: '', completion: '', sort: 'shelf' };
const filters = { ...EMPTY_FILTERS };
let drawGridFn = null;

function chipGroup(name, label, values, labelOf) {
  if (values.length < 2 && !filters[name]) return '';
  return `<fieldset class="fgroup"><legend>${esc(label)}</legend><div class="chips">
    <button class="chip" data-filter="${name}" data-value="" aria-pressed="${!filters[name]}">${esc(t('catalog.all'))}</button>
    ${values.map((v) => `<button class="chip" data-filter="${name}" data-value="${esc(v)}" aria-pressed="${filters[name] === v}">${esc(labelOf(v))}</button>`).join('')}
  </div></fieldset>`;
}

function activeFilterCount() {
  return ['genre', 'lang', 'type', 'free', 'completion'].filter((k) => filters[k]).length;
}

async function viewCatalog(query) {
  const cat = await loadCatalog();
  if (query) {
    Object.assign(filters, EMPTY_FILTERS);
    for (const k of ['q', 'genre', 'lang', 'type', 'free', 'completion', 'sort']) if (query.has(k)) filters[k] = query.get(k);
  }
  if (!SORTS.includes(filters.sort)) filters.sort = 'shelf';
  const f = facets(cat.stories);
  const empty = !cat.stories.length;
  const wide = matchMedia('(min-width: 900px)').matches;
  app.innerHTML = `${topbar('catalog')}
  <main class="catalog wrap">
    <div class="cat-head">
      <span class="dotfield" aria-hidden="true"></span>
      <h1>${esc(t('catalog.title'))}</h1>
      ${empty ? '' : `<div class="cat-head-row">
        <span class="dfig cat-count" id="cat-count"></span>
        <label class="cat-sort"><span class="sr-only">${esc(t('catalog.sort'))}</span>
          <select name="sort">${SORTS.map((s) => `<option value="${s}"${filters.sort === s ? ' selected' : ''}>${esc(t('sort.' + s))}</option>`).join('')}</select>${icon('chevron', 'icon-s')}
        </label>
      </div>`}
    </div>
    <div class="cat-body${empty ? ' is-empty' : ''}">
      ${empty ? '' : `<aside class="fpanel" aria-label="${esc(t('catalog.filters'))}">
        <label class="search cat-search">${icon('search', 'icon-s')}<span class="sr-only">${esc(t('nav.search'))}</span>
          <input id="cat-q" type="search" value="${esc(filters.q)}" placeholder="${esc(t('search.placeholder'))}" autocomplete="off" enterkeyhint="search">
        </label>
        <details class="fbox"${wide || activeFilterCount() ? ' open' : ''}>
          <summary>${icon('sliders', 'icon-s')}<span>${esc(t('catalog.filters'))}</span><span class="fcount" id="fcount"></span>${icon('chevron', 'icon-s fchev')}</summary>
          <div class="fbody">
            ${chipGroup('genre', t('catalog.genre'), f.genres, (v) => t('genre.' + v))}
            ${chipGroup('completion', t('catalog.status'), f.completions, (v) => t('status.' + v))}
            ${chipGroup('type', t('catalog.type'), f.types, (v) => t('type.' + v))}
            ${chipGroup('lang', t('catalog.lang'), f.langs, (v) => t('langname.' + v))}
            <fieldset class="fgroup"><legend>${esc(t('catalog.freePages'))}</legend><div class="chips">
              ${['', ...FREE_STEPS].map((v) => `<button class="chip" data-filter="free" data-value="${v}" aria-pressed="${filters.free === v}">${esc(t(v === '' ? 'catalog.freeAny' : v === 'all' ? 'catalog.freeAll' : 'catalog.free' + v))}</button>`).join('')}
            </div></fieldset>
            <button class="textlink freset" data-act="reset" hidden>${esc(t('catalog.reset'))}</button>
          </div>
        </details>
      </aside>`}
      <section class="cat-results" aria-live="polite">
        <ul class="grid" id="grid"></ul>
        <div class="empty" id="empty" hidden>
          ${empty ? `<p>${esc(t('catalog.emptyShelf'))}</p>` : `<p>${esc(t('catalog.empty'))}</p><button class="btn btn-quiet" data-act="reset">${esc(t('catalog.reset'))}</button>`}
        </div>
      </section>
    </div>
  </main>
  ${footer()}`;

  const drawGrid = () => {
    const list = sortCatalog(filterCatalog(cat.stories, filters), filters.sort);
    app.querySelector('#grid').innerHTML = list.map((s) => cardHtml(s)).join('');
    app.querySelector('#empty').hidden = list.length > 0;
    if (empty) return;
    app.querySelector('#cat-count').innerHTML = list.length
      ? `${dotNumHtml(list.length, { text: i18n.tp('catalog.count', list.length) })}<span class="dfig-unit" aria-hidden="true">${esc(i18n.tp('catalog.count', list.length).replace(/^\d+\s*/, ''))}</span>`
      : '';
    const n = activeFilterCount();
    app.querySelector('#fcount').textContent = n ? String(n) : '';
    app.querySelector('.freset').hidden = !n && !filters.q;
  };
  drawGrid();
  drawGridFn = drawGrid;
  if (empty) return;

  app.querySelector('#cat-q').addEventListener('input', (e) => {
    filters.q = e.target.value;
    const top = document.getElementById('top-q');
    if (top) top.value = filters.q;
    drawGrid();
  });
  app.querySelector('select[name=sort]').addEventListener('change', (e) => { filters.sort = e.target.value; drawGrid(); });
  if (query?.has('focus')) {
    const own = app.querySelector('.cat-search');
    (getComputedStyle(own).display !== 'none' ? own.querySelector('input') : document.getElementById('top-q'))?.focus();
  }
}

app.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (chip && drawGridFn) {
    const name = chip.dataset.filter;
    filters[name] = chip.dataset.value;
    app.querySelectorAll(`[data-filter=${name}]`).forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.value === filters[name])));
    drawGridFn();
  }
  if (e.target.closest('[data-act=reset]')) {
    Object.assign(filters, EMPTY_FILTERS);
    viewCatalog();
  }
});

/* ---------------- title page ---------------- */

function facts(s) {
  const chs = chapterCount(s);
  const rows = [
    ['story.type', esc(t('type.' + storyType(s)))],
    ['catalog.status', esc(t('status.' + completionOf(s)))],
    ['story.genre', esc(t('genre.' + s.genre))],
    ['story.lang', esc(t('langname.' + s.lang))],
  ];
  if (chs > 1) rows.push(['story.chapterCount', String(chs)]);
  rows.push(['story.length', esc(t('pages', { n: pageCount(s) }))]);
  rows.push(['story.free', isPaidStory(s) ? esc(t('pages', { n: freePages(s) })) : esc(t('card.allFree'))]);
  if (isPaidStory(s)) rows.push(['story.price', priceHtml(t, s.price, s.currency)]);
  if (s.createdAt) rows.push(['story.added', esc(i18n.date(s.createdAt))]);
  if (wasUpdated(s)) rows.push(['story.updated', esc(i18n.date(s.updatedAt))]);
  return `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

/** The vault strip that says where the paid part starts. One per screen, by design. */
function gateRow(s, { chapters = false } = {}) {
  const own = owned(s.slug);
  const rest = paidPages(s);
  return `<li class="pgate vault on-vault${own ? ' is-open' : ''}">
    <span class="pgate-icon">${icon(own ? 'unlock' : 'lock', 'icon-s')}</span>
    <span class="pgate-text"><b>${esc(chapters && !own ? t('paywall.title') : t('story.paidPart', { rest: t('pages', { n: rest }) }))}</b><span>${esc(t(own ? 'story.ownedHint' : 'story.paidHint'))}</span></span>
    ${own ? '' : `<span class="pgate-price">${priceHtml(t, s.price, s.currency)}</span>`}
  </li>`;
}

/** The flat page list: what a story with no chapters has always shown. */
function pageRows(s, chapter, { gate = true, acc = access(s.slug) } = {}) {
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const paid = isPaidStory(s);
  let out = '';
  for (let i = 0; i < chapter.pageCount; i++) {
    const n = chapter.first + i;
    if (gate && paid && i === chapter.freeUntil && chapter.freeUntil > 0) out += gateRow(s);
    const locked = !chapterUnlocked(chapter, acc) && i >= chapter.freeUntil;
    const p = chapter.pages[i];
    const label = locked ? esc(t('story.page', { n: n + 1 })) : esc(excerpt(p.text, 84) || t('story.page', { n: n + 1 }));
    const end = locked
      ? `<span class="prow-end">${icon('lock', 'icon-s', t('story.locked'))}</span>`
      : `<span class="prow-end">${p.image ? icon('image', 'icon-s', t('story.withImage')) : ''}${n <= readUpTo ? icon('check', 'icon-s prow-check', t('story.mapRead')) : ''}</span>`;
    const inner = `<span class="prow-n">${n + 1}</span><span class="prow-text" lang="${esc(s.lang)}">${label}</span>${end}`;
    out += `<li class="prow${locked ? ' is-locked' : ''}${n <= readUpTo ? ' is-read' : ''}">${locked ? `<span class="prow-in">${inner}</span>` : `<a class="prow-in" href="#/r/${encodeURIComponent(s.slug)}/${n + 1}">${inner}</a>`}</li>`;
  }
  return out;
}

function pagesList(s) {
  const [one] = chaptersOf(s);
  const paid = isPaidStory(s);
  // freeUntil 0 puts the gate before the first page, where the loop cannot place it.
  const head = paid && one.freeUntil === 0 ? gateRow(s) : '';
  return `<ol class="plist">${head}${pageRows(s, one)}</ol>`;
}

/** The chapter list: number, title, pages, free or locked with its price, and where you are. */
function chapterList(s) {
  const chs = chaptersOf(s);
  if (chs.length === 1 && chs[0].implicit) return pagesList(s);
  const acc = access(s.slug);
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const firstLocked = chs.find((c) => !chapterUnlocked(c, acc));
  let out = '';
  for (const ch of chs) {
    const open = chapterUnlocked(ch, acc);
    if (!open && firstLocked === ch) out += gateRow(s, { chapters: true });
    const last = ch.first + ch.pageCount - 1;
    const read = ch.pageCount > 0 && readUpTo >= last;
    const here = !read && readUpTo >= ch.first && readUpTo <= last;
    const mark = read ? `<span class="chrow-mark">${icon('check', 'icon-s', t('chapter.read'))}</span>`
      : here ? `<span class="chrow-mark is-here">${esc(t('chapter.here'))}</span>`
      : '';
    const state = open
      ? (ch.free ? `<span class="chrow-free">${esc(t('chapter.free'))}</span>` : `<span class="chrow-open">${icon('unlock', 'icon-xs')}${esc(t('chapter.open'))}</span>`)
      : `<span class="chrow-price">${icon('lock', 'icon-xs')}${priceHtml(t, ch.price, 'coin')}</span>`;
    const resume = here && readUpTo > ch.first ? readUpTo + 1 : ch.first + 1;
    out += `<li class="chrow${open ? '' : ' is-locked'}${read ? ' is-read' : ''}${here ? ' is-here' : ''}">
      <details class="chbox">
        <summary class="chrow-in">
          <span class="chrow-n">${ch.number}</span>
          <span class="chrow-text">
            <span class="chrow-title" lang="${esc(s.lang)}">${esc(ch.title.trim() || t('chapter.untitled'))}</span>
            <span class="chrow-meta">${esc(t('pages', { n: ch.pageCount }))}<span class="dot" aria-hidden="true"></span>${state}</span>
          </span>
          ${mark}
          ${icon('chevron', 'icon-s chrow-chev')}
        </summary>
        <div class="chbody">
          ${open && ch.pageCount
            ? `<ol class="plist">${pageRows(s, ch, { gate: false, acc })}</ol>`
            : `<p class="chbody-note">${esc(open ? t('chapter.empty') : t('story.paidHint'))}</p>`}
          ${open && !ch.pageCount ? '' : `<a class="btn btn-quiet btn-sm chbody-go" href="#/r/${encodeURIComponent(s.slug)}/${resume}">${esc(open ? (here && readUpTo > ch.first ? t('story.continue', { n: resume }) : t('chapter.start')) : t('paywall.unlockChapter'))}${arrow()}</a>`}
        </div>
      </details>
    </li>`;
  }
  return `<ol class="chlist">${out}</ol>`;
}

function similarRow(entries, s) {
  const like = similarStories(entries, s, { limit: 8 });
  // A strip holding one card looks like a mistake; two is the smallest honest row.
  if (like.length < 2) return '';
  return `<section class="row row-similar" aria-labelledby="row-similar">
    ${rowHead('row-similar', t('story.similar'))}
    <ul class="strip">${like.map((x) => cardHtml(x)).join('')}</ul>
  </section>`;
}

async function viewStory(slug) {
  const cat = await loadCatalog();
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const acc = access(slug);
  const own = acc.owned;
  const prog = progress.get(slug);
  const paid = isPaidStory(s);
  const resumeAt = prog ? clampReadable(s, prog.page, acc) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < pageCount(s);
  const tags = (s.tags || []).filter(Boolean);
  const chs = chaptersOf(s);
  const chapters = !(chs.length === 1 && chs[0].implicit);
  const openChapters = chs.filter((c) => chapterUnlocked(c, acc)).length;
  app.innerHTML = `${topbar()}
  <div class="tpage" style="--spot:${spot(s)}">
    <div class="tp-backdrop" aria-hidden="true">${s.cover ? `<img src="${esc(media(s.cover))}" alt="">` : ''}<span class="dotfield"></span></div>
    <div class="tp-head wrap">
      ${litHtml(s, { cls: 'tp-cover', inner: own ? `<span class="cchip cchip-owned">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>` : '' })}
      <div class="tp-info">
        <h1 class="tp-title" lang="${esc(s.lang)}">${esc(s.title)}</h1>
        ${s.author ? `<p class="tp-author">${esc(s.author)}</p>` : ''}
        ${wasUpdated(s) ? `<p class="tp-upd">${icon('clock', 'icon-xs')}${esc(t('card.updatedShort', { date: i18n.date(s.updatedAt) }))}</p>` : ''}
      </div>
      <p class="tp-badges"><span class="pilltag">${esc(t('type.' + storyType(s)))}</span><span class="pilltag pilltag-state">${icon(completionOf(s) === 'complete' ? 'seal' : 'clock', 'icon-xs')}${esc(t('status.' + completionOf(s)))}</span><span class="pilltag">${esc(t('genre.' + s.genre))}</span><span class="pilltag">${esc(t('langshort.' + s.lang))}</span></p>
      ${trioHtml(s, { own, cls: 'tp-trio' })}
      <div class="tp-deal vault on-vault">
        <span class="dotfield" aria-hidden="true"></span>
        <div class="gauge tp-gauge">
          <p class="gauge-legend">
            <span><b>${esc(chapters
              ? (openChapters === chs.length ? t('catalog.owned') : i18n.tp('library.chaptersOwned', openChapters))
              : own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'))}</b></span>
            ${paid && !own ? `<span class="gauge-locked">${esc(chapters ? i18n.tp('chapter.lockedN', chs.length - openChapters) : t('story.paidShort', { n: paidPages(s) }))}</span>` : ''}
          </p>
          ${chapters
            ? meterHtml({ total: chs.length, filled: openChapters, locked: chs.length - openChapters, cls: 'meter-lg' })
            : meterHtml({ total: pageCount(s), filled: own ? pageCount(s) : freePages(s), locked: own || !paid ? 0 : paidPages(s), cls: 'meter-lg' })}
        </div>
        <div class="tp-actions">
          <a class="btn btn-accent btn-orb" href="#/r/${encodeURIComponent(slug)}/${canResume ? resumeAt + 1 : 1}" data-act="read">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}${orb()}</a>
          ${paid && !own ? `<button class="btn btn-quiet" data-act="buy">${t('story.buy', { price: priceHtml(t, s.price, s.currency) })}</button>` : ''}
          ${paid && !own ? `<span class="testtag">${esc(t('app.testMode'))}</span>` : ''}
          ${canResume ? `<a class="textlink" href="#/r/${encodeURIComponent(slug)}/1">${esc(t('story.restart'))}</a>` : ''}
        </div>
      </div>
    </div>
    <div class="tp-body wrap">
      <div class="tabs" role="tablist" aria-label="${esc(s.title)}">
        <button role="tab" id="tab-about" aria-controls="panel-about" aria-selected="true" data-tab="about">${esc(t('story.tabAbout'))}</button>
        <button role="tab" id="tab-pages" aria-controls="panel-pages" aria-selected="false" tabindex="-1" data-tab="pages">${esc(chapters ? t('story.tabChapters') : t('story.tabPages'))}<span class="tab-n">${chapters ? chs.length : pageCount(s)}</span></button>
      </div>
      <section class="tpanel" role="tabpanel" id="panel-about" aria-labelledby="tab-about">
        ${String(s.description || '').trim() ? `<div class="desc-wrap">
          <p class="desc" id="desc" lang="${esc(s.lang)}">${esc(s.description)}</p>
          <button class="textlink desc-more" data-act="more" aria-controls="desc" aria-expanded="false" hidden>${esc(t('story.more'))}</button>
        </div>` : ''}
        ${tags.length ? `<ul class="tags" aria-label="${esc(t('story.tags'))}">${tags.map((x) => `<li><a class="pilltag tag" href="#/catalog?q=${encodeURIComponent(x)}" lang="${esc(s.lang)}">${esc(x)}</a></li>`).join('')}</ul>` : ''}
        ${facts(s)}
      </section>
      <section class="tpanel" role="tabpanel" id="panel-pages" aria-labelledby="tab-pages" hidden>
        ${chapterList(s)}
      </section>
    </div>
    ${similarRow(cat.stories, s)}
  </div>
  ${footer()}`;

  const desc = app.querySelector('#desc');
  const more = app.querySelector('[data-act=more]');
  if (desc && more) {
    requestAnimationFrame(() => { if (desc.scrollHeight > desc.clientHeight + 2) more.hidden = false; });
    more.addEventListener('click', () => {
      const open = desc.classList.toggle('is-open');
      more.setAttribute('aria-expanded', String(open));
      more.textContent = t(open ? 'story.less' : 'story.more');
    });
  }

  const tabs = [...app.querySelectorAll('[role=tab]')];
  const select = (tab, focus) => {
    for (const x of tabs) {
      const on = x === tab;
      x.setAttribute('aria-selected', String(on));
      x.tabIndex = on ? 0 : -1;
      app.querySelector('#' + x.getAttribute('aria-controls')).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true); }
    });
  });

  app.querySelector('[data-act=buy]')?.addEventListener('click', async () => {
    if (await buyWholeStory(s)) viewStory(slug);
  });
  bindStrips();
}

/**
 * Buying the whole story spends coins; when there are not enough, the reader is
 * offered the test top-up and the purchase goes through straight after.
 */
async function buyWholeStory(s) {
  let r = buyStory({ wallet, store: purchases, story: s });
  if (r.status === 'short') {
    toast(i18n.tp('paywall.short', r.need));
    const top = await openTopUp();
    if (top?.status !== 'paid') return false;
    r = buyStory({ wallet, store: purchases, story: s });
    if (r.status === 'short') { toast(i18n.tp('paywall.short', r.need)); return false; }
  }
  if (r.status === 'paid') toast(t(chapterCount(s) > 1 ? 'buy.storyDone' : 'buy.done'));
  return r.status === 'paid' || r.status === 'already';
}

function viewNotFound() {
  app.innerHTML = `${topbar()}<main class="wrap"><div class="empty empty-page"><p>${esc(t('story.notFound'))}</p><a class="btn btn-accent" href="#/catalog">${esc(t('story.toCatalog'))}</a></div></main>`;
}

/* ---------------- reader ---------------- */

let cleanupReader = null;

function leafHtml(story, slot, acc) {
  const chs = chaptersOf(story);
  const ch = chs[slot.ci ?? 0] || chs[0];
  if (slot.type === 'page') {
    const p = ch.pages[slot.pi ?? 0] || { text: '', image: '' };
    const title = ch.title.trim();
    const head = slot.index === 0
      ? `<header class="opening"><p class="opening-mark">${icon('mark', 'icon-s')}</p><h1 lang="${esc(story.lang)}">${esc(story.title)}</h1>${chs.length > 1 && !ch.implicit ? `<p class="opening-ch">${esc(t('chapter.n', { n: 1 }))}${title ? ' · ' + esc(title) : ''}</p>` : ''}</header>`
      : '';
    return `<div class="leaf-inner">
      ${head}
      ${p.image ? `<figure class="plate"><img src="${esc(media(p.image))}" alt="${esc(p.alt || '')}" width="1200" height="800" decoding="async"></figure>` : ''}
      <div class="prose${slot.index === 0 ? ' prose-first' : ''}" lang="${esc(story.lang)}">${renderPageText(p.text)}</div>
      <p class="folio-num" aria-hidden="true">${slot.index + 1}</p>
    </div>`;
  }
  if (slot.type === 'chapter') {
    const title = ch.title.trim();
    return `<div class="leaf-inner chcard">
      <span class="chcard-num">${dotNumHtml(ch.number, { text: t('chapter.n', { n: ch.number }) })}<span class="chcard-unit" aria-hidden="true">${esc(i18n.tp('card.chapters', 1).replace(/^\d+\s*/, ''))}</span></span>
      <h2 class="chcard-title" lang="${esc(story.lang)}">${esc(title || t('chapter.untitled'))}</h2>
      <p class="chcard-meta">${esc(t('pages', { n: ch.pageCount }))}${ch.free ? '' : chapterUnlocked(ch, acc) ? ` · ${esc(t('chapter.open'))}` : ` · ${esc(t('chapter.locked'))}`}</p>
      <span class="chcard-rule" aria-hidden="true"></span>
    </div>`;
  }
  if (slot.type === 'paywall') {
    const openChapters = chs.filter((c) => chapterUnlocked(c, acc)).length;
    const perChapter = chs.filter((c) => !c.free).reduce((n, c) => n + c.price, 0);
    const balance = wallet.balance();
    const short = Math.max(0, ch.price - balance);
    const flat = chs.length === 1 && chs[0].implicit;
    const rest = flat ? paidPages(story) : ch.pageCount - ch.freeUntil;
    return `<div class="leaf-inner paywall">
      <div class="pw-card vault on-vault${flat ? '' : ' pw-card-chapter'}">
        <span class="dotfield" aria-hidden="true"></span>
        <div class="pw-art" aria-hidden="true">
          ${story.cover ? `<img class="pw-bg" src="${esc(media(story.cover))}" alt=""><img class="pw-cover" src="${esc(media(story.cover))}" alt="">` : ''}
          <span class="pw-lock"><svg viewBox="0 0 24 24"><path class="pw-shackle" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2" fill="currentColor"/></svg></span>
        </div>
        <h2 class="pw-title">${esc(flat ? t('paywall.title') : t('paywall.chapterTitle'))}</h2>
        ${flat ? '' : `<p class="pw-ch" lang="${esc(story.lang)}">${esc(t('chapter.n', { n: ch.number }))}${ch.title.trim() ? ' · ' + esc(ch.title.trim()) : ''}</p>`}
        <p class="pw-body">${esc(flat ? t('paywall.body', { rest: t('pages', { n: rest }) }) : t('paywall.chapterBody', { n: ch.number }))}</p>
        <p class="pw-rest"><span class="dfig">${dotNumHtml((flat ? story.price : ch.price), { cls: 'pw-price', text: priceText(t, (flat ? story.price : ch.price)) })}<span class="dfig-unit" aria-hidden="true">${icon('coin', 'icon-s')}${esc(i18n.tp('unit.coins', (flat ? story.price : ch.price)))}</span></span></p>
        <p class="pw-balance">${esc(t('wallet.balance'))}: <b>${esc(coinsText(balance))}</b>${short ? `<span class="pw-short">${esc(i18n.tp('paywall.short', short))}</span>` : ''}</p>
        <div class="gauge pw-gauge">
          <p class="gauge-legend">
            <span><b>${esc(flat ? t('card.free', { n: freePages(story) }) : i18n.tp('library.chaptersOwned', openChapters))}</b></span>
            <span class="gauge-locked">${esc(flat ? t('story.paidShort', { n: rest }) : i18n.tp('chapter.lockedN', chs.length - openChapters))}</span>
          </p>
          ${flat
            ? meterHtml({ total: pageCount(story), filled: freePages(story), locked: rest, cls: 'meter-lg' })
            : meterHtml({ total: chs.length, filled: openChapters, locked: chs.length - openChapters, cls: 'meter-lg' })}
        </div>
        <div class="pw-go">
          <button class="pw-back" data-act="prev" aria-label="${esc(t('paywall.back'))}">${icon('back')}</button>
          <button class="btn btn-lumen btn-orb pw-buy" data-act="buy">${esc(flat ? t('paywall.buy') : t('paywall.unlockChapter'))}${orb('unlock')}</button>
        </div>
        ${flat ? '' : `<button class="btn btn-quiet pw-whole" data-act="buy-whole">${t('paywall.buyWhole')}<span class="pw-whole-price">${priceHtml(t, story.price, 'coin')}</span></button>
        ${perChapter > story.price ? `<p class="pw-bundle">${esc(t('paywall.bundleCheaper'))}</p>` : ''}`}
        <p class="pw-note"><span class="testtag">${esc(t('app.testMode'))}</span><span>${esc(t('paywall.note'))}</span></p>
      </div>
    </div>`;
  }
  return `<div class="leaf-inner theend">
    <p class="end-orn" aria-hidden="true">${icon('mark')}</p>
    <h2>${esc(t('reader.end'))}</h2>
    <p>${esc(t('reader.endText', { title: story.title }))}</p>
    ${PREVIEW ? '' : `<a class="btn btn-accent" href="#/catalog">${esc(t('reader.more'))}</a><a class="textlink" href="#/r/${encodeURIComponent(story.slug)}/1">${esc(t('story.restart'))}</a>`}
  </div>`;
}

/* The progress gauge in the bottom bar: read pages filled, paid pages hatched. */
function trackHtml(story, acc, readUpTo = 0) {
  const total = Math.max(1, pageCount(story));
  const locked = pageCount(story) - freePages(story);
  const open = acc.owned ? 0 : chaptersOf(story).filter((c) => !c.free && chapterUnlocked(c, acc)).reduce((n, c) => n + c.pageCount, 0);
  return meterHtml({ total, filled: readUpTo, locked: Math.max(0, locked - open), max: 20 });
}

function renderReader(story, startSlot, { acc = access(story.slug), save = true } = {}) {
  cleanupReader?.();
  let have = acc;
  let slots = readerSlots(story, have);
  let at = Math.min(Math.max(0, startSlot), slots.length - 1);
  const total = pageCount(story);
  const chs = () => chaptersOf(story);

  app.innerHTML = `<div class="reader" style="--spot:${spot(story)}">
    <header class="rbar rbar-top">
      ${PREVIEW ? '<span class="iconbtn" aria-hidden="true"></span>' : `<a class="iconbtn" href="#/s/${encodeURIComponent(story.slug)}" aria-label="${esc(t('reader.exit'))}">${icon('back')}</a>`}
      <p class="rtitle" lang="${esc(story.lang)}">${esc(story.title)}</p>
      <button class="iconbtn" data-act="settings" aria-label="${esc(t('reader.settings'))}">${icon('type')}</button>
    </header>
    <main class="stage" id="stage" aria-live="polite"></main>
    <footer class="rbar rbar-bottom">
      <button class="iconbtn" data-act="prev" aria-label="${esc(t('reader.prev'))}">${icon('back')}</button>
      <div class="track-wrap">${trackHtml(story, have, 0)}<span class="folio"></span></div>
      <button class="iconbtn" data-act="next" aria-label="${esc(t('reader.next'))}">${icon('next')}</button>
    </footer>
  </div>`;

  const root = app.querySelector('.reader');
  const stage = root.querySelector('#stage');

  function paint(dir = 0) {
    const slot = slots[at];
    const leaf = document.createElement('article');
    leaf.className = `leaf leaf-${slot.type}`;
    leaf.tabIndex = -1;
    leaf.innerHTML = leafHtml(story, slot, have);
    const old = stage.querySelector('.leaf');
    stage.appendChild(leaf);
    const reduce = prefersReducedMotion();
    if (old) {
      if (dir && !reduce) {
        old.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 28}px)`, opacity: 0 }], { duration: 200, easing: 'ease-in' }).finished.then(() => old.remove());
        leaf.animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 340, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      } else old.remove();
    }
    const folio = root.querySelector('.folio');
    const pageNo = slot.type === 'page' ? slot.index + 1 : Math.min(slot.index, total);
    const list = chs();
    const named = list.length > 1 && (slot.type === 'chapter' || slot.type === 'paywall');
    folio.textContent = slot.type === 'end'
      ? t('reader.end')
      : named
        ? t('chapter.of', { n: (slot.ci ?? 0) + 1, total: list.length })
        : t('reader.pageOf', { n: pageNo, total });
    const read = Math.min(slot.index + (slot.type === 'page' ? 1 : 0), total);
    const track = root.querySelector('.track-wrap');
    track.querySelector('.meter')?.remove();
    track.insertAdjacentHTML('afterbegin', trackHtml(story, have, read));
    root.querySelector('[data-act=prev]').disabled = at === 0;
    root.querySelector('[data-act=next]').disabled = at === slots.length - 1;
    root.dataset.slot = slot.type;
    if (save && !PREVIEW) {
      if (slot.type === 'page') progress.set(story.slug, slot.index, total, { chapter: (slot.ci ?? 0) + 1, chapters: list.length });
      history.replaceState(null, '', `#/r/${encodeURIComponent(story.slug)}/${slot.index + 1}`);
    }
    leaf.querySelector('.pw-buy')?.addEventListener('click', onBuy);
    leaf.querySelector('.pw-whole')?.addEventListener('click', onBuyWhole);
  }

  function go(delta) {
    const next = at + delta;
    if (next < 0 || next >= slots.length) return;
    at = next;
    paint(Math.sign(delta));
  }

  /** The one authored moment: the lock's shackle lifts, then the page turns. */
  async function openUp(page) {
    const card = stage.querySelector('.pw-card');
    if (card && !prefersReducedMotion()) {
      card.classList.add('unlocking');
      await new Promise((res) => setTimeout(res, 620));
    }
    have = access(story.slug);
    slots = readerSlots(story, have);
    at = clampReadable(story, page, have);
    paint(1);
  }

  async function onBuy(e) {
    const btn = e.currentTarget;
    const list = chs();
    const ch = list[slots[at].ci ?? 0];
    btn.disabled = true;
    // A story with no chapters is bought whole, and that record is the one the
    // reader already had before chapters existed.
    if (list.length === 1 && list[0].implicit) {
      const ok = await buyWholeStory(story);
      btn.disabled = false;
      if (ok) await openUp(ch.first + ch.freeUntil);
      return;
    }
    let r = unlockChapter({ wallet, unlocks, story, chapter: ch });
    if (r.status === 'short') {
      const top = await openTopUp();
      r = top?.status === 'paid' ? unlockChapter({ wallet, unlocks, story, chapter: ch }) : r;
    }
    btn.disabled = false;
    if (r.status === 'short') { toast(i18n.tp('paywall.short', r.need)); return; }
    toast(t('buy.chapterDone'));
    await openUp(ch.first + ch.freeUntil);
  }

  async function onBuyWhole(e) {
    const btn = e.currentTarget;
    const slot = slots[at];
    const ch = chs()[slot.ci ?? 0];
    btn.disabled = true;
    const ok = await buyWholeStory(story);
    btn.disabled = false;
    if (!ok) return;
    await openUp(ch.first + ch.freeUntil);
  }

  // Taps: left third back, right third forward, middle shows/hides the bars.
  stage.addEventListener('click', (e) => {
    if (e.target.closest('a, button, input, label')) return;
    if (String(getSelection?.() || '').length) return;
    const r = stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 0.3) go(-1);
    else if (x > 0.7) go(1);
    else root.classList.toggle('immersive');
  });

  // Swipes (touch and pen). Vertical movement scrolls the page instead.
  let sx = 0, sy = 0, tracking = false, leafEl = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    tracking = true; sx = e.clientX; sy = e.clientY; leafEl = stage.querySelector('.leaf');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!tracking || !leafEl) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > Math.abs(dy) * 1.3 && !prefersReducedMotion()) leafEl.style.transform = `translateX(${dx * 0.35}px)`;
  });
  const endSwipe = (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (leafEl) leafEl.style.transform = '';
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      stage.addEventListener('click', (ev) => ev.stopImmediatePropagation(), { capture: true, once: true });
      go(dx < 0 ? 1 : -1);
    }
  };
  stage.addEventListener('pointerup', endSwipe);
  stage.addEventListener('pointercancel', () => { tracking = false; if (leafEl) leafEl.style.transform = ''; });

  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'prev') go(-1);
    if (a.dataset.act === 'next') go(1);
    if (a.dataset.act === 'settings') openReaderSettings();
  });

  const onKey = (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (['ArrowRight', 'PageDown'].includes(e.key) || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); go(1); }
    if (['ArrowLeft', 'PageUp'].includes(e.key) || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); go(-1); }
  };
  document.addEventListener('keydown', onKey);
  cleanupReader = () => { document.removeEventListener('keydown', onKey); cleanupReader = null; };

  paint(0);
}

async function viewReader(slug, pageParam) {
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const acc = access(slug);
  const want = Math.max(1, parseInt(pageParam, 10) || 1) - 1;
  renderReader(s, clampReadable(s, want, acc), { acc });
}

/* ---------------- library ---------------- */

const LIB_TABS = ['reading', 'read', 'bought', 'wallet'];

function shelfRow(s, meta, href, cta, read, locked) {
  return `<li class="shelf-row" style="--spot:${spot(s)}">
    <a class="shelf-link" href="${href}">
      ${coverHtml(s, 'shelf-cover')}
      <span class="shelf-text">
        <span class="shelf-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
        <span class="shelf-meta">${meta}</span>
        <span class="shelf-bar">${meterHtml({ total: Math.max(1, pageCount(s)), filled: read, locked, max: 14 })}</span>
      </span>
      <span class="shelf-cta">${esc(cta)}${arrow()}</span>
    </a>
  </li>`;
}

async function viewLibrary(query) {
  const cat = await loadCatalog();
  const bySlug = new Map(cat.stories.map((s) => [s.slug, s]));
  const want = query?.get('tab');
  const tab = LIB_TABS.includes(want) ? want : 'reading';

  const started = progress.all().filter((p) => bySlug.has(p.slug));
  const reading = started.filter((p) => !isFinished(bySlug.get(p.slug), p));
  const finished = started.filter((p) => isFinished(bySlug.get(p.slug), p));
  const boughtSlugs = new Set(purchases.all().map((p) => p.slug).filter((x) => bySlug.has(x)));
  const unlockedSlugs = unlocks.slugs().filter((x) => bySlug.has(x.slug) && !boughtSlugs.has(x.slug));

  const readingHtml = reading.map((p) => {
    const s = bySlug.get(p.slug);
    const acc = access(p.slug);
    const locked = Math.max(0, pageCount(s) - freePages(s));
    const where = p.chapter && p.chapters > 1 ? `${t('chapter.of', { n: p.chapter, total: p.chapters })} · ` : '';
    const meta = `${icon('ribbon', 'icon-s')}<span>${esc(where + t('library.at', { n: p.page + 1, total: pageCount(s) }))}</span>`;
    return shelfRow(s, meta, `#/r/${encodeURIComponent(p.slug)}/${p.page + 1}`, t('story.continue', { n: p.page + 1 }), p.page + 1, acc.owned ? 0 : locked);
  }).join('');

  const readHtml = finished.map((p) => {
    const s = bySlug.get(p.slug);
    const meta = `${icon('check', 'icon-s')}<span>${esc(t('library.finished'))}</span>`;
    return shelfRow(s, meta, `#/r/${encodeURIComponent(p.slug)}/1`, t('library.readAgain'), pageCount(s), 0);
  }).join('');

  const boughtHtml = purchases.all().filter((p) => bySlug.has(p.slug)).map((p) => {
    const s = bySlug.get(p.slug);
    const prog = progress.get(p.slug);
    const meta = `${icon('check', 'icon-s')}<span>${esc(t('library.boughtOn', { date: i18n.date(p.at) }))}</span>`;
    const page = prog ? prog.page + 1 : 1;
    return shelfRow(s, meta, `#/r/${encodeURIComponent(p.slug)}/${page}`, prog && prog.page > 0 ? t('story.continue', { n: page }) : t('story.read'), prog ? prog.page + 1 : 0, 0);
  }).join('')
  + unlockedSlugs.map((x) => {
    const s = bySlug.get(x.slug);
    const prog = progress.get(x.slug);
    const meta = `${icon('unlock', 'icon-s')}<span>${esc(i18n.tp('library.chaptersOwned', x.count))}</span>`;
    const page = prog ? prog.page + 1 : 1;
    const locked = Math.max(0, pageCount(s) - freePages(s));
    return shelfRow(s, meta, `#/r/${encodeURIComponent(x.slug)}/${page}`, prog && prog.page > 0 ? t('story.continue', { n: page }) : t('story.read'), prog ? prog.page + 1 : 0, locked);
  }).join('');

  const counts = { reading: reading.length, read: finished.length, bought: purchases.all().filter((p) => bySlug.has(p.slug)).length + unlockedSlugs.length, wallet: 0 };
  const emptyFor = { reading: 'library.readingEmpty', read: 'library.readEmpty', bought: 'library.boughtEmpty' };
  const body = { reading: readingHtml, read: readHtml, bought: boughtHtml }[tab];

  app.innerHTML = `${topbar('library')}
  <main class="wrap library">
    <h1 class="page-title">${esc(t('library.title'))}</h1>
    <div class="tabs libtabs">
      ${LIB_TABS.map((id) => `<a class="libtab" href="#/library?tab=${id}" aria-current="${tab === id ? 'page' : 'false'}">${esc(t('library.tab.' + id))}${counts[id] ? `<span class="tab-n">${counts[id]}</span>` : ''}</a>`).join('')}
    </div>
    ${tab === 'wallet'
      ? walletCard()
      : body
        ? `<ul class="shelf">${body}</ul>`
        : `<div class="empty empty-page"><p>${esc(t(emptyFor[tab]))}</p>${cat.stories.length ? `<a class="btn btn-accent" href="#/catalog">${esc(t('library.toCatalog'))}</a>` : ''}</div>`}
    ${tab === 'bought' && (purchases.all().length || unlocks.count()) ? `<p class="reset-row"><span class="testtag">${esc(t('app.testMode'))}</span><button class="textlink" data-act="reset-buys">${esc(t('library.reset'))}</button></p>` : ''}
  </main>
  ${footer()}`;

  app.querySelector('[data-act=reset-buys]')?.addEventListener('click', () => {
    if (!confirm(t('library.resetConfirm'))) return;
    purchases.clear();
    unlocks.clear();
    toast(t('library.resetDone'));
    viewLibrary(query);
  });
  app.querySelector('[data-act=topup]')?.addEventListener('click', async () => {
    await openTopUp();
    viewLibrary(query);
  });
  app.querySelector('[data-act=reset-wallet]')?.addEventListener('click', () => {
    if (!confirm(t('wallet.resetConfirm'))) return;
    wallet.reset();
    toast(t('wallet.resetDone'));
    viewLibrary(query);
  });
}

/* ---------------- router ---------------- */

function viewError() {
  app.innerHTML = `${topbar()}<main class="wrap"><div class="empty empty-page"><p>${esc(t('error.load'))}</p><button class="btn btn-accent" data-act="retry">${esc(t('error.retry'))}</button></div></main>`;
  app.querySelector('[data-act=retry]').addEventListener('click', () => location.reload());
}

let routeToken = 0;
async function route() {
  const token = ++routeToken;
  cleanupReader?.();
  drawGridFn = null;
  closePrefs();
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const view = parts[0] || 'home';
  const query = qs !== undefined ? new URLSearchParams(qs) : null;
  document.body.dataset.view = view;
  try {
    if (view === 's' && parts[1]) await viewStory(parts[1]);
    else if (view === 'r' && parts[1]) await viewReader(parts[1], parts[2]);
    else if (view === 'library') await viewLibrary(query);
    else if (view === 'catalog') await viewCatalog(query);
    else await viewHome();
  } catch (err) {
    console.error(err);
    if (token === routeToken) viewError();
    return;
  }
  if (token !== routeToken) return;
  if (view !== 'r') window.scrollTo(0, 0);
  // Move focus to the main heading for screen readers on route change.
  const h = app.querySelector('h1');
  if (h && document.activeElement === document.body) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

document.addEventListener('click', (e) => {
  const prefsBtn = e.target.closest('[data-act=prefs]');
  if (prefsBtn) return togglePrefs(prefsBtn);
  if (!e.target.closest('.prefs-pop')) closePrefs();
  const pop = document.getElementById('search-pop');
  if (pop && !pop.hidden && !e.target.closest('[data-search]')) {
    pop.hidden = true;
    document.getElementById('top-q')?.setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('.prefs-pop')) closePrefs({ focus: true });
  const pop = document.getElementById('search-pop');
  if (pop && !pop.hidden) pop.hidden = true;
});

/* ---------------- preview (admin) ---------------- */

function startPreview() {
  document.body.dataset.view = 'r';
  document.body.classList.add('is-preview');
  app.innerHTML = '';
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    const msg = e.data;
    if (!msg || msg.type !== 'pagelark:preview') return;
    if (msg.lang && UI_LANGS.includes(msg.lang)) { i18n.lang = msg.lang; applyLang(); }
    if (msg.theme) setTheme(msg.theme);
    const s = msg.story;
    const chs = chaptersOf(s);
    const wantPaywall = Boolean(msg.paywall) && isPaidStory(s);
    // The workshop asks for a page by chapter and page; everything is open in a preview
    // unless it is showing the paywall on purpose.
    const ch = chs[Math.min(Math.max(0, msg.chapter ?? 0), chs.length - 1)] || chs[0];
    if (wantPaywall) {
      // Everything opens except the chapter being shown, so the workshop sees that
      // chapter's own paywall and nothing else in the way.
      const locked = chs.find((c) => !c.free) || ch;
      const acc = { owned: false, unlocked: chs.filter((c) => c !== locked).map((c) => c.id) };
      const at = readerSlots(s, acc).findIndex((x) => x.type === 'paywall' && x.chapter === locked.id);
      renderReader(s, Math.max(0, at), { acc, save: false });
      return;
    }
    const page = ch.first + Math.min(Math.max(0, msg.page || 0), Math.max(0, ch.pageCount - 1));
    renderReader(s, clampReadable(s, page, true), { acc: { owned: true, unlocked: [] }, save: false });
  });
  parent.postMessage({ type: 'pagelark:preview-ready' }, location.origin);
}

applyLang();
setTheme(currentTheme());
if (PREVIEW) startPreview();
else {
  window.addEventListener('hashchange', route);
  route();
}
