// Pagelark reader: home shelves, catalog, title page, paged reader with paywall, library.
// Hash routes: #/  #/catalog[?genre=&sort=&q=]  #/s/<slug>  #/r/<slug>/<page>  #/library
// ?preview=1 turns the page into the admin's live preview (fed by postMessage).

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { createProgressStore, createPrefs } from '../core/progress.js';
import { TestPaymentProvider, createPurchaseStore, buyStory } from '../core/payments.js';
import { filterCatalog, sortCatalog, homeRows, facets, wasUpdated, SORTS, FREE_STEPS, TYPES } from '../core/catalog.js';
import { readerSlots, freePages, isPaidStory, paidPages, clampReadable, pageCount } from '../core/paywall.js';
import { renderPageText, excerpt } from '../core/format.js';
import { esc, icon, arrow, meterHtml, priceHtml, priceText, toast, openSheet, prefersReducedMotion, blankCoverHtml } from '../ui.js';

const app = document.getElementById('app');
const prefs = createPrefs();
const progress = createProgressStore();
const purchases = createPurchaseStore();
const i18n = createI18n(prefs.get().lang || detectLang());
const t = i18n.t;
const PREVIEW = new URLSearchParams(location.search).has('preview');
const FONT_STEPS = [16, 17, 18, 20, 22, 24];
const THEMES = ['dark', 'light', 'sepia'];

const provider = new TestPaymentProvider({
  confirm: (item) =>
    openSheet(
      `<div class="sheet-head"><h2>${esc(t('buy.title'))}</h2><button class="iconbtn" data-close="false" aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
       <div class="sheet-body buy-sheet">
         <span class="testtag">${esc(t('app.testMode'))}</span>
         <p>${esc(t('buy.body', { title: item.title, price: priceText(t, item.price, item.currency) }))}</p>
         <div class="sheet-actions">
           <button class="btn btn-accent" data-close="true" autofocus>${esc(t('buy.confirm'))}</button>
           <button class="btn btn-quiet" data-close="false">${esc(t('buy.cancel'))}</button>
         </div>
       </div>`,
      { label: t('buy.title'), cls: 'on-pale' },
    ).then((v) => v === true),
});

/* ---------------- data ---------------- */

let catalog = null;
const storyCache = new Map();

