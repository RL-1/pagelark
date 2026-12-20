// Pagelark reader: an app shell (tab bar on phones, sidebar on desktop) around home,
// search, the story page, the paged reader with its paywall sheet, the library, the
// profile and the wallet.
// Hash routes: #/  #/catalog[?genre=&sort=&q=&focus=1]  #/shelf/<popular|collection id>
//              #/s/<slug>  #/r/<slug>/<page>  #/library[?tab=reading|read|bought]
//              #/profile  #/wallet   (#/library?tab=wallet still leads to the wallet)
// ?preview=1 turns the page into the admin's live preview (fed by postMessage).

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { createProgressStore, createPrefs } from '../core/progress.js';
import { TestPaymentProvider, createPurchaseStore, buyCoins, buyStory, unlockChapter } from '../core/payments.js';
import { createWallet, createUnlockStore, COIN_PACKS } from '../core/wallet.js';
import { filterCatalog, sortCatalog, facets, wasUpdated, similarStories, completionOf, SORTS, FREE_STEPS, TYPES, GENRES } from '../core/catalog.js';
import { readerSlots, freePages, isPaidStory, paidPages, clampReadable, pageCount, chapterCount } from '../core/paywall.js';
import { chaptersOf, chapterUnlocked } from '../core/chapters.js';
import { renderPageText, excerpt } from '../core/format.js';
import { esc, icon, setSprite, toast, prefersReducedMotion, blankCoverHtml } from '../ui.js';
import { openSheet, dragToDismiss } from './sheet.js';

setSprite('assets/app.svg');

const app = document.getElementById('app');
const tabbar = document.getElementById('tabbar');
const prefs = createPrefs();
const progress = createProgressStore();
const purchases = createPurchaseStore();
const wallet = createWallet();
const unlocks = createUnlockStore();
const i18n = createI18n(prefs.get().lang || detectLang());
const t = i18n.t;
const PREVIEW = new URLSearchParams(location.search).has('preview');
const FONT_STEPS = [16, 17, 18, 20, 22, 24];
const READ_THEMES = ['light', 'sepia', 'dark'];
const APP_THEMES = ['dark', 'light'];

/* The provider is the only way money could ever enter: it sells coins, and coins then
   open chapters and whole stories. The top-up sheet is its confirmation surface, so the
   test provider adds no second dialog; a real provider would open its checkout here. */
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
const slugUrl = (s) => encodeURIComponent(s.slug);
const coinsText = (n) => `${n}\u00a0${i18n.tp('unit.coins', n)}`;
const stripNum = (s) => String(s).replace(/^\d+\s*/, '');
/** A story is finished when the reader turned its last page. */
const isFinished = (s, prog) => Boolean(s) && Boolean(prog) && pageCount(s) > 0 && prog.page >= pageCount(s) - 1;
const coin = (cls = 'icon-s') => icon('coin', `${cls} coin`);
const chev = () => icon('chevron', 'cell-chev');

/** A price in coins: the figure and the coin, read out as words. */
function priceHtml(n) {
  return `<span class="price"><span aria-hidden="true">${n}</span>${coin()}<span class="sr-only">${esc(t('coins', { n }))}</span></span>`;
}

/* ---------------- theme, language ---------------- */

function applyLang() {
  document.documentElement.lang = i18n.lang;
  document.title = 'Pagelark';
}

function currentTheme() {
  const th = document.documentElement.dataset.theme;
  return READ_THEMES.includes(th) ? th : 'dark';
}

/** The browser chrome takes the colour of what is under it: the page in the reader, the ground elsewhere. */
function syncThemeColor() {
  const cs = getComputedStyle(document.documentElement);
  const v = document.body.dataset.view;
  const name = v === 'r' ? '--rd-bg' : document.body.classList.contains('is-grouped') ? '--grouped' : '--bg';
  const c = cs.getPropertyValue(name).trim() || '#000';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  syncThemeColor();
}

function fontSize() {
  const f = prefs.get().font;
  return FONT_STEPS.includes(f) ? f : 18;
}

function setLang(lang) {
  prefs.set({ lang });
  i18n.lang = lang;
  applyLang();
  renderTabbar();
}

/* ---------------- shell: tab bar, navigation bar, large titles ---------------- */

const TABS = [
  ['home', '#/', 'home', 'nav.home'],
  ['search', '#/catalog', 'search', 'nav.search'],
  ['library', '#/library', 'books', 'nav.libraryTab'],
  ['profile', '#/profile', 'person', 'nav.profile'],
];

let currentTab = 'home';

function renderTabbar() {
  if (!tabbar) return;
  const bal = wallet.balance();
  tabbar.setAttribute('aria-label', t('nav.sections'));
  tabbar.innerHTML = `<a class="side-brand" href="#/" aria-label="Pagelark, ${esc(t('nav.home'))}">${icon('mark')}<span>Pagelark</span></a>
    ${TABS.map(([id, href, ic, key]) => `<a class="tab" data-tab="${id}" href="${href}">${icon(ic, 'ic-off')}${icon(ic + '-fill', 'ic-on')}<span>${esc(t(key))}</span></a>`).join('')}
    <div class="side-bal">
      <span class="side-bal-cap">${esc(t('wallet.balance'))}</span>
      <span class="side-bal-fig"><span>${bal}</span>${coin('icon')}<span class="sr-only">${esc(i18n.tp('unit.coins', bal))}</span></span>
      <button class="btn btn-secondary btn-sm" data-act="topup">${esc(t('wallet.topUp'))}</button>
    </div>`;
  markTab(currentTab);
}

