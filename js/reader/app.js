// Pagelark reader: an app shell (tab bar on phones, sidebar on desktop) around home,
// search, the story page, the paged reader with its paywall sheet, the library, the
// profile and the wallet.
// Hash routes: #/  #/catalog[?genre=&sort=&q=&focus=1]  #/shelf/<popular|collection id>
//              #/s/<slug>  #/r/<slug>/<page>  #/library[?tab=reading|read|bought]
//              #/profile  #/wallet  #/plans   (#/library?tab=wallet still leads to the wallet)
// ?preview=1 turns the page into the admin's live preview (fed by postMessage).

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { createProgressStore, createPrefs } from '../core/progress.js';
import { TestPaymentProvider, createPurchaseStore, buyCoins, buyStory, unlockChapter } from '../core/payments.js';
import { createWallet, createUnlockStore } from '../core/wallet.js';
import { PLANS, PACKS, BILLINGS, coinLadder, planById, planPrice, monthlyEquivalent, topUpBonus, createPlanStore, changeKind, chargeFor, introApplies, choosePlan, accruePlan } from '../core/plans.js';
import { filterCatalog, sortCatalog, facets, wasUpdated, similarStories, completionOf, SORTS, FREE_STEPS, TYPES, GENRES } from '../core/catalog.js';
import { freePages, isPaidStory, paidPages, pageCount, chapterCount } from '../core/paywall.js';
import { chaptersOf, chapterUnlocked, chapterOfPage } from '../core/chapters.js';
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
const plans = createPlanStore();
const i18n = createI18n(prefs.get().lang || detectLang());
const t = i18n.t;
const PREVIEW = new URLSearchParams(location.search).has('preview');
const FONT_STEPS = [16, 17, 18, 20, 22, 24];
const READ_THEMES = ['light', 'sepia', 'dark'];
const APP_THEMES = ['light', 'dark'];
const GENRE_DOTS = { romance: '#f29bb4', drama: '#8f9cff', fantasy: '#6fd0a8', mystery: '#f5a65b', other: '#c7bfb4' };

/* The provider is the only way money could ever enter: it sells coins and reading plans,
   and coins then open chapters and whole stories. The top-up sheet is its confirmation
   surface, so the test provider adds no second dialog there; a plan gets a checkout
   sheet of its own (planProvider). A real provider would open its checkout here. */
const provider = new TestPaymentProvider({ confirm: async () => true });
const planProvider = new TestPaymentProvider({ confirm: (item) => openPlanCheckout(item) });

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
/** A price in dollars, the way the interface language writes it. */
const usd = (x) => new Intl.NumberFormat(i18n.lang, { style: 'currency', currency: 'USD', minimumFractionDigits: x % 1 ? 2 : 0 }).format(x);
const planName = (id) => t('plan.' + id);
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
  return READ_THEMES.includes(th) ? th : 'light';
}