async function loadCatalog() {
  if (catalog) return catalog;
  // GitHub Pages' CDN holds a file for 10 minutes, so a fresh publish would stay invisible that long.
  // A buster that changes once a minute keeps the wait short without asking for the file on every view.
  const bust = Math.floor(Date.now() / 60000);
  const res = await fetch(new URL(`data/catalog.json?v=${bust}`, document.baseURI), { cache: 'no-cache' });
  if (res.status === 404) return (catalog = { stories: [] });
  if (!res.ok) throw new Error(res.status);
  catalog = await res.json();
  if (!Array.isArray(catalog.stories)) catalog.stories = [];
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
const storyType = (s) => (TYPES.includes(s.type) ? s.type : 'story');
const spot = (s) => esc(s.accent || '#c4583a');

/* ---------------- chrome ---------------- */

function applyLang() {
  document.documentElement.lang = i18n.lang;
  document.title = 'Pagelark';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg || '#141114');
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
      ${item('star', 'band.test', 'band.testSub')}
      ${item('globe', 'band.langs', 'band.langsSub')}
      ${item('moon', 'band.themes', 'band.themesSub')}
    </div>
    <div class="foot-in">
      <span class="foot-brand">${icon('mark', 'icon-s')}Pagelark</span>
      <p>${esc(t('home.foot'))}</p>
      <span class="testtag">${esc(t('app.testMode'))}</span>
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

/* ---------------- cards ---------------- */

/** The gauge under a cover: how much of this story is free, as dots and a word. */
function cardGauge(s) {
  const total = pageCount(s);
  const own = owned(s.slug);
  const paid = isPaidStory(s);
  const free = paid ? freePages(s) : total;
  const label = own ? t('catalog.owned') : paid ? t('card.free', { n: free }) : t('card.allFree');
  const full = own ? t('catalog.owned') : paid ? t('story.freeLine', { n: free }) : t('card.allFree');
  const meter = meterHtml({ total, filled: own ? total : free, locked: own ? 0 : total - free, max: 12 });
  return `<span class="card-gauge">${meter}<span class="card-free${own ? ' is-owned' : ''}" aria-hidden="true">${esc(label)}</span><span class="sr-only">${esc(full)}</span></span>`;
}

function coverHtml(s, cls = 'cover', lazy = true) {
  return s.cover
    ? `<img class="${cls}" src="${esc(media(s.cover))}" alt="" width="600" height="900"${lazy ? ' loading="lazy"' : ''} decoding="async">`
    : blankCoverHtml(s, cls);
}

/** meta: optional line under the title in place of genre and language. */
function cardHtml(s, { meta = '', size = '' } = {}) {
  const prog = progress.get(s.slug);
  const total = pageCount(s);
  const bar = prog && total ? `<span class="cbar" aria-hidden="true"><span style="width:${Math.round(((prog.page + 1) / total) * 100)}%"></span></span>` : '';
  return `<li class="card${size ? ' card-' + size : ''}" style="--spot:${spot(s)}">
    <a class="card-link" href="#/s/${encodeURIComponent(s.slug)}">
      <span class="card-cover">${coverHtml(s)}
        <span class="cbadge">${esc(t('type.' + storyType(s)))}</span>${bar}
      </span>
      ${cardGauge(s)}
      <span class="card-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="card-meta">${meta || `${esc(t('genre.' + s.genre))}<span class="dot" aria-hidden="true"></span>${esc(t('langshort.' + s.lang))}`}</span>
    </a>
  </li>`;
}

/* ---------------- home ---------------- */

function rowHtml(row) {
  const title = row.id === 'genre' ? t('genre.' + row.genre) : t('home.' + row.id);
  const more = { new: '#/catalog?sort=new', updated: '#/catalog?sort=updated', genre: `#/catalog?genre=${row.genre}` }[row.id];
  const items = row.items.map((s) => {
    if (row.id === 'continue') {
      const p = progress.get(s.slug);
      return cardHtml(s, { meta: esc(t('card.at', { n: (p?.page ?? 0) + 1, total: pageCount(s) })) });
    }
    if (row.id === 'updated') return cardHtml(s, { meta: `${icon('clock', 'icon-xs')}<span aria-hidden="true">${esc(i18n.date(s.updatedAt))}</span><span class="sr-only">${esc(t('card.updated', { date: i18n.date(s.updatedAt) }))}</span>` });
    return cardHtml(s, { size: row.id === 'popular' ? 'lg' : '' });
  }).join('');
  const id = `row-${row.id}${row.genre ? '-' + row.genre : ''}`;
  return `<section class="row row-${row.id}" aria-labelledby="${id}">
    <div class="row-head wrap">
      <h2 id="${id}">${esc(title)}</h2>
      <div class="row-tools">
        ${more ? `<a class="row-more" href="${more}">${esc(t('home.seeAll'))}${arrow()}</a>` : ''}
        <button class="row-arrow" data-scroll="-1" aria-label="${esc(t('home.scrollPrev'))}" tabindex="-1">${icon('back', 'icon-s')}</button>
        <button class="row-arrow" data-scroll="1" aria-label="${esc(t('home.scrollNext'))}" tabindex="-1">${icon('next', 'icon-s')}</button>
      </div>
    </div>
    <ul class="strip">${items}</ul>
  </section>`;
}

/**
 * A shelf with one, two or three stories on it. A strip of one card looks like a
 * mistake, so the few stories there are get shown whole: cover, blurb, how much is
 * free, and the way in.
 */
function debutItem(s) {
  const prog = progress.get(s.slug);
  const own = owned(s.slug);
  const paid = isPaidStory(s);
  const total = pageCount(s);
  const resumeAt = prog ? clampReadable(s, prog.page, own) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < total;
  const href = `#/s/${encodeURIComponent(s.slug)}`;
  const blurb = String(s.description || '').trim();
  return `<li class="debut-item" style="--spot:${spot(s)}">
    <a class="debut-cover" href="${href}" tabindex="-1" aria-hidden="true">${coverHtml(s, 'cover', false)}<span class="cbadge">${esc(t('type.' + storyType(s)))}</span></a>
    <div class="debut-head">
      <h3 class="debut-title"><a href="${href}" lang="${esc(s.lang)}">${esc(s.title)}</a></h3>
      ${s.author ? `<p class="debut-author">${esc(s.author)}</p>` : ''}
    </div>
    <div class="debut-body">
      ${blurb ? `<p class="debut-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 180))}</p>` : ''}
      <p class="debut-tags"><span class="pilltag">${esc(t('genre.' + s.genre))}</span><span class="pilltag">${esc(t('langshort.' + s.lang))}</span><span class="pilltag">${esc(t('pages', { n: total }))}</span></p>
      <div class="gauge debut-gauge">
        ${meterHtml({ total, filled: own ? total : paid ? freePages(s) : total, locked: own || !paid ? 0 : paidPages(s), cls: 'meter-lg' })}
        <p class="gauge-legend">
          <span><b>${esc(own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'))}</b></span>
          ${paid && !own ? `<span class="gauge-locked">${esc(t('story.paidShort', { n: paidPages(s) }))}</span>` : ''}
        </p>
      </div>
    </div>
    <div class="debut-act">
      <a class="btn btn-accent" href="#/r/${encodeURIComponent(s.slug)}/${canResume ? resumeAt + 1 : 1}">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}${arrow()}</a>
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
  const reading = progress.all().filter((p) => p.page > 0 || owned(p.slug));
  const rows = homeRows(cat.stories, { reading });
  app.innerHTML = `${topbar('home')}
  <main class="home">
    ${cat.stories.length
      ? `<div class="masthead wrap"><h1><span class="lead-a">${esc(t('home.leadA'))}</span><span class="lead-b">${esc(t('home.leadB'))}</span></h1></div>${
          cat.stories.length <= 3 ? debutShelf(cat.stories) : rows.map(rowHtml).join('')}`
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

const EMPTY_FILTERS = { q: '', genre: '', lang: '', type: '', free: '', sort: 'shelf' };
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
  return ['genre', 'lang', 'type', 'free'].filter((k) => filters[k]).length;
}

async function viewCatalog(query) {
  const cat = await loadCatalog();
  if (query) {
    Object.assign(filters, EMPTY_FILTERS);
    for (const k of ['q', 'genre', 'lang', 'type', 'free', 'sort']) if (query.has(k)) filters[k] = query.get(k);
  }
  if (!SORTS.includes(filters.sort)) filters.sort = 'shelf';
  const f = facets(cat.stories);
  const empty = !cat.stories.length;
  const wide = matchMedia('(min-width: 900px)').matches;
  app.innerHTML = `${topbar('catalog')}
  <main class="catalog wrap">
    <div class="cat-head">
      <h1>${esc(t('catalog.title'))}</h1>
      ${empty ? '' : `<div class="cat-head-row">
        <span class="num cat-count" id="cat-count"></span>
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
      ? `${list.length}<span class="num-unit">${esc(i18n.tp('catalog.count', list.length).replace(/^\d+\s*/, ''))}</span>`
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
  const rows = [
    ['story.type', esc(t('type.' + storyType(s)))],
    ['story.genre', esc(t('genre.' + s.genre))],
    ['story.lang', esc(t('langname.' + s.lang))],
    ['story.length', esc(t('pages', { n: pageCount(s) }))],
    ['story.free', isPaidStory(s) ? esc(t('pages', { n: freePages(s) })) : esc(t('card.allFree'))],
  ];
  if (isPaidStory(s)) rows.push(['story.price', priceHtml(t, s.price, s.currency)]);
  if (s.createdAt) rows.push(['story.added', esc(i18n.date(s.createdAt))]);
  if (wasUpdated(s)) rows.push(['story.updated', esc(i18n.date(s.updatedAt))]);
  return `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

function pagesList(s) {
  const total = pageCount(s);
  const free = freePages(s);
  const own = owned(s.slug);
  const paid = isPaidStory(s);
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const href = (i) => `#/r/${encodeURIComponent(s.slug)}/${i + 1}`;
  let out = '';
  for (let i = 0; i < total; i++) {
    if (paid && i === free) {
      out += `<li class="pgate on-pale${own ? ' is-open' : ''}">
        <span class="pgate-icon">${icon(own ? 'unlock' : 'lock', 'icon-s')}</span>
        <span class="pgate-text"><b>${esc(t('story.paidPart', { rest: t('pages', { n: paidPages(s) }) }))}</b><span>${esc(t(own ? 'story.ownedHint' : 'story.paidHint'))}</span></span>
        ${own ? '' : `<span class="pgate-price">${priceHtml(t, s.price, s.currency)}</span>`}
      </li>`;
    }
    const locked = paid && !own && i >= free;
    const p = s.pages[i];
    const label = locked ? esc(t('story.page', { n: i + 1 })) : esc(excerpt(p.text, 84) || t('story.page', { n: i + 1 }));
    const end = locked
      ? `<span class="prow-end">${icon('lock', 'icon-s', t('story.locked'))}</span>`
      : `<span class="prow-end">${p.image ? icon('image', 'icon-s', t('story.withImage')) : ''}${i <= readUpTo ? icon('check', 'icon-s prow-check', t('story.mapRead')) : ''}</span>`;
    const inner = `<span class="prow-n">${i + 1}</span><span class="prow-text" lang="${esc(s.lang)}">${label}</span>${end}`;
    out += `<li class="prow${locked ? ' is-locked' : ''}${i <= readUpTo ? ' is-read' : ''}">${locked ? `<span class="prow-in">${inner}</span>` : `<a class="prow-in" href="${href(i)}">${inner}</a>`}</li>`;
  }
  return `<ol class="plist">${out}</ol>`;
}

async function viewStory(slug) {
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const own = owned(slug);
  const prog = progress.get(slug);
  const paid = isPaidStory(s);
  const resumeAt = prog ? clampReadable(s, prog.page, own) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < pageCount(s);
  const tags = (s.tags || []).filter(Boolean);
  app.innerHTML = `${topbar()}
  <div class="tpage" style="--spot:${spot(s)}">
    <div class="tp-backdrop" aria-hidden="true">${s.cover ? `<img src="${esc(media(s.cover))}" alt="">` : ''}</div>
    <div class="tp-head wrap">
      <div class="tp-cover">${coverHtml(s, 'cover', false)}${own ? `<span class="cchip cchip-owned">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>` : ''}</div>
      <div class="tp-info">
        <p class="tp-badges"><span class="pilltag">${esc(t('type.' + storyType(s)))}</span><span class="pilltag">${esc(t('genre.' + s.genre))}</span><span class="pilltag">${esc(t('langshort.' + s.lang))}</span></p>
        <h1 class="tp-title" lang="${esc(s.lang)}">${esc(s.title)}</h1>
        ${s.author ? `<p class="tp-author">${esc(s.author)}</p>` : ''}
      </div>
      <div class="tp-deal">
      <div class="tp-figures">
        <div class="tp-figure">
          <span class="num">${pageCount(s)}<span class="num-unit">${esc(i18n.tp('unit.pages', pageCount(s)))}</span></span>
        </div>
        ${paid && !own ? `<div class="tp-figure">
          <span class="num">${s.price}${icon(s.currency === 'coin' ? 'coin' : 'star', 'icon-s')}<span class="num-unit">${esc(t('unit.price'))}</span></span>
          <span class="sr-only">${esc(priceText(t, s.price, s.currency))}</span>
        </div>` : ''}
      </div>
      <div class="gauge tp-gauge">
        ${meterHtml({ total: pageCount(s), filled: own ? pageCount(s) : freePages(s), locked: own || !paid ? 0 : paidPages(s), cls: 'meter-lg' })}
        <p class="gauge-legend">
          <span><b>${esc(own ? t('catalog.owned') : paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'))}</b></span>
          ${paid && !own ? `<span class="gauge-locked">${esc(t('story.paidShort', { n: paidPages(s) }))}</span>` : ''}
        </p>
      </div>
      <div class="tp-actions">
        <a class="btn btn-accent" href="#/r/${encodeURIComponent(slug)}/${canResume ? resumeAt + 1 : 1}" data-act="read">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}${arrow()}</a>
        ${paid && !own ? `<button class="btn btn-quiet" data-act="buy">${t('story.buy', { price: priceHtml(t, s.price, s.currency) })}</button>` : ''}
        ${canResume ? `<a class="textlink" href="#/r/${encodeURIComponent(slug)}/1">${esc(t('story.restart'))}</a>` : ''}
        ${paid && !own ? `<span class="testtag">${esc(t('app.testMode'))}</span>` : ''}
      </div>
      </div>
    </div>
    <div class="tp-body wrap">
      <div class="tabs" role="tablist" aria-label="${esc(s.title)}">
        <button role="tab" id="tab-about" aria-controls="panel-about" aria-selected="true" data-tab="about">${esc(t('story.tabAbout'))}</button>
        <button role="tab" id="tab-pages" aria-controls="panel-pages" aria-selected="false" tabindex="-1" data-tab="pages">${esc(t('story.tabPages'))}<span class="tab-n">${pageCount(s)}</span></button>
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
        ${pagesList(s)}
      </section>
    </div>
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
    const r = await buyStory({ provider, store: purchases, story: s });
    if (r.status === 'paid') { toast(t('buy.done')); viewStory(slug); }
    else if (r.status === 'failed') toast(t('buy.failed'));
  });
}

function viewNotFound() {
  app.innerHTML = `${topbar()}<main class="wrap"><div class="empty empty-page"><p>${esc(t('story.notFound'))}</p><a class="btn btn-accent" href="#/catalog">${esc(t('story.toCatalog'))}</a></div></main>`;
}

/* ---------------- reader ---------------- */

let cleanupReader = null;

function leafHtml(story, slot) {
  if (slot.type === 'page') {
    const p = story.pages[slot.index];
    const head = slot.index === 0 ? `<header class="opening"><p class="opening-mark">${icon('mark', 'icon-s')}</p><h1 lang="${esc(story.lang)}">${esc(story.title)}</h1></header>` : '';
    return `<div class="leaf-inner">
      ${head}
      ${p.image ? `<figure class="plate"><img src="${esc(media(p.image))}" alt="${esc(p.alt || '')}" width="1200" height="800" decoding="async"></figure>` : ''}
      <div class="prose${slot.index === 0 ? ' prose-first' : ''}" lang="${esc(story.lang)}">${renderPageText(p.text)}</div>
      <p class="folio-num" aria-hidden="true">${slot.index + 1}</p>
    </div>`;
  }
  if (slot.type === 'paywall') {
    const rest = paidPages(story);
    return `<div class="leaf-inner paywall">
      <div class="pw-card on-pale">
        <div class="pw-art" aria-hidden="true">
          ${story.cover ? `<img class="pw-bg" src="${esc(media(story.cover))}" alt=""><img class="pw-cover" src="${esc(media(story.cover))}" alt="">` : ''}
          <span class="pw-lock"><svg viewBox="0 0 24 24"><path class="pw-shackle" d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2" fill="currentColor"/></svg></span>
        </div>
        <h2 class="pw-title">${esc(t('paywall.title'))}</h2>
        <p class="pw-body">${esc(t('paywall.body', { rest: t('pages', { n: rest }) }))}</p>
        <div class="gauge pw-gauge">
          ${meterHtml({ total: pageCount(story), filled: freePages(story), locked: rest, cls: 'meter-lg' })}
          <p class="gauge-legend"><span><b>${esc(t('card.free', { n: freePages(story) }))}</b></span><span class="gauge-locked">${esc(t('story.paidShort', { n: rest }))}</span></p>
        </div>
        <p class="pw-rest"><span class="num">${story.price}${icon(story.currency === 'coin' ? 'coin' : 'star', 'icon-s')}<span class="num-unit">${esc(t('unit.price'))}</span></span><span class="sr-only">${esc(priceText(t, story.price, story.currency))}</span></p>
        <button class="btn btn-accent pw-buy" data-act="buy">${esc(t('paywall.buy'))}${arrow()}</button>
        <p class="pw-note"><span class="testtag">${esc(t('app.testMode'))}</span><span>${esc(t('paywall.note'))}</span></p>
        <button class="textlink" data-act="prev">${esc(t('paywall.back'))}</button>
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
function trackHtml(story, own, readUpTo = 0) {
  const total = Math.max(1, pageCount(story));
  const paid = isPaidStory(story) && !own;
  return meterHtml({ total, filled: readUpTo, locked: paid ? paidPages(story) : 0, max: 20 });
}

function renderReader(story, startSlot, { own = owned(story.slug), save = true } = {}) {
  cleanupReader?.();
  let slots = readerSlots(story, own);
  let ownNow = own;
  let at = Math.min(Math.max(0, startSlot), slots.length - 1);
  const total = pageCount(story);

  app.innerHTML = `<div class="reader" style="--spot:${spot(story)}">
    <header class="rbar rbar-top">
      ${PREVIEW ? '<span class="iconbtn" aria-hidden="true"></span>' : `<a class="iconbtn" href="#/s/${encodeURIComponent(story.slug)}" aria-label="${esc(t('reader.exit'))}">${icon('back')}</a>`}
      <p class="rtitle" lang="${esc(story.lang)}">${esc(story.title)}</p>
      <button class="iconbtn" data-act="settings" aria-label="${esc(t('reader.settings'))}">${icon('type')}</button>
    </header>
    <main class="stage" id="stage" aria-live="polite"></main>
    <footer class="rbar rbar-bottom">
      <button class="iconbtn" data-act="prev" aria-label="${esc(t('reader.prev'))}">${icon('back')}</button>
      <div class="track-wrap">${trackHtml(story, own, 0)}<span class="folio"></span></div>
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
    leaf.innerHTML = leafHtml(story, slot);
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
    folio.textContent = slot.type === 'end' ? t('reader.end') : t('reader.pageOf', { n: pageNo, total });
    const read = Math.min(slot.index + (slot.type === 'page' ? 1 : 0), total);
    const track = root.querySelector('.track-wrap');
    track.querySelector('.meter')?.remove();
    track.insertAdjacentHTML('afterbegin', trackHtml(story, ownNow, read));
    root.querySelector('[data-act=prev]').disabled = at === 0;
    root.querySelector('[data-act=next]').disabled = at === slots.length - 1;
    root.dataset.slot = slot.type;
    if (save && !PREVIEW) {
      if (slot.type === 'page') progress.set(story.slug, slot.index, total);
      history.replaceState(null, '', `#/r/${encodeURIComponent(story.slug)}/${slot.index + 1}`);
    }
    leaf.querySelector('.pw-buy')?.addEventListener('click', onBuy);
  }

  function go(delta) {
    const next = at + delta;
    if (next < 0 || next >= slots.length) return;
    at = next;
    paint(Math.sign(delta));
  }

  async function onBuy(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    const r = await buyStory({ provider, store: purchases, story });
    btn.disabled = false;
    if (r.status !== 'paid') { if (r.status === 'failed') toast(t('buy.failed')); return; }
    // The one authored moment: the lock's shackle lifts, then the page turns.
    const card = stage.querySelector('.pw-card');
    if (card && !prefersReducedMotion()) {
      card.classList.add('unlocking');
      await new Promise((res) => setTimeout(res, 620));
    }
    toast(t('buy.done'));
    ownNow = true;
    slots = readerSlots(story, true);
    at = freePages(story);
    paint(1);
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
  const own = owned(slug);
  const want = Math.max(1, parseInt(pageParam, 10) || 1) - 1;
  renderReader(s, clampReadable(s, want, own), { own });
}

/* ---------------- library ---------------- */

async function viewLibrary() {
  const cat = await loadCatalog();
  const bySlug = new Map(cat.stories.map((s) => [s.slug, s]));
  const bought = purchases.all().filter((p) => bySlug.has(p.slug));
  const started = progress.all().filter((p) => bySlug.has(p.slug) && !purchases.has(p.slug));
  const row = (s, meta, href, cta, read, locked) => `<li class="shelf-row" style="--spot:${spot(s)}">
    <a class="shelf-link" href="${href}">
      ${coverHtml(s, 'shelf-cover')}
      <span class="shelf-text">
        <span class="shelf-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
        <span class="shelf-meta">${meta}</span>
        <span class="shelf-bar">${meterHtml({ total: Math.max(1, s.pageCount), filled: read, locked, max: 14 })}</span>
      </span>
      <span class="shelf-cta">${esc(cta)}${arrow()}</span>
    </a>
  </li>`;
  const boughtHtml = bought
    .map((p) => {
      const s = bySlug.get(p.slug);
      const prog = progress.get(p.slug);
      const meta = `${icon('check', 'icon-s')}<span>${esc(t('library.boughtOn', { date: i18n.date(p.at) }))}</span>`;
      const page = prog ? prog.page + 1 : 1;
      return row(s, meta, `#/r/${encodeURIComponent(p.slug)}/${page}`, prog && prog.page > 0 ? t('story.continue', { n: page }) : t('story.read'), prog ? prog.page + 1 : 0, 0);
    })
    .join('');
  const startedHtml = started
    .map((p) => {
      const s = bySlug.get(p.slug);
      const meta = `${icon('ribbon', 'icon-s')}<span>${esc(t('library.at', { n: p.page + 1, total: s.pageCount }))}</span>`;
      const locked = isPaidStory(s) ? Math.max(0, s.pageCount - freePages(s)) : 0;
      return row(s, meta, `#/r/${encodeURIComponent(p.slug)}/${p.page + 1}`, t('story.continue', { n: p.page + 1 }), p.page + 1, locked);
    })
    .join('');
  const empty = !bought.length && !started.length;
  app.innerHTML = `${topbar('library')}
  <main class="wrap library">
    <h1 class="page-title">${esc(t('library.title'))}</h1>
    ${empty ? `<div class="empty empty-page"><p>${esc(t('library.empty'))}</p>${cat.stories.length ? `<a class="btn btn-accent" href="#/catalog">${esc(t('library.toCatalog'))}</a>` : ''}</div>` : ''}
    ${bought.length ? `<section><h2 class="shelf-h">${esc(t('library.bought'))}</h2><ul class="shelf">${boughtHtml}</ul></section>` : ''}
    ${started.length ? `<section><h2 class="shelf-h">${esc(t('library.reading'))}</h2><ul class="shelf">${startedHtml}</ul></section>` : ''}
    ${purchases.all().length ? `<p class="reset-row"><span class="testtag">${esc(t('app.testMode'))}</span><button class="textlink" data-act="reset-buys">${esc(t('library.reset'))}</button></p>` : ''}
  </main>
  ${footer()}`;
  app.querySelector('[data-act=reset-buys]')?.addEventListener('click', () => {
    if (!confirm(t('library.resetConfirm'))) return;
    purchases.clear();
    toast(t('library.resetDone'));
    viewLibrary();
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
  document.body.dataset.view = view;
  try {
    if (view === 's' && parts[1]) await viewStory(parts[1]);
    else if (view === 'r' && parts[1]) await viewReader(parts[1], parts[2]);
    else if (view === 'library') await viewLibrary();
    else if (view === 'catalog') await viewCatalog(qs !== undefined ? new URLSearchParams(qs) : null);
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
    const showPaywall = Boolean(msg.paywall) && isPaidStory(s);
    const start = showPaywall ? freePages(s) : Math.min(msg.page || 0, Math.max(0, pageCount(s) - 1));
    renderReader(s, start, { own: !showPaywall, save: false });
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