function markTab(id) {
  currentTab = id;
  for (const a of tabbar?.querySelectorAll('.tab') || []) {
    if (a.dataset.tab === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

/**
 * The navigation bar: a back button on pushed screens, a small centred title that
 * appears once the large title (or the hero) has scrolled under it, actions on the right.
 */
function navBar({ title = '', back = '', right = '', over = false } = {}) {
  return `<header class="nav${over ? ' nav-over' : ''}" data-nav>
    <div class="nav-row">
      <div class="nav-l">${back ? `<a class="navbtn" href="${back}" data-back aria-label="${esc(t('nav.back'))}">${icon('back')}</a>` : ''}</div>
      <p class="nav-title" aria-hidden="true">${esc(title)}</p>
      <div class="nav-r">${right}</div>
    </div>
  </header>`;
}

function largeTitle(title, { brand = false } = {}) {
  return `<div class="lt"><h1 class="lt-h${brand ? ' lt-brand' : ''}">${brand ? icon('mark') : ''}<span>${esc(title)}</span></h1></div>`;
}

function coinPill() {
  const bal = wallet.balance();
  return `<a class="coinpill" href="#/wallet" aria-label="${esc(t('wallet.balance'))}: ${esc(coinsText(bal))}">${coin()}<span aria-hidden="true">${bal}</span></a>`;
}

/* The bar turns solid (and shows its small title) once the large title has gone under it. */
let navEl = null;
let navTrigger = null;
function bindNav() {
  navEl = app.querySelector('[data-nav]');
  navTrigger = app.querySelector('.lt, .hero');
  onScroll();
}
function onScroll() {
  if (!navEl || !navEl.isConnected) return;
  const navBottom = navEl.getBoundingClientRect().bottom;
  const stuck = navTrigger ? navTrigger.getBoundingClientRect().bottom <= navBottom + 2 : window.scrollY > 2;
  navEl.classList.toggle('is-stuck', stuck);
}
let scrollTick = false;
window.addEventListener('scroll', () => {
  if (scrollTick) return;
  scrollTick = true;
  requestAnimationFrame(() => { scrollTick = false; onScroll(); });
}, { passive: true });

/* ---------------- cards ---------------- */

function coverHtml(s, cls = 'cover', lazy = true) {
  return s.cover
    ? `<img class="${cls}" src="${esc(media(s.cover))}" alt="" width="600" height="900"${lazy ? ' loading="lazy"' : ''} decoding="async">`
    : blankCoverHtml(s, cls);
}

/** The line that says how much of a story is free: chapters for a serial, pages otherwise. */
function freeLine(s) {
  if (owned(s.slug)) return t('catalog.owned');
  if (!isPaidStory(s)) return t('card.allFree');
  const chs = s.chapterCount ?? chapterCount(s);
  if (chs > 1) return s.freeChapters ? i18n.tp('card.freeCh', s.freeChapters) : '';
  return freePages(s) ? i18n.tp('story.freeLine', freePages(s)) : '';
}

/** The small badge on a cover: bought, all free, how much is free, or the lock and the price. */
function badgeHtml(s) {
  if (owned(s.slug)) return `<span class="badge badge-own">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>`;
  if (!isPaidStory(s)) return `<span class="badge badge-free">${esc(t('card.allFree'))}</span>`;
  const chs = s.chapterCount ?? chapterCount(s);
  const free = chs > 1 ? s.freeChapters || 0 : freePages(s);
  if (free) return `<span class="badge badge-part">${esc(t(chs > 1 ? 'card.badgeCh' : 'card.badgePg', { n: free }))}</span>`;
  return `<span class="badge badge-lock">${icon('lock', 'icon-xs lockic')}<span aria-hidden="true">${s.price}</span><span class="sr-only">${esc(t('coins', { n: s.price }))}</span></span>`;
}

/** One meta line under a card: the genre, the story's language when it is not the interface's, the price. */
function cardMeta(s) {
  const bits = [esc(t('genre.' + s.genre))];
  if (s.lang !== i18n.lang) bits.push(esc(t('langshort.' + s.lang)));
  const text = `<span class="meta-txt">${bits.join(' · ')}</span>`;
  if (!isPaidStory(s) || owned(s.slug)) return text;
  return `${text}<span class="meta-price"><span aria-hidden="true">·</span>${icon('lock', 'icon-xs')}<span aria-hidden="true">${s.price}</span><span class="sr-only">${esc(t('coins', { n: s.price }))}</span></span>`;
}

/** A cover card: the cover with its badge, the title (two lines at most), one meta line. */
function cardHtml(s) {
  const prog = progress.get(s.slug);
  const total = pageCount(s);
  const bar = prog && total ? `<span class="cbar" aria-hidden="true"><span style="width:${Math.round(((prog.page + 1) / total) * 100)}%"></span></span>` : '';
  const done = completionOf(s) === 'complete' ? `<span class="sr-only cchip-done"> · ${esc(t('status.complete'))}</span>` : '';
  return `<li class="card" style="--spot:${spot(s)}">
    <a class="card-link" href="#/s/${slugUrl(s)}">
      <span class="cv">${coverHtml(s)}${badgeHtml(s)}${bar}</span>
      <span class="card-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="card-meta">${cardMeta(s)}${done}</span>
    </a>
  </li>`;
}

function rowSection(id, title, items, { more = '', note = '', lg = false } = {}) {
  return `<section class="sec row row-${id}" aria-labelledby="h-${id}">
    <div class="sec-h"><h2 id="h-${id}">${esc(title)}</h2>${more ? `<a class="more" href="${more}">${esc(t('home.seeAll'))}${icon('chevron')}</a>` : ''}</div>
    ${note ? `<p class="sec-note">${esc(note)}</p>` : ''}
    <ul class="hs${lg ? ' hs-lg' : ''}">${items.map((s) => cardHtml(s)).join('')}</ul>
  </section>`;
}

/* ---------------- home ---------------- */

/** The big covers at the top: what the admin marked Popular, topped up from the shelf. */
function featuredOf(entries) {
  const out = sortCatalog(entries.filter((e) => e.featured), 'shelf').slice(0, 6);
  const want = Math.min(3, entries.length);
  for (const s of sortCatalog(entries, 'shelf')) {
    if (out.length >= want) break;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

function slideHtml(s, i, n) {
  const prog = progress.get(s.slug);
  const acc = access(s.slug);
  const total = pageCount(s);
  const resumeAt = prog ? clampReadable(s, prog.page, acc) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < total;
  const meta = [t('type.' + storyType(s)), t('genre.' + s.genre)];
  const free = freeLine(s);
  if (free && isPaidStory(s) && !owned(s.slug)) meta.push(free);
  const tag = owned(s.slug) ? `${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}`
    : !isPaidStory(s) ? esc(t('card.allFree'))
    : `${icon('lock', 'icon-xs lockic')}<span aria-hidden="true">${s.price}</span><span class="sr-only">${esc(t('coins', { n: s.price }))}</span>`;
  const blurb = String(s.description || '').trim();
  return `<li class="slide" style="--spot:${spot(s)}" aria-roledescription="slide" aria-label="${esc(t('home.slide', { n: i + 1, total: n }))}">
    <a class="slide-link" href="#/s/${slugUrl(s)}">
      ${s.cover ? `<span class="slide-bg" aria-hidden="true"><img src="${esc(media(s.cover))}" alt="" loading="lazy" decoding="async"></span>` : ''}
      <span class="slide-art">${coverHtml(s, 'cover', i > 0)}</span>
      <span class="slide-scrim" aria-hidden="true"></span>
      <span class="slide-body">
        <span class="slide-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
        <span class="slide-meta">${esc(meta.join(' · '))}</span>
        ${blurb ? `<span class="slide-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 200))}</span>` : ''}
      </span>
    </a>
    <div class="slide-act">
      <a class="slide-go" href="#/r/${slugUrl(s)}/${canResume ? resumeAt + 1 : 1}">${icon('play')}${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}</a>
      <span class="slide-tag">${tag}</span>
    </div>
  </li>`;
}

function carouselHtml(list) {
  if (!list.length) return '';
  return `<section class="carousel" aria-roledescription="carousel" aria-label="${esc(t('home.featured'))}">
    <ul class="slides">${list.map((s, i) => slideHtml(s, i, list.length)).join('')}</ul>
    ${list.length > 1 ? `<div class="dots">${list.map((_, i) => `<button class="dot-btn" data-slide="${i}" aria-label="${esc(t('home.slide', { n: i + 1, total: list.length }))}"${i === 0 ? ' aria-current="true"' : ''}></button>`).join('')}</div>` : ''}
  </section>`;
}

function bindCarousel() {
  const track = app.querySelector('.slides');
  const dots = [...app.querySelectorAll('.dot-btn')];
  if (!track || dots.length < 2) return;
  const slides = [...track.children];
  const step = () => slides[1].offsetLeft - slides[0].offsetLeft || 1;
  const update = () => {
    let i = Math.round(track.scrollLeft / step());
    if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 4) i = slides.length - 1;
    i = Math.max(0, Math.min(slides.length - 1, i));
    dots.forEach((d, k) => (k === i ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
  };
  let tick = false;
  track.addEventListener('scroll', () => {
    if (tick) return;
    tick = true;
    requestAnimationFrame(() => { tick = false; update(); });
  }, { passive: true });
  dots.forEach((d) => d.addEventListener('click', () => {
    track.scrollTo({ left: Number(d.dataset.slide) * step(), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }));
}

/** A "continue reading" card: which chapter, how far in, and the way straight back. */
function contHtml(s, p) {
  const total = Math.max(1, pageCount(s));
  const page = Math.min(p.page + 1, total);
  const where = `${p.chapter && p.chapters > 1 ? t('chapter.of', { n: p.chapter, total: p.chapters }) + ' · ' : ''}${t('card.at', { n: page, total })}`;
  return `<li style="--spot:${spot(s)}"><a class="cont" href="#/r/${slugUrl(s)}/${page}">
    <span class="cv">${coverHtml(s)}</span>
    <span class="cont-text">
      <span class="cont-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="cont-where">${esc(where)}</span>
      <span class="pbar" aria-hidden="true"><span style="width:${Math.round((page / total) * 100)}%"></span></span>
    </span>
    <span class="cont-play" aria-hidden="true">${icon('play')}</span>
    <span class="sr-only">${esc(t('story.continue', { n: page }))}</span>
  </a></li>`;
}

/** Rich rows for a shelf of two or three stories, where cover strips would look empty. */
function storyRow(s) {
  const blurb = String(s.description || '').trim();
  const chs = s.chapterCount ?? chapterCount(s);
  const tags = owned(s.slug)
    ? `<span class="mini is-tint">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>`
    : `<span class="mini is-tint">${esc(freeLine(s) || t('card.allFree'))}</span>${isPaidStory(s) ? `<span class="mini">${icon('lock', 'icon-xs')}${priceHtml(s.price)}</span>` : ''}`;
  return `<li style="--spot:${spot(s)}"><a class="srow" href="#/s/${slugUrl(s)}">
    <span class="cv">${coverHtml(s)}</span>
    <span class="srow-main">
      <span class="srow-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="srow-meta">${esc([t('type.' + storyType(s)), t('genre.' + s.genre), chs > 1 ? i18n.tp('card.chapters', chs) : t('pages', { n: pageCount(s) })].join(' · '))}</span>
      ${blurb ? `<span class="srow-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 160))}</span>` : ''}
      <span class="srow-tags">${tags}</span>
    </span>
  </a></li>`;
}

function howItWorks() {
  const row = (ic, title, sub) => `<li class="cell"><span class="cell-ic is-tint">${icon(ic)}</span><span class="cell-main"><span class="cell-title">${esc(t(title))}</span><span class="cell-sub">${esc(t(sub))}</span></span></li>`;
  return `<section class="sec how" aria-labelledby="h-how">
    <div class="sec-h"><h2 id="h-how">${esc(t('home.how'))}</h2></div>
    <ul class="group has-icons">
      ${row('book', 'band.free', 'band.freeSub')}
      ${row('coin', 'band.test', 'band.testSub')}
      ${row('globe', 'band.langs', 'band.langsSub')}
      ${row('moon', 'band.themes', 'band.themesSub')}
    </ul>
  </section>`;
}

function welcomeHtml() {
  return `<section class="welcome shelf-empty" aria-labelledby="empty-title">
    <div class="welcome-art" aria-hidden="true"><span></span><span></span><span>${icon('mark')}</span></div>
    <h2 id="empty-title">${esc(t('home.emptyTitle'))}</h2>
    <p>${esc(t('home.emptyBody'))}</p>
  </section>`;
}

async function viewHome() {
  const cat = await loadCatalog();
  const entries = cat.stories;
  const bySlug = new Map(entries.map((s) => [s.slug, s]));
  const reading = progress.all().filter((p) => bySlug.has(p.slug) && (p.page > 0 || owned(p.slug)) && !isFinished(bySlug.get(p.slug), p));
  const head = `${navBar({ title: 'Pagelark', right: coinPill() })}${largeTitle('Pagelark', { brand: true })}`;
  if (!entries.length) {
    app.innerHTML = `<div class="screen home is-empty">${head}${welcomeHtml()}${howItWorks()}</div>`;
    return;
  }
  const few = entries.length <= 3;
  const slides = featuredOf(entries);
  const cont = reading.length
    ? `<section class="sec row-continue" aria-labelledby="h-continue">
        <div class="sec-h"><h2 id="h-continue">${esc(t('home.continue'))}</h2>${reading.length > 1 ? `<a class="more" href="#/library">${esc(t('home.seeAll'))}${icon('chevron')}</a>` : ''}</div>
        <ul class="hs cont-list">${reading.slice(0, 8).map((p) => contHtml(bySlug.get(p.slug), p)).join('')}</ul>
      </section>`
    : '';
  let body = '';
  if (few) {
    body = `${entries.length > 1 ? `<section class="sec shelf-few" aria-labelledby="h-shelf">
        <div class="sec-h"><h2 id="h-shelf">${esc(t('home.shelf'))}</h2></div>
        <ul class="group has-thumbs">${sortCatalog(entries, 'shelf').map(storyRow).join('')}</ul>
      </section>` : ''}${howItWorks()}`;
  } else {
    const inSlides = new Set(slides.map((s) => s.slug));
    const cols = (cat.collections || [])
      .map((c) => ({ c, items: (c.slugs || []).map((x) => bySlug.get(x)).filter(Boolean) }))
      .filter((x) => x.items.length >= 2);
    const colRow = (x, lg) => ({ id: 'c-' + x.c.id, title: x.c.title, items: x.items, opts: { more: `#/shelf/${encodeURIComponent(x.c.id)}`, note: String(x.c.note || ''), lg } });
    const plan = [];
    if (cols[0]) plan.push(colRow(cols[0], true));
    plan.push({ id: 'popular', title: t('home.popular'), items: sortCatalog(entries.filter((e) => e.featured && !inSlides.has(e.slug)), 'shelf'), opts: { more: '#/shelf/popular' } });
    plan.push({ id: 'new', title: t('home.new'), items: sortCatalog(entries, 'new').slice(0, 12), opts: { more: '#/catalog?sort=new' } });
    for (const x of cols.slice(1)) plan.push(colRow(x, false));
    plan.push({ id: 'updated', title: t('home.updated'), items: sortCatalog(entries.filter(wasUpdated), 'updated').slice(0, 12), opts: { more: '#/catalog?sort=updated' }, min: 2 });
    for (const g of GENRES) plan.push({ id: 'g-' + g, title: t('genre.' + g), items: sortCatalog(entries.filter((e) => e.genre === g), 'shelf'), opts: { more: `#/catalog?genre=${g}` }, min: 3 });
    // A story never sits in two rows in a row, nor more than twice on the page; a row
    // left with too few stories is dropped, since a strip of one card reads as a mistake.
    const seen = new Map();
    let prev = new Set();
    const rows = [];
    for (const row of plan) {
      const items = row.items.filter((x) => !prev.has(x.slug) && (seen.get(x.slug) || 0) < 2);
      if (items.length < (row.min || 2)) continue;
      items.forEach((x) => seen.set(x.slug, (seen.get(x.slug) || 0) + 1));
      prev = new Set(items.map((x) => x.slug));
      rows.push(rowSection(row.id, row.title, items, row.opts));
    }
    const genres = GENRES.map((g) => ({ g, n: entries.filter((e) => e.genre === g).length })).filter((x) => x.n);
    const chips = genres.length > 1
      ? `<section class="sec row-genres" aria-labelledby="h-genres">
          <div class="sec-h"><h2 id="h-genres">${esc(t('home.genres'))}</h2><a class="more" href="#/catalog">${esc(t('home.allStories'))}${icon('chevron')}</a></div>
          <ul class="gchips">${genres.map((x) => `<li><a class="gchip" href="#/catalog?genre=${x.g}">${esc(t('genre.' + x.g))}<i>${x.n}</i></a></li>`).join('')}</ul>
        </section>`
      : '';
    body = `${chips}${rows.join('')}`;
  }
  app.innerHTML = `<div class="screen home">${head}${carouselHtml(slides)}${cont}${body}</div>`;
  bindCarousel();
}

/* ---------------- search (the catalog) ---------------- */

const EMPTY_FILTERS = { q: '', genre: '', lang: '', type: '', free: '', completion: '', sort: 'shelf' };
const filters = { ...EMPTY_FILTERS };
let drawGridFn = null;
const FILTER_KEYS = ['genre', 'lang', 'type', 'free', 'completion'];
const activeFilterCount = () => FILTER_KEYS.filter((k) => filters[k]).length;

function chipGroup(name, label, values, labelOf) {
  if (values.length < 2 && !filters[name]) return '';
  return `<fieldset class="fgroup"><legend>${esc(label)}</legend><div class="chips">
    <button class="chip" data-filter="${name}" data-value="" aria-pressed="${!filters[name]}">${esc(t('catalog.all'))}</button>
    ${values.map((v) => `<button class="chip" data-filter="${name}" data-value="${esc(v)}" aria-pressed="${filters[name] === v}">${esc(labelOf(v))}</button>`).join('')}
  </div></fieldset>`;
}

function syncChips(root) {
  root?.querySelectorAll('[data-filter]').forEach((c) => c.setAttribute('aria-pressed', String(filters[c.dataset.filter] === c.dataset.value)));
}

function applyChip(chip) {
  const name = chip.dataset.filter;
  const v = chip.dataset.value;
  filters[name] = chip.dataset.toggle && filters[name] === v ? '' : v;
}

async function openFilters(cat) {
  const f = facets(cat.stories);
  const count = () => filterCatalog(cat.stories, filters).length;
  await openSheet(
    `<div class="sheet-head"><h2>${esc(t('catalog.filters'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body fsheet">
       ${chipGroup('genre', t('catalog.genre'), f.genres, (v) => t('genre.' + v))}
       ${chipGroup('completion', t('catalog.status'), f.completions, (v) => t('status.' + v))}
       ${chipGroup('type', t('catalog.type'), f.types, (v) => t('type.' + v))}
       ${chipGroup('lang', t('catalog.lang'), f.langs, (v) => t('langname.' + v))}
       <fieldset class="fgroup"><legend>${esc(t('catalog.freePages'))}</legend><div class="chips">
         ${['', ...FREE_STEPS].map((v) => `<button class="chip" data-filter="free" data-value="${v}" aria-pressed="${filters.free === v}">${esc(t(v === '' ? 'catalog.freeAny' : v === 'all' ? 'catalog.freeAll' : 'catalog.free' + v))}</button>`).join('')}
       </div></fieldset>
       <fieldset class="fgroup"><legend>${esc(t('catalog.sort'))}</legend><div class="chips">
         ${SORTS.map((s) => `<button class="chip" data-sort="${s}" aria-pressed="${filters.sort === s}">${esc(t('sort.' + s))}</button>`).join('')}
       </div></fieldset>
     </div>
     <div class="sheet-foot">
       <button class="btn btn-primary" data-close data-act="show">${esc(i18n.tp('catalog.showN', count()))}</button>
       <button class="linkbtn freset" data-act="freset" style="align-self:center">${esc(t('catalog.reset'))}</button>
     </div>`,
    {
      label: t('catalog.filters'),
      cls: 'filters-sheet',
      onMount(d) {
        const refresh = () => {
          syncChips(d);
          d.querySelectorAll('[data-sort]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.sort === filters.sort)));
          d.querySelector('[data-act=show]').textContent = i18n.tp('catalog.showN', count());
          drawGridFn?.();
        };
        d.addEventListener('click', (e) => {
          const chip = e.target.closest('[data-filter]');
          if (chip) { applyChip(chip); refresh(); }
          const so = e.target.closest('[data-sort]');
          if (so) { filters.sort = so.dataset.sort; refresh(); }
          if (e.target.closest('[data-act=freset]')) { Object.assign(filters, { ...EMPTY_FILTERS, q: filters.q }); refresh(); }
        });
      },
    },
  );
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
  const quick = (name, value, label, toggle = false) => `<button class="chip" data-filter="${name}" data-value="${esc(value)}"${toggle ? ' data-toggle="1"' : ''} aria-pressed="false">${esc(label)}</button>`;
  app.innerHTML = `<div class="screen catalog">
    ${navBar({ title: t('nav.search') })}
    ${largeTitle(t('nav.search'))}
    ${empty ? `<div class="empty" id="empty"><span class="empty-ic">${icon('books')}</span><h2>${esc(t('home.emptyTitle'))}</h2><p>${esc(t('catalog.emptyShelf'))}</p></div>` : `
    <div class="search-top" role="search">
      <label class="searchfield">${icon('search', 'icon-s')}<span class="sr-only">${esc(t('nav.search'))}</span>
        <input id="cat-q" type="search" value="${esc(filters.q)}" placeholder="${esc(t('search.placeholder'))}" autocomplete="off" enterkeyhint="search">
        <button type="button" class="search-clear" data-act="clear-q" aria-label="${esc(t('catalog.clear'))}"${filters.q ? '' : ' hidden'}>${icon('clear')}</button>
      </label>
    </div>
    <div class="fchips" role="group" aria-label="${esc(t('catalog.filters'))}">
      <button class="chip" data-act="filters" aria-haspopup="dialog">${icon('sliders', 'icon-s')}${esc(t('catalog.filters'))}<span class="chip-n" id="fcount"></span></button>
      <span class="sep" aria-hidden="true"></span>
      ${quick('genre', '', t('catalog.all'))}
      ${f.genres.map((g) => quick('genre', g, t('genre.' + g))).join('')}
      <span class="sep" aria-hidden="true"></span>
      ${quick('free', 'all', t('card.allFree'), true)}
      ${f.completions.includes('complete') ? quick('completion', 'complete', t('status.complete'), true) : ''}
    </div>
    <div class="resbar">
      <span class="rescount" id="cat-count" aria-live="polite"></span>
      <label class="sortsel"><span class="sr-only">${esc(t('catalog.sort'))}</span>
        <select name="sort">${SORTS.map((s) => `<option value="${s}"${filters.sort === s ? ' selected' : ''}>${esc(t('sort.' + s))}</option>`).join('')}</select>${icon('down')}
      </label>
    </div>
    <ul class="grid" id="grid"></ul>
    <div class="empty" id="empty" hidden><span class="empty-ic">${icon('search')}</span><p>${esc(t('catalog.empty'))}</p><button class="btn btn-secondary btn-sm" data-act="reset">${esc(t('catalog.reset'))}</button></div>`}
  </div>`;
  if (empty) { drawGridFn = null; return; }

  const drawGrid = () => {
    const grid = app.querySelector('#grid');
    if (!grid) return;
    const list = sortCatalog(filterCatalog(cat.stories, filters), filters.sort);
    grid.innerHTML = list.map((s) => cardHtml(s)).join('');
    app.querySelector('#empty').hidden = list.length > 0;
    app.querySelector('#cat-count').textContent = i18n.tp('catalog.count', list.length);
    app.querySelector('#fcount').textContent = activeFilterCount() ? String(activeFilterCount()) : '';
    app.querySelector('select[name=sort]').value = filters.sort;
    syncChips(app.querySelector('.fchips'));
  };
  drawGrid();
  drawGridFn = drawGrid;

  const q = app.querySelector('#cat-q');
  const clear = app.querySelector('[data-act=clear-q]');
  q.addEventListener('input', () => { filters.q = q.value; clear.hidden = !q.value; drawGrid(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') q.blur(); });
  clear.addEventListener('click', () => { q.value = ''; filters.q = ''; clear.hidden = true; drawGrid(); q.focus(); });
  app.querySelector('select[name=sort]').addEventListener('change', (e) => { filters.sort = e.target.value; drawGrid(); });
  app.querySelector('.fchips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (chip) { applyChip(chip); drawGrid(); }
    if (e.target.closest('[data-act=filters]')) openFilters(cat);
  });
  app.querySelector('#empty [data-act=reset]').addEventListener('click', () => {
    Object.assign(filters, EMPTY_FILTERS);
    q.value = '';
    clear.hidden = true;
    drawGrid();
  });
  if (query?.has('focus')) q.focus();
}

/* ---------------- a whole shelf ("see all") ---------------- */

async function viewShelf(id) {
  const cat = await loadCatalog();
  const bySlug = new Map(cat.stories.map((s) => [s.slug, s]));
  let title = '';
  let note = '';
  let items = [];
  if (id === 'popular') {
    title = t('home.popular');
    items = sortCatalog(cat.stories.filter((e) => e.featured), 'shelf');
  } else {
    const c = (cat.collections || []).find((x) => String(x.id) === id);
    if (c) { title = c.title; note = String(c.note || ''); items = (c.slugs || []).map((x) => bySlug.get(x)).filter(Boolean); }
  }
  if (!title) return viewNotFound();
  app.innerHTML = `<div class="screen shelf">
    ${navBar({ title, back: '#/' })}
    ${largeTitle(title)}
    ${note ? `<p class="sec-note shelf-note">${esc(note)}</p>` : ''}
    <div class="resbar"><span class="rescount">${esc(i18n.tp('catalog.count', items.length))}</span></div>
    <ul class="grid">${items.map((s) => cardHtml(s)).join('')}</ul>
  </div>`;
}

/* ---------------- story page ---------------- */

function factsHtml(s) {
  const chs = chapterCount(s);
  const rows = [
    ['story.type', esc(t('type.' + storyType(s)))],
    ['catalog.status', esc(t('status.' + completionOf(s)))],
    ['story.genre', esc(t('genre.' + s.genre))],
    ['story.lang', esc(t('langname.' + s.lang))],
  ];
  if (chs > 1) rows.push(['story.chapterCount', String(chs)]);
  rows.push(['story.length', esc(t('pages', { n: pageCount(s) }))]);
  rows.push(['story.free', isPaidStory(s) ? esc(chs > 1 ? i18n.tp('card.freeCh', chaptersOf(s).filter((c) => c.free).length) : t('pages', { n: freePages(s) })) : esc(t('card.allFree'))]);
  if (isPaidStory(s)) rows.push(['story.price', priceHtml(s.price)]);
  if (s.createdAt) rows.push(['story.added', esc(i18n.date(s.createdAt))]);
  if (wasUpdated(s)) rows.push(['story.updated', esc(i18n.date(s.updatedAt))]);
  return `<dl class="group facts">${rows.map(([k, v]) => `<div class="cell"><dt class="cell-main"><span class="cell-title">${esc(t(k))}</span></dt><dd class="cell-val">${v}</dd></div>`).join('')}</dl>`;
}

/** The section header that says where the paid part starts. */
function gateHtml(s, { chapters = false } = {}) {
  const own = owned(s.slug);
  const rest = paidPages(s);
  return `<div class="pgate${own ? ' is-open' : ''}">
    <span class="pgate-t"><b>${esc(chapters && !own ? t('paywall.title') : t('story.paidPart', { rest: t('pages', { n: rest }) }))}</b><span>${esc(t(own ? 'story.ownedHint' : 'story.paidHint'))}</span></span>
    ${own ? '' : priceHtml(s.price)}
  </div>`;
}

/** The page list of a story with no chapters: free pages, then the paid part under its header. */
function pagesList(s) {
  const [ch] = chaptersOf(s);
  const acc = access(s.slug);
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const paid = isPaidStory(s);
  const row = (i) => {
    const n = ch.first + i;
    const locked = !chapterUnlocked(ch, acc) && i >= ch.freeUntil;
    const p = ch.pages[i];
    const label = locked ? t('story.page', { n: n + 1 }) : (excerpt(p.text, 84) || t('story.page', { n: n + 1 }));
    const end = locked
      ? `<span class="chend">${icon('lock', 'lockic', t('story.locked'))}</span>`
      : n <= readUpTo ? `<span class="chend">${icon('check', 'tickic', t('story.mapRead'))}</span>`
      : p.image ? `<span class="chend">${icon('image', 'lockic', t('story.withImage'))}</span>` : '';
    const inner = `<span class="chnum">${n + 1}</span><span class="cell-main"><span class="pexc" lang="${esc(s.lang)}">${esc(label)}</span></span>${end}`;
    return `<li class="prow${locked ? ' is-locked' : ''}${n <= readUpTo ? ' is-read' : ''}">${locked ? `<span class="cell">${inner}</span>` : `<a class="cell" href="#/r/${slugUrl(s)}/${n + 1}">${inner}${chev()}</a>`}</li>`;
  };
  const split = paid ? ch.freeUntil : ch.pageCount;
  const free = Array.from({ length: split }, (_, i) => row(i)).join('');
  const rest = Array.from({ length: ch.pageCount - split }, (_, i) => row(split + i)).join('');
  return `${free ? `<ol class="group has-icons plist">${free}</ol>` : ''}${paid ? gateHtml(s) : ''}${rest ? `<ol class="group has-icons plist">${rest}</ol>` : ''}`;
}

/** The chapter list: number, title, pages, and free / open / locked with its price. */
function chapterList(s) {
  const chs = chaptersOf(s);
  if (chs.length === 1 && chs[0].implicit) return pagesList(s);
  const acc = access(s.slug);
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const firstLocked = chs.find((c) => !chapterUnlocked(c, acc));
  const groups = [{ gate: false, rows: [] }];
  for (const ch of chs) {
    const open = chapterUnlocked(ch, acc);
    if (!open && firstLocked === ch) groups.push({ gate: true, rows: [] });
    const last = ch.first + ch.pageCount - 1;
    const read = ch.pageCount > 0 && readUpTo >= last;
    const here = !read && readUpTo >= ch.first && readUpTo <= last;
    const end = !open ? `<span class="chend">${icon('lock', 'lockic')}${priceHtml(ch.price)}</span>`
      : read ? `<span class="chend">${icon('check', 'tickic', t('chapter.read'))}</span>`
      : here ? `<span class="chend is-here">${esc(t('chapter.here'))}</span>`
      : `<span class="chend is-free">${esc(t(ch.free ? 'chapter.free' : 'chapter.open'))}</span>`;
    const resume = here && readUpTo > ch.first ? readUpTo + 1 : ch.first + 1;
    const sub = `${t('pages', { n: ch.pageCount })}${open && !ch.free ? ' · ' + t('chapter.open') : ''}`;
    groups[groups.length - 1].rows.push(`<li class="chrow${open ? '' : ' is-locked'}${read ? ' is-read' : ''}${here ? ' is-here' : ''}">
      <a class="cell" href="#/r/${slugUrl(s)}/${resume}">
        <span class="chnum">${ch.number}</span>
        <span class="cell-main"><span class="cell-title" lang="${esc(s.lang)}">${esc(ch.title.trim() || t('chapter.untitled'))}</span><span class="cell-sub">${esc(sub)}</span></span>
        ${end}${chev()}
      </a>
    </li>`);
  }
  return groups.map((g) => `${g.gate ? gateHtml(s, { chapters: true }) : ''}${g.rows.length ? `<ol class="group has-icons chlist">${g.rows.join('')}</ol>` : ''}`).join('');
}

async function viewStory(slug) {
  const cat = await loadCatalog();
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const acc = access(slug);
  const own = acc.owned;
  const prog = progress.get(slug);
  const paid = isPaidStory(s);
  const total = pageCount(s);
  const resumeAt = prog ? clampReadable(s, prog.page, acc) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < total;
  const chs = chaptersOf(s);
  const chapters = !(chs.length === 1 && chs[0].implicit);
  const tags = (s.tags || []).filter(Boolean);
  const done = completionOf(s) === 'complete';

  const stats = [];
  if (chapters) stats.push([String(chs.length), stripNum(i18n.tp('card.chapters', chs.length))]);
  stats.push([String(total), i18n.tp('unit.pages', total)]);
  if (own) stats.push([esc(t('catalog.owned')), t('stat.access')]);
  else if (!paid) stats.push([esc(t('card.allFree')), t('stat.access')]);
  else stats.push([String(chapters ? chs.filter((c) => c.free).length : freePages(s)), t('stat.free')]);
  if (!chapters && paid && !own) stats.push([priceHtml(s.price), t('unit.price')]);

  const readLabel = canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read');
  const actions = `<div class="actbar hero-acts-bar">
      ${paid && !own ? `<button class="btn btn-secondary btn-buy" data-act="buy">${esc(t('story.buyShort'))} ${priceHtml(s.price)}</button>` : ''}
      <a class="btn btn-primary${canResume ? ' btn-2l' : ''}" href="#/r/${slugUrl(s)}/${canResume ? resumeAt + 1 : 1}" data-act="read" aria-label="${esc(readLabel)}">${canResume ? `<span>${esc(t('story.resume'))}</span><small>${esc(t('library.at', { n: resumeAt + 1, total }))}</small>` : esc(readLabel)}</a>
      ${paid && !own ? `<span class="actbar-note"><span class="testtag">${esc(t('app.testMode'))}</span></span>` : ''}
    </div>`;
  const like = similarStories(cat.stories, s, { limit: 8 });

  app.innerHTML = `<div class="screen story has-actbar" style="--spot:${spot(s)}">
    ${navBar({ title: s.title, back: '#/', over: true })}
    <header class="hero">
      <div class="hero-bg" aria-hidden="true">${s.cover ? `<img src="${esc(media(s.cover))}" alt="">` : ''}</div>
      <span class="cv hero-cover">${coverHtml(s, 'cover', false)}${own ? `<span class="badge badge-own">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>` : ''}</span>
      <h1 class="tp-title" lang="${esc(s.lang)}">${esc(s.title)}</h1>
      ${s.author ? `<p class="hero-author">${esc(s.author)}</p>` : ''}
      <p class="tags tp-badges">
        <span class="tag">${esc(t('type.' + storyType(s)))}</span>
        <span class="tag${done ? ' is-done' : ''}">${icon(done ? 'check' : 'clock', 'icon-xs')}${esc(t('status.' + completionOf(s)))}</span>
        <span class="tag">${esc(t('genre.' + s.genre))}</span>
        <span class="tag">${esc(t('langshort.' + s.lang))}</span>
        ${wasUpdated(s) ? `<span class="tag">${esc(t('card.updatedShort', { date: i18n.date(s.updatedAt) }))}</span>` : ''}
      </p>
      <dl class="stats" style="grid-template-columns:repeat(${Math.min(3, stats.length)},minmax(0,1fr))">${stats.slice(0, 3).map(([v, l]) => `<div><dt>${esc(l)}</dt><dd>${v}</dd></div>`).join('')}</dl>
      ${actions}
    </header>
    <div class="story-body">
      <div class="story-seg"><div class="seg" role="tablist" aria-label="${esc(s.title)}">
        <button role="tab" id="tab-about" aria-controls="panel-about" aria-selected="true">${esc(t('story.tabAbout'))}</button>
        <button role="tab" id="tab-pages" aria-controls="panel-pages" aria-selected="false" tabindex="-1">${esc(chapters ? t('story.tabChapters') : t('story.tabPages'))}<span class="seg-n">${chapters ? chs.length : total}</span></button>
      </div></div>
      <section class="tpanel" role="tabpanel" id="panel-about" aria-labelledby="tab-about">
        ${String(s.description || '').trim() ? `<p class="desc is-clamped" id="desc" lang="${esc(s.lang)}">${esc(s.description)}</p>
          <div class="desc-more"><button class="linkbtn" data-act="more" aria-controls="desc" aria-expanded="false" hidden>${esc(t('story.more'))}</button></div>` : ''}
        ${tags.length ? `<ul class="utags" aria-label="${esc(t('story.tags'))}">${tags.map((x) => `<li><a class="tag" href="#/catalog?q=${encodeURIComponent(x)}" lang="${esc(s.lang)}">#${esc(x)}</a></li>`).join('')}</ul>` : ''}
        <h2 class="group-h">${esc(t('story.details'))}</h2>
        ${factsHtml(s)}
        ${canResume ? `<div class="foot-act"><a class="linkbtn" href="#/r/${slugUrl(s)}/1">${esc(t('story.restart'))}</a></div>` : ''}
      </section>
      <section class="tpanel" role="tabpanel" id="panel-pages" aria-labelledby="tab-pages" hidden>
        ${chapterList(s)}
      </section>
    </div>
    ${like.length >= 2 ? rowSection('similar', t('story.similar'), like) : ''}
  </div>`;

  const desc = app.querySelector('#desc');
  const more = app.querySelector('[data-act=more]');
  if (desc && more) {
    requestAnimationFrame(() => { if (desc.scrollHeight > desc.clientHeight + 2) more.hidden = false; });
    more.addEventListener('click', () => {
      const open = !desc.classList.toggle('is-clamped');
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
    if (await buyWholeStory(s)) { renderTabbar(); await viewStory(slug); bindNav(); }
  });
}

/**
 * Buying the whole story spends coins; when there are not enough, the reader is offered
 * the test top-up and the purchase goes through straight after.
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
  app.innerHTML = `<div class="screen">${navBar({ back: '#/' })}<div class="empty empty-page"><span class="empty-ic">${icon('book')}</span><p>${esc(t('story.notFound'))}</p><a class="btn btn-primary" href="#/catalog">${esc(t('story.toCatalog'))}</a></div></div>`;
}

/* ---------------- money: the top-up ---------------- */

function packsHtml(start) {
  const balance = wallet.balance();
  return `<div class="group has-icons packs" role="radiogroup" aria-label="${esc(t('wallet.topUpTitle'))}">
    ${COIN_PACKS.map((n) => `<label class="cell pack">
      <span class="cell-ic is-tint pack-ic">${coin()}</span>
      <span class="cell-main"><span class="cell-title">${esc(coinsText(n))}</span><span class="cell-sub">${esc(t('wallet.after', { n: balance + n }))}</span></span>
      <input type="radio" name="pack" value="${n}"${n === start ? ' checked' : ''}><span class="radio" aria-hidden="true"></span>
    </label>`).join('')}
  </div>`;
}

const topUpLabel = (n) => `${esc(t('wallet.topUpBy'))} ${priceHtml(n)}`;

/** The one place money enters: a pack of test coins, chosen in a sheet built like a payment screen. */
async function openTopUp() {
  const start = COIN_PACKS[Math.min(1, COIN_PACKS.length - 1)];
  const amount = (n) => `<span class="balance-fig"><b>+${n}</b>${coin('icon')}</span>`;
  const picked = await openSheet(
    `<div class="sheet-head"><h2>${esc(t('wallet.topUpTitle'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body">
       <div class="topup-amount">
         <p class="topup-figure" aria-live="polite">${amount(start)}</p>
         <span class="balance-unit">${esc(t('wallet.balance'))}: ${esc(coinsText(wallet.balance()))}</span>
         <span class="testtag" style="margin-top:10px">${esc(t('app.testMode'))}</span>
       </div>
       <p class="topup-text">${esc(t('wallet.topUpBody'))}</p>
       ${packsHtml(start)}
     </div>
     <div class="sheet-foot"><button class="btn btn-primary" data-act="topup-go" data-close="${start}">${topUpLabel(start)}</button></div>`,
    {
      label: t('wallet.topUpTitle'),
      cls: 'is-tinted topup-sheet',
      onMount(d) {
        const go = d.querySelector('[data-act=topup-go]');
        const fig = d.querySelector('.topup-figure');
        d.querySelector('.packs').addEventListener('change', (e) => {
          const n = Number(e.target.value);
          go.dataset.close = String(n);
          go.innerHTML = topUpLabel(n);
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
  renderTabbar();
  return r;
}

/* ---------------- reader ---------------- */

let cleanupReader = null;

function leafHtml(story, slot, acc) {
  const chs = chaptersOf(story);
  const ch = chs[slot.ci ?? 0] || chs[0];
  if (slot.type === 'page') {
    const p = ch.pages[slot.pi ?? 0] || { text: '', image: '' };
    const title = ch.title.trim();
    const sub = chs.length > 1 && !ch.implicit ? `${t('chapter.n', { n: 1 })}${title ? ' · ' + title : ''}` : story.author || '';
    const head = slot.index === 0
      ? `<header class="opening"><h1 lang="${esc(story.lang)}">${esc(story.title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</header>`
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
      <span class="chcard-num" aria-hidden="true">${ch.number}</span>
      <h2 class="chcard-title" lang="${esc(story.lang)}"><span class="sr-only">${esc(t('chapter.n', { n: ch.number }))}. </span>${esc(title || t('chapter.untitled'))}</h2>
      <p class="chcard-meta">${esc(t('chapter.n', { n: ch.number }))} · ${esc(t('pages', { n: ch.pageCount }))}${ch.free ? '' : chapterUnlocked(ch, acc) ? ` · ${esc(t('chapter.open'))}` : ` · ${esc(t('chapter.locked'))}`}</p>
    </div>`;
  }
  if (slot.type === 'paywall') {
    const perChapter = chs.filter((c) => !c.free).reduce((n, c) => n + c.price, 0);
    const balance = wallet.balance();
    const flat = chs.length === 1 && chs[0].implicit;
    const price = flat ? story.price : ch.price;
    const short = Math.max(0, price - balance);
    const rest = flat ? paidPages(story) : ch.pageCount - ch.freeUntil;
    return `<div class="pw-scene" aria-hidden="true">
        ${story.cover ? `<img class="pw-bg" src="${esc(media(story.cover))}" alt="">` : ''}
        <span class="cv pw-thumb">${coverHtml(story, 'cover', false)}<span class="pw-lock">${icon('lock', 'ic-shut')}${icon('unlock', 'ic-open')}</span></span>
      </div>
      <section class="pw-sheet" aria-labelledby="pw-title">
        <div class="grip" aria-hidden="true"></div>
        <div class="pw-head">
          <h2 class="pw-title" id="pw-title">${esc(flat ? t('paywall.title') : t('paywall.chapterTitle'))}</h2>
          ${flat ? '' : `<p class="pw-ch" lang="${esc(story.lang)}">${esc(t('chapter.n', { n: ch.number }))}${ch.title.trim() ? ' · ' + esc(ch.title.trim()) : ''}</p>`}
          <p class="pw-body">${esc(flat ? t('paywall.body', { rest: t('pages', { n: rest }) }) : t('paywall.chapterBody', { n: ch.number }))}</p>
        </div>
        <p class="pw-price"><b aria-hidden="true">${price}</b>${coin('icon')}<span class="sr-only">${esc(t('story.price'))}: ${esc(t('coins', { n: price }))}</span></p>
        <p class="pw-balance"><span>${esc(t('wallet.balance'))}: <b>${esc(coinsText(balance))}</b></span>${short ? `<span class="pw-short">${esc(i18n.tp('paywall.short', short))}</span>` : ''}</p>
        <div class="pw-go">
          <button class="btn btn-secondary btn-round pw-back" data-act="prev" aria-label="${esc(t('paywall.back'))}">${icon('back')}</button>
          <button class="btn btn-primary pw-buy" data-act="buy">${esc(flat ? t('paywall.buy') : t('paywall.unlockChapter'))}</button>
        </div>
        ${flat ? '' : `<button class="btn btn-secondary pw-whole" data-act="buy-whole"><span>${esc(t('paywall.buyWhole'))}</span>${priceHtml(story.price)}</button>
        ${perChapter > story.price ? `<p class="pw-bundle">${esc(t('paywall.bundleCheaper'))}</p>` : ''}`}
        <p class="pw-note">${icon('info')}<span><b>${esc(t('app.testMode'))}.</b> ${esc(t('paywall.note'))}</span></p>
      </section>`;
  }
  return `<div class="leaf-inner theend">
    <span class="end-ic" aria-hidden="true">${icon('check')}</span>
    <h2>${esc(t('reader.end'))}</h2>
    <p>${esc(t('reader.endText', { title: story.title }))}</p>
    ${PREVIEW ? '' : `<a class="btn btn-primary" href="#/catalog">${esc(t('reader.more'))}</a><a class="linkbtn" href="#/r/${slugUrl(story)}/1">${esc(t('story.restart'))}</a>`}
  </div>`;
}

/* The progress track in the bottom bar: read pages filled, the paid part hatched. */
function trackHtml(story, acc, read = 0) {
  const total = Math.max(1, pageCount(story));
  const locked = pageCount(story) - freePages(story);
  const open = acc.owned ? 0 : chaptersOf(story).filter((c) => !c.free && chapterUnlocked(c, acc)).reduce((n, c) => n + c.pageCount, 0);
  const lock = acc.owned ? 0 : Math.max(0, locked - open);
  return `<div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${read}" aria-label="${esc(t('reader.pageOf', { n: read, total }))}" data-read="${read}" data-locked="${lock}">
    <span class="track-lock" style="width:${(lock / total) * 100}%"></span><span class="track-read" style="width:${(Math.min(read, total) / total) * 100}%"></span>
  </div>`;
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
      ${PREVIEW ? '<span class="navbtn" aria-hidden="true"></span>' : `<a class="navbtn" href="#/s/${slugUrl(story)}" data-back aria-label="${esc(t('reader.exit'))}">${icon('back')}</a>`}
      <p class="rtitle"><b lang="${esc(story.lang)}">${esc(story.title)}</b><span class="rsub"></span></p>
      <button class="navbtn" data-act="settings" aria-label="${esc(t('reader.settings'))}">${icon('type')}</button>
    </header>
    <main class="stage" id="stage" aria-live="polite"></main>
    <footer class="rbar rbar-bottom">
      <button class="navbtn" data-act="prev" aria-label="${esc(t('reader.prev'))}">${icon('back')}</button>
      <div class="track-wrap"><div class="track-slot"></div><span class="folio"></span></div>
      <button class="navbtn" data-act="next" aria-label="${esc(t('reader.next'))}">${icon('next')}</button>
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
      if (dir && !reduce && slot.type !== 'paywall' && !old.classList.contains('leaf-paywall')) {
        old.style.cssText = `position:absolute;left:0;right:0;top:${old.offsetTop}px`;
        old.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${-dir * 28}px)`, opacity: 0 }], { duration: 180, easing: 'ease-in' }).finished.then(() => old.remove());
        leaf.animate([{ transform: `translateX(${dir * 36}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      } else old.remove();
    }
    if (slot.type !== 'paywall') window.scrollTo(0, 0);
    const list = chs();
    const ch = list[slot.ci ?? 0];
    const pageNo = slot.type === 'page' ? slot.index + 1 : Math.min(slot.index, total);
    const named = list.length > 1 && (slot.type === 'chapter' || slot.type === 'paywall');
    const folio = slot.type === 'end'
      ? t('reader.end')
      : named
        ? t('chapter.of', { n: (slot.ci ?? 0) + 1, total: list.length })
        : t('reader.pageOf', { n: pageNo, total });
    root.querySelector('.folio').textContent = folio;
    root.querySelector('.rsub').textContent = list.length > 1 && ch && !ch.implicit
      ? `${t('chapter.n', { n: ch.number })}${ch.title.trim() ? ' · ' + ch.title.trim() : ''}`
      : folio;
    const read = Math.min(slot.index + (slot.type === 'page' ? 1 : 0), total);
    root.querySelector('.track-slot').innerHTML = trackHtml(story, have, read);
    root.querySelectorAll('[data-act=prev]').forEach((b) => { b.disabled = at === 0; });
    root.querySelector('.rbar [data-act=next]').disabled = at === slots.length - 1;
    root.dataset.slot = slot.type;
    if (slot.type === 'paywall') root.classList.remove('immersive');
    if (save && !PREVIEW) {
      if (slot.type === 'page') progress.set(story.slug, slot.index, total, { chapter: (slot.ci ?? 0) + 1, chapters: list.length });
      history.replaceState(history.state, '', `#/r/${slugUrl(story)}/${slot.index + 1}`);
    }
    leaf.querySelector('.pw-buy')?.addEventListener('click', onBuy);
    leaf.querySelector('.pw-whole')?.addEventListener('click', onBuyWhole);
    const sheet = leaf.querySelector('.pw-sheet');
    if (sheet) dragToDismiss(sheet, sheet.querySelector('.grip'), () => { sheet.style.transform = ''; go(-1); });
  }

  function go(delta) {
    const next = at + delta;
    if (next < 0 || next >= slots.length) return;
    at = next;
    paint(Math.sign(delta));
  }

  /** The one authored moment: the lock springs open, then the page turns. */
  async function openUp(page) {
    const lock = stage.querySelector('.pw-lock');
    if (lock && !prefersReducedMotion()) {
      lock.querySelector('.ic-shut')?.remove();
      lock.querySelector('.ic-open')?.setAttribute('style', 'display:block');
      lock.animate([{ transform: 'scale(0.8)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      await new Promise((res) => setTimeout(res, 560));
    }
    have = access(story.slug);
    slots = readerSlots(story, have);
    at = clampReadable(story, page, have);
    renderTabbar();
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
    const ch = chs()[slots[at].ci ?? 0];
    btn.disabled = true;
    const ok = await buyWholeStory(story);
    btn.disabled = false;
    if (!ok) return;
    await openUp(ch.first + ch.freeUntil);
  }

  // Taps: left third back, right third forward, the middle shows or hides the bars.
  stage.addEventListener('click', (e) => {
    if (e.target.closest('a, button, input, label, .pw-sheet')) return;
    if (String(getSelection?.() || '').length) return;
    const r = stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 0.3) go(-1);
    else if (x > 0.7) go(1);
    else if (root.dataset.slot !== 'paywall') root.classList.toggle('immersive');
  });

  // Swipes (touch and pen). Vertical movement scrolls the page instead.
  let sx = 0, sy = 0, tracking = false, leafEl = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.target.closest('.pw-sheet')) return;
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
      // A swipe may be followed by a click on the same spot; swallow only that one, and
      // only briefly, since a drag usually fires no click and the next tap must still work.
      const swallow = (ev) => ev.stopImmediatePropagation();
      stage.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => stage.removeEventListener('click', swallow, { capture: true }), 400);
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

/* Reading settings: the page colour and the text size. */
function openReaderSettings() {
  const theme = currentTheme();
  const size = fontSize();
  const swatch = (id) => `<label class="swatch swatch-${id}"><input type="radio" name="theme" value="${id}"${theme === id ? ' checked' : ''}><span class="swatch-face" aria-hidden="true">Аа</span><span>${esc(t('theme.' + id))}</span></label>`;
  openSheet(
    `<div class="sheet-head"><h2>${esc(t('reader.settings'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body settings">
       <fieldset class="fset"><legend class="group-h">${esc(t('theme.label'))}</legend><div class="themes">${READ_THEMES.map(swatch).join('')}</div></fieldset>
       <h3 class="group-h">${esc(t('reader.font'))}</h3>
       <div class="stepper">
         <button data-font="-1" aria-label="${esc(t('reader.smaller'))}">${icon('minus')}</button>
         <span class="stepper-sample" style="font-size:${size}px">Аа<span class="sr-only"> ${size}px</span></span>
         <button data-font="1" aria-label="${esc(t('reader.larger'))}">${icon('plus')}</button>
       </div>
     </div>`,
    {
      label: t('reader.settings'),
      onMount(d) {
        d.addEventListener('change', (e) => {
          if (e.target.name === 'theme') { prefs.set({ theme: e.target.value }); setTheme(e.target.value); }
        });
        d.addEventListener('click', (e) => {
          const b = e.target.closest('[data-font]');
          if (!b) return;
          const i = FONT_STEPS.indexOf(fontSize());
          const next = FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, i + Number(b.dataset.font)))];
          prefs.set({ font: next });
          document.documentElement.style.setProperty('--read-size', next + 'px');
          const sample = d.querySelector('.stepper-sample');
          sample.style.fontSize = next + 'px';
          sample.querySelector('.sr-only').textContent = ` ${next}px`;
        });
      },
    },
  );
}

/* ---------------- library ---------------- */

const LIB_TABS = ['reading', 'read', 'bought'];

function libRow(s, { href, meta, ic = 'clock', read = 0 }) {
  const total = Math.max(1, pageCount(s));
  return `<li style="--spot:${spot(s)}"><a class="lrow shelf-row" href="${href}">
    <span class="cv">${coverHtml(s)}</span>
    <span class="lrow-main">
      <span class="lrow-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="lrow-meta">${icon(ic, 'icon-xs')}<span>${esc(meta)}</span></span>
      ${read ? `<span class="pbar" aria-hidden="true"><span style="width:${Math.round((Math.min(read, total) / total) * 100)}%"></span></span>` : ''}
    </span>
    <span class="lrow-cta" aria-hidden="true">${icon('chevron')}</span>
  </a></li>`;
}

async function viewLibrary(query) {
  const want = query?.get('tab');
  if (want === 'wallet') { location.replace('#/wallet'); return; }
  const cat = await loadCatalog();
  const bySlug = new Map(cat.stories.map((s) => [s.slug, s]));
  const tab = LIB_TABS.includes(want) ? want : 'reading';

  const started = progress.all().filter((p) => bySlug.has(p.slug));
  const reading = started.filter((p) => !isFinished(bySlug.get(p.slug), p));
  const finished = started.filter((p) => isFinished(bySlug.get(p.slug), p));
  const bought = purchases.all().filter((p) => bySlug.has(p.slug));
  const boughtSlugs = new Set(bought.map((p) => p.slug));
  const unlockedSlugs = unlocks.slugs().filter((x) => bySlug.has(x.slug) && !boughtSlugs.has(x.slug));

  const rows = {
    reading: () => reading.map((p) => {
      const s = bySlug.get(p.slug);
      const where = p.chapter && p.chapters > 1 ? `${t('chapter.of', { n: p.chapter, total: p.chapters })} · ` : '';
      return libRow(s, { href: `#/r/${slugUrl(s)}/${p.page + 1}`, meta: where + t('library.at', { n: p.page + 1, total: pageCount(s) }), ic: 'book', read: p.page + 1 });
    }).join(''),
    read: () => finished.map((p) => {
      const s = bySlug.get(p.slug);
      return libRow(s, { href: `#/s/${slugUrl(s)}`, meta: t('library.finished'), ic: 'check', read: pageCount(s) });
    }).join(''),
    bought: () => bought.map((p) => {
      const s = bySlug.get(p.slug);
      const prog = progress.get(p.slug);
      return libRow(s, { href: `#/r/${slugUrl(s)}/${prog ? prog.page + 1 : 1}`, meta: t('library.boughtOn', { date: i18n.date(p.at) }), ic: 'check', read: prog ? prog.page + 1 : 0 });
    }).join('') + unlockedSlugs.map((x) => {
      const s = bySlug.get(x.slug);
      const prog = progress.get(x.slug);
      return libRow(s, { href: `#/r/${slugUrl(s)}/${prog ? prog.page + 1 : 1}`, meta: i18n.tp('library.chaptersOwned', x.count), ic: 'unlock', read: prog ? prog.page + 1 : 0 });
    }).join(''),
  };
  const counts = { reading: reading.length, read: finished.length, bought: bought.length + unlockedSlugs.length };
  const emptyFor = { reading: 'library.readingEmpty', read: 'library.readEmpty', bought: 'library.boughtEmpty' };
  const emptyIc = { reading: 'book', read: 'check', bought: 'gift' };
  const body = rows[tab]();
  const hasBuys = purchases.all().length || unlocks.count();

  app.innerHTML = `<div class="screen library library-screen">
    ${navBar({ title: t('nav.libraryTab') })}
    ${largeTitle(t('nav.libraryTab'))}
    <div class="lib-seg"><nav class="seg" aria-label="${esc(t('nav.libraryTab'))}">
      ${LIB_TABS.map((id) => `<a class="libtab" href="#/library?tab=${id}" aria-current="${tab === id ? 'page' : 'false'}">${esc(t('library.tab.' + id))}${counts[id] ? `<span class="seg-n">${counts[id]}</span>` : ''}</a>`).join('')}
    </nav></div>
    ${body
      ? `<ul class="group has-thumbs shelf">${body}</ul>`
      : `<div class="empty empty-page"><span class="empty-ic">${icon(emptyIc[tab])}</span><p>${esc(t(emptyFor[tab]))}</p>${cat.stories.length ? `<a class="btn btn-primary" href="#/catalog">${esc(t('library.toCatalog'))}</a>` : ''}</div>`}
    ${tab === 'bought' && hasBuys ? `<div class="foot-act"><span class="testtag">${esc(t('app.testMode'))}</span><button class="linkbtn danger" data-act="reset-buys">${esc(t('library.reset'))}</button></div>` : ''}
  </div>`;
}

/* ---------------- profile ---------------- */

function balanceHtml({ cta = true } = {}) {
  const bal = wallet.balance();
  return `<div class="balance">
    <span class="balance-cap">${esc(t('wallet.balance'))}</span>
    <span class="balance-fig"><b class="wal-num">${bal}</b>${coin('icon')}</span>
    <span class="balance-unit">${esc(i18n.tp('unit.coins', bal))}</span>
    <span class="testtag">${esc(t('app.testMode'))}</span>
    ${cta ? `<button class="btn btn-primary" data-act="topup">${icon('plus', 'icon-s')}${esc(t('wallet.topUp'))}</button>` : ''}
  </div>`;
}

async function viewProfile() {
  const bal = wallet.balance();
  const hasBuys = purchases.all().length || unlocks.count();
  const hasWallet = bal || wallet.history().length;
  const dark = currentTheme() === 'dark';
  const info = (ic, title, sub) => `<li class="cell"><span class="cell-ic is-tint">${icon(ic)}</span><span class="cell-main"><span class="cell-title">${esc(t(title))}</span><span class="cell-sub">${esc(t(sub))}</span></span></li>`;
  app.innerHTML = `<div class="screen profile profile-screen">
    ${navBar({ title: t('nav.profile') })}
    ${largeTitle(t('nav.profile'))}
    <section class="profile-card wal-card" aria-label="${esc(t('wallet.title'))}">${balanceHtml()}</section>
    <ul class="group has-icons gap-top">
      <li><a class="cell" href="#/wallet"><span class="cell-ic">${icon('wallet')}</span><span class="cell-main"><span class="cell-title">${esc(t('profile.walletRow'))}</span></span><span class="cell-val">${bal}</span>${chev()}</a></li>
      <li><a class="cell" href="#/library"><span class="cell-ic">${icon('books')}</span><span class="cell-main"><span class="cell-title">${esc(t('nav.libraryTab'))}</span></span>${chev()}</a></li>
    </ul>
    <h2 class="group-h">${esc(t('profile.settings'))}</h2>
    <ul class="group has-icons">
      <li><button class="cell" data-act="prefs" aria-haspopup="dialog"><span class="cell-ic">${icon('globe')}</span><span class="cell-main"><span class="cell-title">${esc(t('lang.label'))}</span></span><span class="cell-val" lang="${i18n.lang}">${esc(t('langname.' + i18n.lang))}</span>${chev()}</button></li>
      <li><button class="cell" data-act="prefs" aria-haspopup="dialog"><span class="cell-ic">${icon(dark ? 'moon' : 'sun')}</span><span class="cell-main"><span class="cell-title">${esc(t('theme.label'))}</span></span><span class="cell-val">${esc(t('theme.' + (dark ? 'dark' : 'light')))}</span>${chev()}</button></li>
      <li><button class="cell" data-act="reading" aria-haspopup="dialog"><span class="cell-ic">${icon('type')}</span><span class="cell-main"><span class="cell-title">${esc(t('reader.settings'))}</span></span><span class="cell-val">${fontSize()}</span>${chev()}</button></li>
    </ul>
    <h2 class="group-h">${esc(t('profile.about'))}</h2>
    <ul class="group has-icons">
      ${info('book', 'band.free', 'band.freeSub')}
      ${info('coin', 'band.test', 'band.testSub')}
      ${info('globe', 'band.langs', 'band.langsSub')}
    </ul>
    ${hasBuys || hasWallet ? `<h2 class="group-h">${esc(t('profile.test'))}</h2><ul class="group">
      ${hasBuys ? `<li><button class="cell is-danger" data-act="reset-buys"><span class="cell-main"><span class="cell-title">${esc(t('library.reset'))}</span></span></button></li>` : ''}
      ${hasWallet ? `<li><button class="cell is-danger" data-act="reset-wallet"><span class="cell-main"><span class="cell-title">${esc(t('wallet.reset'))}</span></span></button></li>` : ''}
    </ul>` : ''}
    <div class="about-foot">${icon('mark')}<p>${esc(t('home.foot'))}</p></div>
  </div>`;
}

/* Language and theme, in one sheet. */
function openPrefs() {
  const theme = currentTheme() === 'dark' ? 'dark' : 'light';
  openSheet(
    `<div class="sheet-head"><h2>${esc(t('nav.prefs'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body prefs-pop">
       <h3 class="group-h">${esc(t('lang.label'))}</h3>
       <div class="group" role="radiogroup" aria-label="${esc(t('lang.label'))}">
         ${UI_LANGS.map((l) => `<label class="cell"><input type="radio" name="lang" value="${l}"${i18n.lang === l ? ' checked' : ''}><span class="cell-main"><span class="cell-title" lang="${l}">${esc(t('langname.' + l))}</span></span>${icon('check', 'tick')}</label>`).join('')}
       </div>
       <h3 class="group-h">${esc(t('theme.label'))}</h3>
       <div class="seg" role="radiogroup" aria-label="${esc(t('theme.label'))}">
         ${APP_THEMES.map((id) => `<label><input type="radio" name="theme" value="${id}"${theme === id ? ' checked' : ''}><span>${icon(id === 'dark' ? 'moon' : 'sun', 'icon-s')}${esc(t('theme.' + id))}</span></label>`).join('')}
       </div>
       <p class="group-f">${esc(t('band.themesSub'))}</p>
     </div>`,
    {
      label: t('nav.prefs'),
      onMount(d, close) {
        d.addEventListener('change', (e) => {
          if (e.target.name === 'theme') { prefs.set({ theme: e.target.value }); setTheme(e.target.value); rerender(); }
          if (e.target.name === 'lang') { setLang(e.target.value); close(); rerender(); }
        });
      },
    },
  );
}

/* ---------------- wallet ---------------- */

async function viewWallet() {
  const log = wallet.history();
  const start = COIN_PACKS[Math.min(1, COIN_PACKS.length - 1)];
  const rowIcon = (e) => e.kind === 'topup' ? icon('plus')
    : e.kindOf === 'chapter' ? `<span class="wal-ch">${esc(String(e.chapterNumber ?? 1))}</span>`
    : icon('book');
  app.innerHTML = `<div class="screen wallet wallet-screen has-actbar">
    ${navBar({ title: t('wallet.title'), back: '#/profile' })}
    ${largeTitle(t('wallet.title'))}
    <section class="wal-card" aria-label="${esc(t('wallet.balance'))}">${balanceHtml({ cta: false })}<p class="group-f wal-note">${esc(t('wallet.note'))}</p></section>
    <h2 class="group-h">${esc(t('wallet.topUpTitle'))}</h2>
    ${packsHtml(start)}
    <p class="group-f">${esc(t('wallet.topUpBody'))}</p>
    <h2 class="group-h">${esc(t('wallet.history'))}</h2>
    ${log.length
      ? `<ul class="group has-icons wal-log">${log.map((e) => {
          const what = e.kind === 'topup' ? t('wallet.kind.topup')
            : e.kindOf === 'chapter' ? t('wallet.kind.chapter', { n: e.chapterNumber ?? 1 })
            : t('wallet.kind.story');
          const name = e.kind === 'topup' ? '' : String(e.title || e.slug || '');
          return `<li class="cell wal-row">
            <span class="cell-ic${e.delta > 0 ? ' is-tint' : ''}" aria-hidden="true">${rowIcon(e)}</span>
            <span class="cell-main"><span class="cell-title">${esc(name || what)}</span><span class="cell-sub">${esc(name ? `${what} · ${i18n.date(e.at)}` : i18n.date(e.at))}</span></span>
            <span class="cell-val wal-delta${e.delta > 0 ? ' is-plus' : ''}">${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}</span>
          </li>`;
        }).join('')}</ul>`
      : `<p class="group-f wal-empty">${esc(t('wallet.historyEmpty'))}</p>`}
    ${log.length || wallet.balance() ? `<div class="foot-act"><button class="linkbtn danger" data-act="reset-wallet">${esc(t('wallet.reset'))}</button></div>` : ''}
    <div class="pinned"><button class="btn btn-primary" data-act="wallet-go" data-pack="${start}">${topUpLabel(start)}</button></div>
  </div>`;
  const go = app.querySelector('[data-act=wallet-go]');
  app.querySelector('.packs').addEventListener('change', (e) => {
    go.dataset.pack = e.target.value;
    go.innerHTML = topUpLabel(Number(e.target.value));
  });
  go.addEventListener('click', async () => {
    go.disabled = true;
    const r = await buyCoins({ provider, wallet, coins: Number(go.dataset.pack), title: t('wallet.topUpTitle') });
    if (r.status === 'paid') toast(t('wallet.topUpDone'));
    else if (r.status === 'failed') toast(t('buy.failed'));
    renderTabbar();
    rerender();
  });
}

/* ---------------- router ---------------- */

function viewError() {
  app.innerHTML = `<div class="screen">${navBar({})}<div class="empty empty-page"><span class="empty-ic">${icon('refresh')}</span><p>${esc(t('error.load'))}</p><button class="btn btn-primary" data-act="retry">${esc(t('error.retry'))}</button></div></div>`;
  app.querySelector('[data-act=retry]').addEventListener('click', () => location.reload());
}

const DEPTH = { home: 0, catalog: 0, library: 0, profile: 0, shelf: 1, s: 1, wallet: 1, r: 2 };
const TAB_OF = { home: 'home', catalog: 'search', shelf: 'home', library: 'library', profile: 'profile', wallet: 'profile' };
const NO_TABS = new Set(['s', 'r', 'wallet']);
const GROUPED = new Set(['library', 'profile', 'wallet']);
const scrollMemory = new Map();
let navIndex = 0;
let lastView = null;
let lastKey = '';
let routeToken = 0;

function parseHash() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const view = DEPTH[parts[0]] !== undefined ? parts[0] : 'home';
  return { parts, view, query: qs !== undefined ? new URLSearchParams(qs) : null };
}

async function show(view, parts, query) {
  if (view === 's' && parts[1]) await viewStory(parts[1]);
  else if (view === 'r' && parts[1]) await viewReader(parts[1], parts[2]);
  else if (view === 'library') await viewLibrary(query);
  else if (view === 'catalog') await viewCatalog(query);
  else if (view === 'shelf' && parts[1]) await viewShelf(parts[1]);
  else if (view === 'profile') await viewProfile();
  else if (view === 'wallet') await viewWallet();
  else await viewHome();
}

/** Re-draws the current screen in place (after a language, theme or wallet change). */
async function rerender() {
  const y = window.scrollY;
  const { parts, view, query } = parseHash();
  if (view === 'r') return;
  await show(view, parts, view === 'catalog' ? null : query);
  bindNav();
  window.scrollTo(0, y);
  syncThemeColor();
}

async function route() {
  const token = ++routeToken;
  cleanupReader?.();
  drawGridFn = null;
  document.querySelectorAll('dialog.sheet').forEach((d) => { if (d.open) d.close(); });
  if (lastKey) scrollMemory.set(lastKey, window.scrollY);

  // Which way did we go? Every history entry carries its place in this visit.
  let dir = 'none';
  const st = history.state;
  if (st && typeof st.i === 'number') {
    dir = st.i < navIndex ? 'pop' : st.i > navIndex ? 'push' : 'none';
    navIndex = st.i;
  } else {
    dir = navIndex === 0 ? 'none' : 'push';
    navIndex += 1;
    history.replaceState({ i: navIndex }, '');
  }
  const key = `${navIndex}:${location.hash}`;

  const { parts, view, query } = parseHash();
  const from = lastView;
  if (dir !== 'none' && from && DEPTH[from] === 0 && DEPTH[view] === 0) dir = 'fade';
  else if (dir === 'push' && from && DEPTH[view] < DEPTH[from]) dir = 'pop';

  const paint = async () => {
    document.body.dataset.view = view;
    document.body.dataset.tabs = NO_TABS.has(view) ? 'off' : 'on';
    document.body.dataset.view = view;
    document.body.classList.toggle('is-grouped', GROUPED.has(view));
    if (TAB_OF[view]) markTab(TAB_OF[view]);
    try {
      await show(view, parts, query);
    } catch (err) {
      console.error(err);
      if (token === routeToken) viewError();
    }
    if (token !== routeToken) return;
    if (view !== 'r') window.scrollTo(0, dir === 'pop' ? scrollMemory.get(key) || 0 : 0);
    bindNav();
    syncThemeColor();
  };

  if (document.startViewTransition && dir !== 'none' && from !== null && !prefersReducedMotion()) {
    document.documentElement.dataset.nav = dir;
    const tr = document.startViewTransition(paint);
    tr.finished.finally(() => { if (token === routeToken) delete document.documentElement.dataset.nav; });
    try { await tr.updateCallbackDone; } catch { /* the paint reports its own errors */ }
  } else {
    await paint();
  }
  if (token !== routeToken) return;
  lastView = view;
  lastKey = key;
  // Move focus to the screen's heading for screen readers.
  const h = app.querySelector('h1');
  if (h && (document.activeElement === document.body || !document.activeElement)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

/* Back buttons go back in history when the screen they lead to is the one we came from. */
document.addEventListener('click', (e) => {
  const back = e.target.closest('[data-back]');
  if (back && history.state?.i > 1) {
    e.preventDefault();
    history.back();
    return;
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act || e.target.closest('dialog, .reader')) return;
  if (act === 'topup') openTopUp().then((r) => { if (r) rerender(); });
  if (act === 'prefs') openPrefs();
  if (act === 'reading') openReaderSettings();
  if (act === 'reset-buys') {
    if (!confirm(t('library.resetConfirm'))) return;
    purchases.clear();
    unlocks.clear();
    toast(t('library.resetDone'));
    rerender();
  }
  if (act === 'reset-wallet') {
    if (!confirm(t('wallet.resetConfirm'))) return;
    wallet.reset();
    toast(t('wallet.resetDone'));
    renderTabbar();
    rerender();
  }
});

/* ---------------- preview (admin) ---------------- */

function startPreview() {
  document.body.dataset.view = 'r';
  document.body.dataset.tabs = 'off';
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
  renderTabbar();
  window.addEventListener('hashchange', route);
  route();
}