/** The browser chrome takes the colour of what is under it: the page in the reader, the ground elsewhere. */
function syncThemeColor() {
  const cs = getComputedStyle(document.documentElement);
  const v = document.body.dataset.view;
  const name = v === 'r' ? '--rd-bg' : document.body.classList.contains('is-grouped') ? '--grouped' : '--bg';
  const c = cs.getPropertyValue(name).trim() || '#fdfcfc';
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

/**
 * The shell: on a phone a floating pill of four tabs at the bottom; on a wide screen a
 * top bar with the brand, the same four links, Plans, the balance and the plan button.
 */
function renderTabbar() {
  if (!tabbar) return;
  const bal = wallet.balance();
  const plan = plans.get().plan;
  tabbar.setAttribute('aria-label', t('nav.sections'));
  tabbar.innerHTML = `<a class="side-brand" href="#/" aria-label="Pagelark, ${esc(t('nav.home'))}">${icon('mark')}<span>Pagelark</span></a>
    <div class="tabs">
      ${TABS.map(([id, href, ic, key]) => `<a class="tab" data-tab="${id}" href="${href}">${icon(ic, 'ic-off')}${icon(ic + '-fill', 'ic-on')}<span>${esc(t(key))}</span></a>`).join('')}
      <a class="nav-link" data-tab="plans" href="#/plans"><span>${esc(t('nav.plans'))}</span></a>
    </div>
    <div class="side-bal">
      <a class="balpill" href="#/wallet" aria-label="${esc(t('wallet.balance'))}: ${esc(coinsText(bal))}">${coin()}<span aria-hidden="true">${bal}</span></a>
      <a class="btn btn-primary btn-sm side-plan" href="#/plans">${esc(plan === 'free' ? t('plan.cta') : planName(plan))}</a>
    </div>`;
  markTab(currentTab);
}

function markTab(id) {
  currentTab = id;
  for (const a of tabbar?.querySelectorAll('[data-tab]') || []) {
    if (a.dataset.tab === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

/**
 * The navigation bar on a phone: a back button on pushed screens (or the brand on the
 * home screen), a small centred title that appears once the big headline has scrolled
 * under it, actions on the right. On a wide screen only the back link stays.
 */
function navBar({ title = '', back = '', right = '', over = false, brand = false } = {}) {
  const left = back
    ? `<a class="navbtn" href="${back}" data-back aria-label="${esc(t('nav.back'))}">${icon('back')}</a>`
    : brand ? `<a class="nav-brand" href="#/" aria-label="Pagelark">${icon('mark')}<span>Pagelark</span></a>` : '';
  return `<header class="nav${over ? ' nav-over' : ''}${back ? ' has-back' : ''}" data-nav>
    <div class="nav-row">
      <div class="nav-l">${left}</div>
      <p class="nav-title" aria-hidden="true">${esc(title)}</p>
      <div class="nav-r">${right}</div>
    </div>
  </header>`;
}

function largeTitle(title, { sub = '' } = {}) {
  return `<div class="lt"><h1 class="lt-h"><span>${esc(title)}</span></h1>${sub ? `<p class="lt-sub">${esc(sub)}</p>` : ''}</div>`;
}

/** The thin strip on top of the home and plans pages: payments are a test, and plans exist. */
function promoHtml() {
  return `<a class="promo" href="#/plans"><span class="promo-t"><span class="testdot" aria-hidden="true"></span>${esc(t('promo.text'))}</span><span class="promo-pill">${esc(t('promo.cta'))}</span></a>`;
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
  const resumeAt = prog ? Math.min(prog.page, Math.max(0, total - 1)) : 0;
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
      <span class="slide-stage grain" aria-hidden="true">
        <span class="orb orb-a"></span><span class="orb orb-b"></span>
        <span class="slide-art">${coverHtml(s, 'cover', i > 0)}</span>
      </span>
      <span class="slide-body">
        <span class="slide-title" lang="${esc(s.lang)}">${esc(s.title)}</span>
        <span class="slide-meta">${esc(meta.join(' · '))}</span>
        ${blurb ? `<span class="slide-desc" lang="${esc(s.lang)}">${esc(excerpt(blurb, 200))}</span>` : ''}
      </span>
    </a>
    <div class="slide-act">
      <a class="slide-go" href="#/r/${slugUrl(s)}/${canResume ? resumeAt + 1 : 1}"><span class="play-dot" aria-hidden="true">${icon('play')}</span><span>${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}</span></a>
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

/** The band near the end of the home page that points at the plans. */
function plansBand() {
  const st = plans.get();
  const pop = PLANS.find((p) => p.popular);
  if (st.plan !== 'free') return '';
  return `<section class="band-plans grain" aria-labelledby="h-plans">
    <span class="orb orb-a" aria-hidden="true"></span><span class="orb orb-b" aria-hidden="true"></span>
    <div class="bp-text">
      <h2 id="h-plans">${esc(t('band.plansTitle'))}</h2>
      <p>${esc(t('band.plansBody', { plan: planName(pop.id), n: pop.coins, price: usd(pop.month) }))}</p>
    </div>
    <a class="btn btn-light" href="#/plans">${esc(t('home.heroPlans'))}</a>
  </section>`;
}

function welcomeHtml() {
  return `<section class="welcome shelf-empty" aria-labelledby="empty-title">
    <div class="welcome-art grain" aria-hidden="true"><span class="orb orb-a"></span><span class="orb orb-b"></span><span class="welcome-mark">${icon('mark')}</span></div>
    <h2 id="empty-title">${esc(t('home.emptyTitle'))}</h2>
    <p>${esc(t('home.emptyBody'))}</p>
  </section>`;
}

async function viewHome() {
  const cat = await loadCatalog();
  const entries = cat.stories;
  const bySlug = new Map(entries.map((s) => [s.slug, s]));
  const reading = progress.all().filter((p) => bySlug.has(p.slug) && (p.page > 0 || owned(p.slug)) && !isFinished(bySlug.get(p.slug), p));
  const first = reading[0] ? `#/r/${encodeURIComponent(reading[0].slug)}/${reading[0].page + 1}` : entries.length ? `#/s/${slugUrl(featuredOf(entries)[0])}` : '#/catalog';
  const head = `${promoHtml()}${navBar({ title: 'Pagelark', right: coinPill(), brand: true })}
    <section class="hero-home">
      <h1 class="hh-title">${esc(t('home.heroTitle'))}</h1>
      <div class="hh-side">
        <p>${esc(t('home.heroBody'))}</p>
        <div class="hh-acts">
          ${entries.length ? `<a class="btn btn-primary" href="${first}">${esc(t(reading[0] ? 'home.heroContinue' : 'home.heroRead'))}</a>` : ''}
          <a class="btn btn-secondary" href="#/plans">${esc(t('home.heroPlans'))}</a>
        </div>
      </div>
    </section>`;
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
          <ul class="gchips">${genres.map((x) => `<li><a class="gchip" href="#/catalog?genre=${x.g}"><span class="gdot" style="--g:${GENRE_DOTS[x.g] || GENRE_DOTS.other}" aria-hidden="true"></span>${esc(t('genre.' + x.g))}<i>${x.n}</i></a></li>`).join('')}</ul>
        </section>`
      : '';
    body = `${chips}${rows.join('')}`;
  }
  app.innerHTML = `<div class="screen home">${head}${carouselHtml(slides)}${cont}${body}${plansBand()}</div>`;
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
function chapterList(s, { desc = false } = {}) {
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
  // Newest first turns the list over, and the paid part keeps its header on top of it.
  const order = desc ? groups.map((g) => ({ ...g, rows: [...g.rows].reverse() })).reverse() : groups;
  return order.map((g) => `${g.gate ? gateHtml(s, { chapters: true }) : ''}${g.rows.length ? `<ol class="group has-icons chlist">${g.rows.join('')}</ol>` : ''}`).join('');
}

/** The bar over the chapter list: how many, and the order (first chapter first, or newest first). */
function chapterTools(n, desc) {
  return `<div class="chtools">
    <span class="chtools-n">${esc(i18n.tp('card.chapters', n))}</span>
    <button class="chsort" data-act="sort" aria-pressed="${desc}">${icon('sort', 'icon-s')}<span>${esc(t(desc ? 'story.sortNew' : 'story.sortOld'))}</span></button>
  </div>`;
}

/** The chapter order the reader last chose; it holds while they browse. */
let chapterDesc = false;

async function viewStory(slug) {
  const cat = await loadCatalog();
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const acc = access(slug);
  const own = acc.owned;
  const prog = progress.get(slug);
  const paid = isPaidStory(s);
  const total = pageCount(s);
  const resumeAt = prog ? Math.min(prog.page, Math.max(0, total - 1)) : 0;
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
      <div class="hero-side">
        <span class="cv hero-cover">${coverHtml(s, 'cover', false)}${own ? `<span class="badge badge-own">${icon('check', 'icon-xs')}${esc(t('catalog.owned'))}</span>` : ''}</span>
        ${actions}
      </div>
      <p class="tp-eyebrow"><a href="#/catalog?type=${esc(storyType(s))}">${esc(t('type.' + storyType(s)))}</a><span aria-hidden="true">·</span><a href="#/catalog?genre=${esc(s.genre)}">${esc(t('genre.' + s.genre))}</a>${s.createdAt ? `<span aria-hidden="true">·</span><span>${new Date(s.createdAt).getFullYear()}</span>` : ''}</p>
      <h1 class="tp-title" lang="${esc(s.lang)}">${esc(s.title)}</h1>
      ${s.author ? `<p class="hero-author">${esc(s.author)}</p>` : ''}
      <p class="tags tp-badges">
        <span class="tag${done ? ' is-done' : ''}">${icon(done ? 'check' : 'clock', 'icon-xs')}${esc(t('status.' + completionOf(s)))}</span>
        <span class="tag">${esc(t('langshort.' + s.lang))}</span>
        ${wasUpdated(s) ? `<span class="tag">${esc(t('card.updatedShort', { date: i18n.date(s.updatedAt) }))}</span>` : ''}
      </p>
      <dl class="stats" style="grid-template-columns:repeat(${Math.min(3, stats.length)},minmax(0,1fr))">${stats.slice(0, 3).map(([v, l]) => `<div><dt>${esc(l)}</dt><dd>${v}</dd></div>`).join('')}</dl>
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
        ${chapters && chs.length > 2 ? chapterTools(chs.length, chapterDesc) : ''}
        <div class="chwrap">${chapterList(s, { desc: chapterDesc })}</div>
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
  app.querySelector('[data-act=sort]')?.addEventListener('click', (e) => {
    chapterDesc = !chapterDesc;
    const b = e.currentTarget;
    b.setAttribute('aria-pressed', String(chapterDesc));
    b.querySelector('span').textContent = t(chapterDesc ? 'story.sortNew' : 'story.sortOld');
    app.querySelector('.chwrap').innerHTML = chapterList(s, { desc: chapterDesc });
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
    const top = await openTopUp({ need: r.need });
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

/** The packs as a radio group: coins, the plan's bonus on top, what it would cost. */
function packsHtml(start) {
  const balance = wallet.balance();
  const plan = plans.get().plan;
  return `<div class="packs" role="radiogroup" aria-label="${esc(t('wallet.topUpTitle'))}">
    ${PACKS.map(({ coins: n, price }) => {
      const b = topUpBonus(plan, n);
      return `<label class="pack">
        <input type="radio" name="pack" value="${n}"${n === start ? ' checked' : ''}>
        <span class="pack-fig"><b>${n}</b>${coin()}${b ? `<span class="pack-bonus">+${b}</span>` : ''}</span>
        <span class="pack-sub">${esc(t('wallet.after', { n: balance + n + b }))}</span>
        <span class="pack-price">${esc(usd(price))}</span>
      </label>`;
    }).join('')}
  </div>`;
}

const topUpLabel = (n) => `${esc(t('wallet.topUpBy'))} ${priceHtml(n)}`;
const packFor = (need = 0) => (PACKS.find((p) => p.coins >= need) || PACKS[PACKS.length - 1]).coins;

/** Buys a pack through the provider, with the plan's bonus, and says how it went. */
async function topUp(n) {
  const pack = PACKS.find((p) => p.coins === n) || { coins: n, price: 0 };
  const bonus = topUpBonus(plans.get().plan, n);
  const r = await buyCoins({ provider, wallet, coins: n, price: pack.price, bonus, title: t('wallet.topUpTitle') });
  if (r.status === 'paid') toast(bonus ? t('wallet.topUpBonusDone', { n: bonus }) : t('wallet.topUpDone'));
  else if (r.status === 'failed') toast(t('buy.failed'));
  renderTabbar();
  return r;
}

/** The one sheet money enters through: a pack of test coins, chosen like on a payment screen. */
async function openTopUp({ need = 0 } = {}) {
  const start = need ? packFor(need) : PACKS[Math.min(1, PACKS.length - 1)].coins;
  const plan = plans.get().plan;
  const amount = (n) => `<span class="balance-fig"><b>+${n + topUpBonus(plan, n)}</b>${coin('icon')}</span>`;
  const picked = await openSheet(
    `<div class="sheet-head"><h2>${esc(t('wallet.topUpTitle'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body">
       <div class="topup-amount">
         <p class="topup-figure" aria-live="polite">${amount(start)}</p>
         <span class="balance-unit">${esc(t('wallet.balance'))}: ${esc(coinsText(wallet.balance()))}</span>
       </div>
       <p class="topup-text">${esc(t('wallet.topUpBody'))}</p>
       ${packsHtml(start)}
       ${plan === 'free' ? `<a class="topup-plan" href="#/plans" data-close>${icon('sparkle', 'icon-s')}<span>${esc(t('wallet.planNudge', { n: Math.max(...PLANS.map((p) => p.bonus)) }))}</span>${icon('chevron', 'icon-s')}</a>` : ''}
     </div>
     <div class="sheet-foot"><button class="btn btn-primary" data-act="topup-go" data-close="${start}">${topUpLabel(start)}</button><span class="testtag">${esc(t('app.testMode'))}</span></div>`,
    {
      label: t('wallet.topUpTitle'),
      cls: 'topup-sheet',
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
  return topUp(n);
}

/* ---------------- money: reading plans ---------------- */

/** The checkout sheet a plan purchase confirms in (the test provider's confirm step). */
function openPlanCheckout(item) {
  const plan = planById(item.plan);
  const st = plans.get();
  const kind = changeKind(st, plan.id, item.billing);
  const renew = new Date();
  renew.setMonth(renew.getMonth() + (item.billing === 'year' ? 12 : 1));
  const intro = introApplies(st, plan, item.billing);
  const row = (k, v) => `<div class="co-row"><dt>${esc(k)}</dt><dd>${v}</dd></div>`;
  return openSheet(
    `<div class="sheet-head"><h2>${esc(t(kind === 'upgrade' ? 'checkout.upgradeTitle' : 'checkout.title', { plan: planName(plan.id) }))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body">
       <div class="co-card grain plan-${plan.id}"><span class="orb orb-a" aria-hidden="true"></span><span class="orb orb-b" aria-hidden="true"></span>
         <p class="co-name">${esc(planName(plan.id))}</p>
         <p class="co-amt">${esc(usd(item.price))}<span>${esc(t(intro ? 'checkout.firstMonth' : item.billing === 'year' ? 'plans.perYear' : 'plans.perMonth'))}</span></p>
       </div>
       <dl class="co-list">
         ${row(t('checkout.today'), esc(usd(item.price)))}
         ${row(t('checkout.coinsNow'), `+${priceHtml(plan.coins)}`)}
         ${row(t('checkout.monthly'), esc(t('checkout.monthlyValue', { n: plan.coins })))}
         ${row(t('checkout.renews'), esc(t('checkout.renewsValue', { date: i18n.date(renew.getTime()), price: usd(planPrice(plan, item.billing)) })))}
       </dl>
       <p class="pw-note">${icon('info', 'icon-s')}<span><b>${esc(t('app.testMode'))}.</b> ${esc(t('checkout.note'))}</span></p>
     </div>
     <div class="sheet-foot"><button class="btn btn-primary" data-act="plan-go" data-close="true">${esc(t('checkout.pay', { price: usd(item.price) }))}</button></div>`,
    { label: t('checkout.title', { plan: planName(plan.id) }), cls: 'checkout-sheet' },
  ).then((v) => v === true);
}

/** A change that waits for the end of the period (a smaller plan, or a cancel) is confirmed here. */
function openPlanLater(kind, plan, billing) {
  const st = plans.get();
  const date = i18n.date(st.renewsAt);
  const body = kind === 'cancel'
    ? t('plans.cancelBody', { plan: planName(st.plan), date })
    : t('plans.laterBody', { plan: planName(plan.id), date, billing: t(billing === 'year' ? 'plans.yearly' : 'plans.monthly') });
  return openSheet(
    `<div class="sheet-head"><h2>${esc(t(kind === 'cancel' ? 'plans.cancelTitle' : 'plans.laterTitle'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body"><p class="topup-text">${esc(body)}</p></div>
     <div class="sheet-foot"><button class="btn btn-primary" data-act="plan-later" data-close="true">${esc(t(kind === 'cancel' ? 'plans.cancelGo' : 'plans.laterGo'))}</button><button class="btn btn-secondary" data-close="false">${esc(t('plans.keep'))}</button></div>`,
    { label: t(kind === 'cancel' ? 'plans.cancelTitle' : 'plans.laterTitle') },
  ).then((v) => v === true);
}

async function pickPlan(planId, billing) {
  const kind = changeKind(plans.get(), planId, billing);
  if (kind === 'current') return;
  if ((kind === 'later' || kind === 'cancel') && !(await openPlanLater(kind, planById(planId), billing))) return;
  const r = await choosePlan({ provider: planProvider, store: plans, wallet, planId, billing, now: Date.now(), title: planName(planId) });
  if (r.status === 'paid') toast(t('plans.done', { plan: planName(planId), n: r.coins }));
  else if (r.status === 'done') toast(t(r.kind === 'cancel' ? 'plans.cancelDone' : r.kind === 'resume' ? 'plans.resumeDone' : 'plans.laterDone', { plan: planName(planId), date: i18n.date(r.at || plans.get().renewsAt) }));
  else if (r.status === 'failed') toast(t('buy.failed'));
  renderTabbar();
  rerender();
}

/** What each plan gives, as a short list under its card. */
function planFeatures(p) {
  if (p.id === 'free') return [t('plans.f.free1'), t('plans.f.free2'), t('plans.f.free3'), t('plans.f.free4')];
  const out = [t('plans.f.coins', { n: p.coins }), t('plans.f.bonus', { n: p.bonus }), t('plans.f.rollover')];
  if (p.intro) out.push(t('plans.f.intro', { price: usd(p.intro) }));
  if (p.popular) out.push(t('plans.f.year'));
  if (p.id === 'collector') out.push(t('plans.f.best'));
  out.push(t('plans.f.cancel'));
  return out;
}

let billingChoice = 'month';

/** A coin's price in cents, the way the interface language writes numbers. */
const cents = (x) => `${new Intl.NumberFormat(i18n.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x)}\u00a0¢`;

/**
 * The coin economy, stated plainly: what one coin costs at each step of the ladder
 * (packs, then plans; every step is cheaper, tests/plans.test.mjs holds that), and
 * the four rules a reader needs. Bar length is the price of a coin, so the ladder
 * reads as steps going down.
 */
function ecoHtml() {
  const ladder = coinLadder();
  const max = Math.max(...ladder.map((x) => x.cents));
  const top = ladder[ladder.length - 1];
  const rows = ladder.map((x) => {
    const label = x.kind === 'pack' ? t('eco.packRow', { n: x.coins, price: usd(x.price) }) : t('eco.planRow', { plan: planName(x.id), price: usd(x.price) });
    return `<li class="eco-row is-${x.kind}">
      <span class="eco-l">${esc(label)}</span>
      <span class="eco-bar" style="--w:${((x.cents / max) * 100).toFixed(1)}%"><i></i></span>
      <span class="eco-v">${esc(cents(x.cents))}</span>
      <span class="eco-s${x.saving ? '' : ' is-base'}">${esc(x.saving ? t('eco.save', { n: x.saving }) : t('eco.base'))}</span>
    </li>`;
  }).join('');
  const rules = ['spend', 'earn', 'keep', 'test'];
  return `<section class="eco" aria-labelledby="h-eco">
    <div class="eco-head">
      <span class="eco-coin" aria-hidden="true">${icon('coin', 'coin')}</span>
      <div><h2 id="h-eco">${esc(t('eco.title'))}</h2>
      <p>${esc(t('eco.body', { from: cents(ladder[0].cents), to: cents(top.cents), plan: planName(top.id) }))}</p></div>
    </div>
    <figure class="eco-fig">
      <figcaption><span>${esc(t('eco.chart'))}</span><span class="eco-key"><i class="k-pack"></i>${esc(t('eco.pack'))}<i class="k-plan"></i>${esc(t('eco.plan'))}</span></figcaption>
      <ol class="eco-ladder">${rows}</ol>
    </figure>
    <dl class="eco-rules">${rules.map((k) => `<div><dt>${esc(t('eco.' + k + 'T'))}</dt><dd>${esc(t('eco.' + k))}</dd></div>`).join('')}</dl>
  </section>`;
}

async function viewPlans(query) {
  const st = plans.get();
  if (query?.get('billing') && BILLINGS.includes(query.get('billing'))) billingChoice = query.get('billing');
  else if (st.plan !== 'free') billingChoice = st.billing;
  const billing = billingChoice;
  const cta = (p) => {
    const kind = changeKind(st, p.id, billing);
    if (kind === 'current') return t(p.id === 'free' ? 'plans.ctaCurrentFree' : 'plans.ctaCurrent');
    if (kind === 'resume') return t('plans.ctaResume', { plan: planName(p.id) });
    if (kind === 'cancel') return t('plans.ctaFree');
    if (kind === 'later') return t('plans.ctaLater', { date: i18n.date(st.renewsAt) });
    if (kind === 'upgrade') return t('plans.ctaUpgrade', { plan: planName(p.id) });
    return t('plans.ctaStart', { plan: planName(p.id) });
  };
  const priceBlock = (p) => {
    if (!p.month) return `<p class="plan-price"><span class="plan-amt">${esc(usd(0))}</span><span class="plan-per">${esc(t('plans.perMonth'))}</span></p><p class="plan-note">${esc(t('plans.freeNote'))}</p>`;
    const intro = introApplies(st, p, billing);
    const amt = intro ? p.intro : monthlyEquivalent(p, billing);
    const note = intro ? t('plans.introNote', { price: usd(p.month) })
      : billing === 'year' ? t('plans.yearNote', { price: usd(planPrice(p, 'year')) })
      : t('plans.monthNote');
    return `<p class="plan-price"><span class="plan-amt">${esc(usd(amt))}</span><span class="plan-per">${esc(t(intro ? 'plans.firstMonth' : 'plans.perMonth'))}</span>${billing === 'year' ? `<s class="plan-was">${esc(usd(p.month))}</s>` : ''}</p><p class="plan-note">${esc(note)}</p>`;
  };
  const status = st.plan === 'free' ? '' : `<section class="plan-status" aria-label="${esc(t('plans.yours'))}">
      <p><b>${esc(t('plans.yoursIs', { plan: planName(st.plan) }))}</b> · ${esc(t(st.billing === 'year' ? 'plans.yearly' : 'plans.monthly'))}</p>
      <p class="ps-sub">${esc(st.cancelAt ? t('plans.endsOn', { date: i18n.date(st.renewsAt) })
        : st.next ? t('plans.switchesOn', { date: i18n.date(st.renewsAt), plan: planName(st.next.split(':')[0]) })
        : t('plans.nextCoins', { n: planById(st.plan).coins, date: i18n.date(st.nextCoinsAt) }))}</p>
      ${st.cancelAt || st.next ? `<button class="btn btn-secondary btn-sm" data-plan="${st.plan}" data-billing="${st.billing}">${esc(t('plans.ctaResume', { plan: planName(st.plan) }))}</button>`
        : `<button class="btn btn-secondary btn-sm" data-plan="free" data-billing="month">${esc(t('plans.cancel'))}</button>`}
    </section>`;
  const faq = ['test', 'when', 'keep', 'change', 'bonus'];
  app.innerHTML = `<div class="screen plans-screen">
    ${promoHtml()}
    ${navBar({ title: t('nav.plans'), right: coinPill(), brand: true })}
    <header class="plans-head">
      <h1 class="ph-title">${esc(t('plans.title'))}</h1>
      <div class="ph-side">
        <p>${esc(t('plans.sub'))}</p>
        <div class="billing" role="radiogroup" aria-label="${esc(t('plans.billing'))}">
          ${BILLINGS.map((b) => `<label><input type="radio" name="billing" value="${b}"${b === billing ? ' checked' : ''}><span>${esc(t(b === 'year' ? 'plans.yearly' : 'plans.monthly'))}${b === 'year' ? `<i class="save">${esc(t('plans.save'))}</i>` : ''}</span></label>`).join('')}
        </div>
      </div>
    </header>
    ${status}
    <ul class="plan-grid">
      ${PLANS.map((p, i) => `<li class="plan plan-${p.id}${p.popular ? ' is-popular' : ''}${st.plan === p.id ? ' is-current' : ''}">
        <div class="plan-card${p.popular ? ' grain' : ''}">
          ${p.popular ? '<span class="orb orb-a" aria-hidden="true"></span><span class="orb orb-b" aria-hidden="true"></span>' : ''}
          <div class="plan-top">
            <h2>${esc(planName(p.id))}</h2>
            ${st.plan === p.id ? `<span class="plan-badge">${esc(t('plans.yours'))}</span>` : p.popular ? `<span class="plan-badge">${esc(t('plans.popular'))}</span>` : ''}
          </div>
          <p class="plan-coins">${p.coins ? `<b>${p.coins}</b>${coin()}<span>${esc(t('plans.coinsMonth'))}</span>` : `<span>${esc(t('plans.freeCoins'))}</span>`}</p>
          <div class="plan-bottom">${priceBlock(p)}</div>
        </div>
        <button class="btn btn-primary plan-cta" data-plan="${p.id}" data-billing="${billing}"${changeKind(st, p.id, billing) === 'current' ? ' disabled' : ''}>${esc(cta(p))}</button>
        <p class="plan-plus">${esc(i === 0 ? t('plans.includes') : t('plans.everythingIn', { plan: planName(PLANS[i - 1].id) }))}</p>
        <ul class="plan-feats">${planFeatures(p).map((f) => `<li>${icon('check', 'icon-s')}<span>${esc(f)}</span></li>`).join('')}</ul>
      </li>`).join('')}
    </ul>
    <section class="plans-more">
      <div class="pm-text"><h2>${esc(t('plans.packsTitle'))}</h2><p>${esc(t('plans.packsBody'))}</p></div>
      <ul class="pm-packs">${PACKS.map((x) => `<li><b>${x.coins}</b>${coin()}<span>${esc(usd(x.price))}</span></li>`).join('')}</ul>
      <a class="btn btn-secondary" href="#/wallet">${esc(t('wallet.topUp'))}</a>
    </section>
    ${ecoHtml()}
    <section class="faq" aria-labelledby="h-faq">
      <h2 id="h-faq">${esc(t('plans.faq'))}</h2>
      ${faq.map((k) => `<details class="faq-item"><summary>${esc(t('plans.q.' + k))}${icon('plus', 'icon-s')}</summary><p>${esc(t('plans.a.' + k))}</p></details>`).join('')}
    </section>
    <div class="foot-act"><span class="testtag">${esc(t('app.testMode'))}</span></div>
  </div>`;
  app.querySelector('.billing').addEventListener('change', (e) => {
    billingChoice = e.target.value;
    rerender();
  });
  app.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => pickPlan(b.dataset.plan, b.dataset.billing)));
}

/* ---------------- reader ----------------
   Chapter by chapter, the way serial readers work: one chapter is one long column that
   scrolls. The top bar holds ‹ Глава N › — the arrows go to the neighbouring chapters,
   the middle opens the chapter list. The chapter ends on a card for the next one, or
   on the paywall where access ends; the story ends on its last page. A tap in the
   middle of the text hides the bars, scrolling down hides them too and scrolling up
   brings them back. A story without chapters is one column with the paywall where its
   free pages end. */

let cleanupReader = null;

/** The plan line under a paywall: the smallest plan whose monthly coins cover this price. */
function planHint(price) {
  const st = plans.get();
  if (st.plan !== 'free') return '';
  const p = PLANS.find((x) => x.coins >= price && x.id !== 'free') || PLANS[PLANS.length - 1];
  return `<a class="pw-plan" href="#/plans">${icon('sparkle', 'icon-s')}<span>${esc(t('paywall.planHint', { plan: t('plan.' + p.id), n: p.coins }))}</span>${icon('chevron', 'icon-s')}</a>`;
}

const chapterName = (ch) => `${t('chapter.n', { n: ch.number })}${ch.title.trim() ? ' · ' + ch.title.trim() : ''}`;

/** How many pages of a chapter this reader may open. */
function readableIn(ch, acc) {
  return chapterUnlocked(ch, acc) ? ch.pageCount : Math.min(ch.freeUntil, ch.pageCount);
}

/** The top of the column: the chapter's number, title and length (the story's for a story without chapters). */
function chapterHeadHtml(story, ch, chs) {
  if (ch.implicit) {
    return `<header class="rv-head">
      <h1 class="rv-title" lang="${esc(story.lang)}">${esc(story.title)}</h1>
      ${story.author ? `<p class="rv-meta">${esc(story.author)}</p>` : ''}
    </header>`;
  }
  return `<header class="rv-head">
    <p class="rv-story" lang="${esc(story.lang)}">${esc(story.title)}</p>
    <p class="rv-kicker">${esc(t('chapter.of', { n: ch.number, total: chs.length }))}</p>
    <h1 class="rv-title" lang="${esc(story.lang)}">${esc(ch.title.trim() || t('chapter.n', { n: ch.number }))}</h1>
    <p class="rv-meta">${esc(t('pages', { n: ch.pageCount }))}${ch.free ? '' : ` · ${esc(t('chapter.paid'))}`}</p>
  </header>`;
}

function pageHtml(story, ch, pi) {
  const p = ch.pages[pi] || { text: '', image: '' };
  const idx = ch.first + pi;
  return `<section class="rpage" id="pg-${idx + 1}" data-page="${idx}" aria-label="${esc(t('reader.pageOf', { n: pi + 1, total: ch.pageCount }))}">
    ${p.image ? `<figure class="plate"><img src="${esc(media(p.image))}" alt="${esc(p.alt || '')}" width="1200" height="800" loading="lazy" decoding="async"></figure>` : ''}
    <div class="prose${pi === 0 ? ' prose-first' : ''}" lang="${esc(story.lang)}">${renderPageText(p.text)}</div>
    ${pi < ch.pageCount - 1 ? `<p class="rpage-no" aria-hidden="true"><span>${pi + 1}</span></p>` : ''}
  </section>`;
}

/** The paywall where this chapter's open pages end: price, balance, the buttons, the plan line. */
function paywallHtml(story, ch, chs) {
  const perChapter = chs.filter((c) => !c.free).reduce((n, c) => n + c.price, 0);
  const balance = wallet.balance();
  const flat = ch.implicit;
  const price = flat ? story.price : ch.price;
  const short = Math.max(0, price - balance);
  const rest = flat ? paidPages(story) : ch.pageCount - ch.freeUntil;
  return `<section class="rv-pw pw-sheet grain" id="paywall" aria-labelledby="pw-title" style="--spot:${spot(story)}">
    <div class="pw-top">
      <span class="cv pw-thumb">${coverHtml(story, 'cover', true)}<span class="pw-lock">${icon('lock', 'ic-shut')}${icon('unlock', 'ic-open')}</span></span>
      <div class="pw-head">
        <h2 class="pw-title" id="pw-title">${esc(flat ? t('paywall.title') : t('paywall.chapterTitle'))}</h2>
        ${flat ? '' : `<p class="pw-ch" lang="${esc(story.lang)}">${esc(chapterName(ch))}</p>`}
      </div>
    </div>
    <p class="pw-body">${esc(flat ? t('paywall.body', { rest: t('pages', { n: rest }) }) : t('paywall.chapterBody', { n: ch.number }))}</p>
    <p class="pw-price"><b aria-hidden="true">${price}</b>${coin('icon')}<span class="pw-unit" aria-hidden="true">${esc(i18n.tp('unit.coins', price))}</span><span class="sr-only">${esc(t('story.price'))}: ${esc(t('coins', { n: price }))}</span></p>
    <p class="pw-balance"><span>${esc(t('wallet.balance'))}: <b>${esc(coinsText(balance))}</b></span>${short ? `<span class="pw-short">${esc(i18n.tp('paywall.short', short))}</span>` : ''}</p>
    <div class="pw-go">
      <button class="btn btn-primary pw-buy" data-act="buy">${esc(flat ? t('paywall.buy') : t('paywall.unlockChapter'))}</button>
      ${flat ? '' : `<button class="btn btn-secondary pw-whole" data-act="buy-whole"><span>${esc(t('paywall.buyWhole'))}</span>${priceHtml(story.price)}</button>`}
    </div>
    ${!flat && perChapter > story.price ? `<p class="pw-bundle">${esc(t('paywall.bundleCheaper'))}</p>` : ''}
    ${PREVIEW ? '' : planHint(price)}
    <p class="pw-note">${icon('info', 'icon-s')}<span><b>${esc(t('app.testMode'))}.</b> ${esc(t('paywall.note'))}</span></p>
  </section>`;
}

/** Under the chapter: the card for the next one, or the end of the story. */
function chapterEndHtml(story, ch, chs, acc, { done }) {
  const next = ch.implicit ? null : chs[ch.number];
  if (next) {
    const open = chapterUnlocked(next, acc);
    const meta = `${t('pages', { n: next.pageCount })}${open ? (next.free ? '' : ' · ' + t('chapter.open')) : ''}`;
    return `<section class="rv-end" aria-label="${esc(t('reader.nextChapter'))}">
      ${done ? `<p class="rv-done">${icon('check-circle', 'icon-s')}<span>${esc(t('reader.chapterDone', { n: ch.number }))}</span></p>` : ''}
      <a class="rv-next" href="#/r/${slugUrl(story)}/${next.first + 1}" data-act="next-chapter">
        <span class="rv-next-k">${esc(t('reader.nextChapter'))}</span>
        <span class="rv-next-t" lang="${esc(story.lang)}">${esc(chapterName(next))}</span>
        <span class="rv-next-m">${esc(meta)}${open ? '' : `<span class="rv-next-price">${icon('lock', 'icon-xs')}${priceHtml(next.price)}</span>`}</span>
        <span class="rv-next-go" aria-hidden="true">${icon('next')}</span>
      </a>
      ${PREVIEW ? '' : `<a class="linkbtn rv-all" href="#/s/${slugUrl(story)}">${esc(t('reader.allChapters'))}</a>`}
    </section>`;
  }
  if (!done) return '';
  const finished = completionOf(story) === 'complete';
  return `<section class="rv-end theend">
    <span class="end-orb grain" aria-hidden="true" style="--spot:${spot(story)}">${icon(finished ? 'check' : 'clock')}</span>
    <h2>${esc(t(finished ? 'reader.end' : 'reader.ongoing'))}</h2>
    <p>${esc(finished ? t('reader.endText', { title: story.title }) : t('reader.ongoingText'))}</p>
    ${PREVIEW ? '' : `<div class="end-acts"><a class="btn btn-primary" href="#/catalog">${esc(t('reader.more'))}</a><a class="btn btn-secondary" href="#/r/${slugUrl(story)}/1">${esc(t('story.restart'))}</a></div>`}
  </section>`;
}

/** The chapter list, as a sheet: number, title, length, and read / here / open / locked with its price. */
function openChapterList(story, current) {
  const acc = access(story.slug);
  const chs = chaptersOf(story);
  const prog = progress.get(story.slug);
  const readUpTo = prog ? prog.page : -1;
  const rows = chs.map((ch) => {
    const open = chapterUnlocked(ch, acc);
    const last = ch.first + ch.pageCount - 1;
    const read = ch.pageCount > 0 && readUpTo >= last;
    const here = ch.id === current.id;
    const end = here ? `<span class="chend is-here">${esc(t('chapter.here'))}</span>`
      : !open ? `<span class="chend">${icon('lock', 'lockic')}${priceHtml(ch.price)}</span>`
      : read ? `<span class="chend">${icon('check', 'tickic', t('chapter.read'))}</span>`
      : `<span class="chend is-free">${esc(t(ch.free ? 'chapter.free' : 'chapter.open'))}</span>`;
    return `<li class="chrow${open ? '' : ' is-locked'}${here ? ' is-here' : ''}">
      <a class="cell" href="#/r/${slugUrl(story)}/${ch.first + 1}"${here ? ' aria-current="page"' : ''}>
        <span class="chnum">${ch.number}</span>
        <span class="cell-main"><span class="cell-title" lang="${esc(story.lang)}">${esc(ch.title.trim() || t('chapter.untitled'))}</span><span class="cell-sub">${esc(t('pages', { n: ch.pageCount }))}</span></span>
        ${end}
      </a>
    </li>`;
  }).join('');
  openSheet(
    `<div class="sheet-head"><h2>${esc(t('reader.chapters'))}</h2><button class="navbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
     <div class="sheet-body"><ol class="group has-icons chlist rv-list">${rows}</ol></div>`,
    {
      label: t('reader.chapters'),
      onMount(d) {
        d.querySelector('.is-here')?.scrollIntoView({ block: 'center' });
        d.addEventListener('click', (e) => { if (e.target.closest('a[href]')) d.close(); });
      },
    },
  );
}

/**
 * Draws the chapter that holds `pageIndex` (0-based over the whole story) and scrolls
 * to that page, or to the paywall when the page is not open to this reader.
 */
function renderReader(story, pageIndex, { acc = access(story.slug), save = true, to = '' } = {}) {
  cleanupReader?.();
  const chs = chaptersOf(story);
  const total = pageCount(story);
  const want = Math.max(0, Math.min(Math.floor(Number(pageIndex) || 0), Math.max(0, total - 1)));
  const { chapter: ch } = chapterOfPage(story, want);
  const many = chs.length > 1 && !ch.implicit;
  const prev = many ? chs[ch.number - 2] : null;
  const next = many ? chs[ch.number] : null;
  let have = acc;
  const href = (c) => `#/r/${slugUrl(story)}/${c.first + 1}`;

  app.innerHTML = `<div class="reader rv${many ? ' has-chnav' : ''}" style="--spot:${spot(story)}">
    <div class="rprog" aria-hidden="true"><i></i></div>
    <header class="rbar rbar-top">
      ${PREVIEW ? '<span class="navbtn" aria-hidden="true"></span>' : `<a class="navbtn" href="#/s/${slugUrl(story)}" data-back aria-label="${esc(t('reader.exit'))}">${icon('back')}</a>`}
      <p class="rtitle"><b lang="${esc(story.lang)}">${esc(story.title)}</b><span class="rsub">${esc(many ? chapterName(ch) : story.author || '')}</span></p>
      ${many ? `<nav class="chnav" aria-label="${esc(t('reader.chapters'))}">
        ${prev ? `<a class="chnav-b" href="${href(prev)}" data-act="prev-chapter" aria-label="${esc(t('reader.prevChapter'))}">${icon('back', 'icon-s')}</a>` : `<span class="chnav-b is-off" aria-hidden="true">${icon('back', 'icon-s')}</span>`}
        <button class="chnav-cur" data-act="chapters" aria-haspopup="dialog">${esc(t('chapter.n', { n: ch.number }))}<span class="chnav-of">/${chs.length}</span></button>
        ${next ? `<a class="chnav-b" href="${href(next)}" data-act="next-chapter" aria-label="${esc(t('reader.nextChapter'))}">${icon('next', 'icon-s')}</a>` : `<span class="chnav-b is-off" aria-hidden="true">${icon('next', 'icon-s')}</span>`}
      </nav>` : ''}
      <button class="navbtn" data-act="settings" aria-label="${esc(t('reader.settings'))}">${icon('type')}</button>
    </header>
    <main class="rv-col" id="stage"></main>
    <nav class="rdock" aria-label="${esc(t('reader.book'))}">
      ${many ? `<button class="rdock-b" data-act="chapters" aria-label="${esc(t('reader.chapters'))}">${icon('list', 'icon-s')}<span>${chs.length}</span></button>` : ''}
      <span class="rdock-page folio" aria-live="polite"></span>
      <button class="rdock-b" data-act="top" aria-label="${esc(t('reader.toTop'))}">${icon('arrow-up', 'icon-s')}</button>
      ${next ? `<a class="rdock-b rdock-next" href="${href(next)}" data-act="next-chapter" aria-label="${esc(t('reader.nextChapter'))}">${icon('next', 'icon-s')}</a>` : ''}
    </nav>
  </div>`;

  const root = app.querySelector('.reader');
  const col = root.querySelector('#stage');
  const folio = root.querySelector('.folio');
  const bar = root.querySelector('.rprog i');
  let pages = [];
  let current = -1;

  function build() {
    const readable = readableIn(ch, have);
    const done = readable >= ch.pageCount;
    col.innerHTML = `${chapterHeadHtml(story, ch, chs)}
      ${Array.from({ length: readable }, (_, i) => pageHtml(story, ch, i)).join('')}
      ${done ? '' : paywallHtml(story, ch, chs)}
      ${chapterEndHtml(story, ch, chs, have, { done })}`;
    pages = [...col.querySelectorAll('.rpage')];
    col.querySelector('.pw-buy')?.addEventListener('click', onBuy);
    col.querySelector('.pw-whole')?.addEventListener('click', onBuyWhole);
    root.dataset.slot = done ? 'page' : 'paywall';
  }

  /** The page under the reading line (a third of the way down), its number, the progress bar. */
  function sync() {
    const line = window.innerHeight * 0.34;
    let at = 0;
    for (let i = 0; i < pages.length; i++) if (pages[i].getBoundingClientRect().top <= line) at = i;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    // at the very bottom the last open page counts as read, however short it is
    const end = col.querySelector('#paywall') ? null : col.querySelector('.rv-end');
    if (pages.length && window.scrollY >= max - 2 && (!end || end.getBoundingClientRect().top < window.innerHeight)) at = pages.length - 1;
    bar.style.width = `${Math.min(100, (window.scrollY / max) * 100)}%`;
    const pw = col.querySelector('#paywall');
    const onPaywall = pw && (!pages.length || pw.getBoundingClientRect().top < line);
    folio.textContent = onPaywall ? t(ch.implicit ? 'paywall.title' : 'paywall.chapterTitle') : pages.length ? t('reader.pageOf', { n: at + 1, total: ch.pageCount }) : '';
    if (onPaywall) root.classList.remove('immersive');
    if (!pages.length || at === current) return;
    current = at;
    const idx = Number(pages[at].dataset.page);
    if (save && !PREVIEW) {
      progress.set(story.slug, idx, total, { chapter: ch.number, chapters: chs.length });
      history.replaceState(history.state, '', `#/r/${slugUrl(story)}/${idx + 1}`);
    }
  }

  function scrollToTarget(target, smooth = false) {
    const el = target === 'paywall' ? col.querySelector('#paywall') : target > ch.first ? col.querySelector(`#pg-${target + 1}`) : null;
    if (!el) { window.scrollTo(0, 0); return; }
    const y = el.getBoundingClientRect().top + window.scrollY - (root.querySelector('.rbar-top').offsetHeight + 12);
    window.scrollTo({ top: Math.max(0, y), behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
  }

  /** The one authored moment: the lock springs open, then the opened pages appear in place. */
  async function openUp() {
    const lock = col.querySelector('.pw-lock');
    if (lock && !prefersReducedMotion()) {
      lock.querySelector('.ic-shut')?.remove();
      lock.querySelector('.ic-open')?.setAttribute('style', 'display:block');
      lock.animate([{ transform: 'scale(0.8)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      await new Promise((res) => setTimeout(res, 560));
    }
    const first = ch.first + readableIn(ch, have);
    have = access(story.slug);
    renderTabbar();
    build();
    current = -1;
    scrollToTarget(first, true);
    sync();
  }

  async function onBuy(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    // A story with no chapters is bought whole, and that record is the one the
    // reader already had before chapters existed.
    if (ch.implicit) {
      const ok = await buyWholeStory(story);
      btn.disabled = false;
      if (ok) await openUp();
      return;
    }
    let r = unlockChapter({ wallet, unlocks, story, chapter: ch });
    if (r.status === 'short') {
      const top = await openTopUp({ need: r.need });
      r = top?.status === 'paid' ? unlockChapter({ wallet, unlocks, story, chapter: ch }) : r;
    }
    btn.disabled = false;
    if (r.status === 'short') { toast(i18n.tp('paywall.short', r.need)); return; }
    toast(t('buy.chapterDone'));
    await openUp();
  }

  async function onBuyWhole(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    const ok = await buyWholeStory(story);
    btn.disabled = false;
    if (ok) await openUp();
  }

  // A tap on the text shows or hides the bars.
  col.addEventListener('click', (e) => {
    if (e.target.closest('a, button, input, label, .pw-sheet, .rv-end')) return;
    if (String(getSelection?.() || '').length) return;
    if (col.querySelector('#paywall')?.getBoundingClientRect().top < window.innerHeight * 0.34) return;
    root.classList.toggle('immersive');
  });

  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'settings') openReaderSettings();
    if (a.dataset.act === 'chapters') openChapterList(story, ch);
    if (a.dataset.act === 'top') window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  });

  // Scrolling down hides the bars, scrolling up brings them back.
  let lastY = window.scrollY;
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = window.scrollY;
      if (y > lastY + 6 && y > 120) root.classList.add('immersive');
      else if (y < lastY - 6) root.classList.remove('immersive');
      lastY = y;
      sync();
    });
  };

  const onKey = (e) => {
    if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea')) return;
    if (e.key === 'ArrowRight' && next) { e.preventDefault(); location.hash = href(next); }
    if (e.key === 'ArrowLeft' && prev) { e.preventDefault(); location.hash = href(prev); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  document.addEventListener('keydown', onKey);
  cleanupReader = () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    document.removeEventListener('keydown', onKey);
    cleanupReader = null;
  };

  build();
  const open = want < ch.first + readableIn(ch, have);
  requestAnimationFrame(() => {
    // A chapter closed from its first page opens at its top: the title, then the paywall.
    scrollToTarget(readableIn(ch, have) === 0 ? 0 : to === 'paywall' || !open ? 'paywall' : want);
    lastY = window.scrollY;
    sync();
  });
}

async function viewReader(slug, pageParam) {
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const acc = access(slug);
  const want = Math.max(1, parseInt(pageParam, 10) || 1) - 1;
  renderReader(s, want, { acc });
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
       <fieldset class="fset"><legend class="group-h">${esc(t('reader.face'))}</legend><div class="faces">${['serif', 'sans'].map((f) => `<label class="face face-${f}"><input type="radio" name="face" value="${f}"${(prefs.get().face === 'sans' ? 'sans' : 'serif') === f ? ' checked' : ''}><span class="face-sample" aria-hidden="true">Аа</span><span>${esc(t('reader.' + f))}</span></label>`).join('')}</div></fieldset>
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
          if (e.target.name === 'face') { prefs.set({ face: e.target.value }); document.documentElement.dataset.face = e.target.value; }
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
  const st = plans.get();
  return `<div class="balance grain">
    <span class="orb orb-a" aria-hidden="true"></span><span class="orb orb-b" aria-hidden="true"></span>
    <span class="balance-cap">${esc(t('wallet.balance'))}</span>
    <span class="balance-fig"><b class="wal-num">${bal}</b>${coin('icon')}</span>
    <span class="balance-unit">${esc(i18n.tp('unit.coins', bal))}</span>
    <a class="balance-plan" href="#/plans">${icon('sparkle', 'icon-s')}<span>${esc(st.plan === 'free' ? t('plans.noneShort') : t('plans.nextShort', { plan: planName(st.plan), n: planById(st.plan).coins, date: i18n.date(st.nextCoinsAt) }))}</span>${icon('chevron', 'icon-s')}</a>
    <span class="testtag">${esc(t('app.testMode'))}</span>
    ${cta ? `<button class="btn btn-primary" data-act="topup">${icon('plus', 'icon-s')}${esc(t('wallet.topUp'))}</button>` : ''}
  </div>`;
}

async function viewProfile() {
  const bal = wallet.balance();
  const hasBuys = purchases.all().length || unlocks.count();
  const hasWallet = bal || wallet.history().length || plans.get().plan !== 'free';
  const dark = currentTheme() === 'dark';
  const info = (ic, title, sub) => `<li class="cell"><span class="cell-ic is-tint">${icon(ic)}</span><span class="cell-main"><span class="cell-title">${esc(t(title))}</span><span class="cell-sub">${esc(t(sub))}</span></span></li>`;
  app.innerHTML = `<div class="screen profile profile-screen">
    ${navBar({ title: t('nav.profile') })}
    ${largeTitle(t('nav.profile'))}
    <section class="profile-card wal-card" aria-label="${esc(t('wallet.title'))}">${balanceHtml()}</section>
    <ul class="group has-icons gap-top">
      <li><a class="cell" href="#/wallet"><span class="cell-ic">${icon('wallet')}</span><span class="cell-main"><span class="cell-title">${esc(t('profile.walletRow'))}</span></span><span class="cell-val">${bal}</span>${chev()}</a></li>
      <li><a class="cell" href="#/plans"><span class="cell-ic">${icon('sparkle')}</span><span class="cell-main"><span class="cell-title">${esc(t('nav.plans'))}</span></span><span class="cell-val">${esc(planName(plans.get().plan))}</span>${chev()}</a></li>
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
  const start = PACKS[Math.min(1, PACKS.length - 1)].coins;
  const rowIcon = (e) => e.kind === 'topup' ? icon('plus')
    : e.kind === 'plan' ? icon('sparkle')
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
          const what = e.kind === 'topup' ? (e.bonus ? t('wallet.kind.topupBonus', { n: e.bonus }) : t('wallet.kind.topup'))
            : e.kind === 'plan' ? t('wallet.kind.plan', { plan: planName(e.plan || 'free') })
            : e.kindOf === 'chapter' ? t('wallet.kind.chapter', { n: e.chapterNumber ?? 1 })
            : t('wallet.kind.story');
          const name = e.kind === 'topup' || e.kind === 'plan' ? '' : String(e.title || e.slug || '');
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
    await topUp(Number(go.dataset.pack));
    rerender();
  });
}

/* ---------------- router ---------------- */

function viewError() {
  app.innerHTML = `<div class="screen">${navBar({})}<div class="empty empty-page"><span class="empty-ic">${icon('refresh')}</span><p>${esc(t('error.load'))}</p><button class="btn btn-primary" data-act="retry">${esc(t('error.retry'))}</button></div></div>`;
  app.querySelector('[data-act=retry]').addEventListener('click', () => location.reload());
}

const DEPTH = { home: 0, catalog: 0, library: 0, profile: 0, plans: 0, shelf: 1, s: 1, wallet: 1, r: 2 };
const TAB_OF = { home: 'home', catalog: 'search', shelf: 'home', library: 'library', profile: 'profile', wallet: 'profile', plans: 'plans' };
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
  else if (view === 'plans') await viewPlans(query);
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

/** Drops the plan's monthly coins that came due since the last visit. */
function accrue() {
  const n = accruePlan({ store: plans, wallet, now: Date.now() });
  if (n) { toast(t('plans.coinsArrived', { n })); renderTabbar(); }
}

async function route() {
  const token = ++routeToken;
  accrue();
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
    plans.clear();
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
      // Everything opens except the first paid chapter, so the workshop sees that
      // chapter's own paywall and nothing else in the way.
      const locked = chs.find((c) => !c.free) || ch;
      const acc = { owned: false, unlocked: chs.filter((c) => c !== locked).map((c) => c.id) };
      renderReader(s, locked.first + Math.min(locked.freeUntil, Math.max(0, locked.pageCount - 1)), { acc, save: false, to: 'paywall' });
      return;
    }
    const page = ch.first + Math.min(Math.max(0, msg.page || 0), Math.max(0, ch.pageCount - 1));
    renderReader(s, page, { acc: { owned: true, unlocked: [] }, save: false });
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
