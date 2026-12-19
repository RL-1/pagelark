// Pagelark reader: catalog, story page, paged reader with paywall, library.
// Hash routes: #/  #/s/<slug>  #/r/<slug>/<page>  #/library
// ?preview=1 turns the page into the admin's live preview (fed by postMessage).

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { createProgressStore, createPrefs } from '../core/progress.js';
import { TestPaymentProvider, createPurchaseStore, buyStory } from '../core/payments.js';
import { filterCatalog, facets } from '../core/catalog.js';
import { readerSlots, freePages, isPaidStory, paidPages, clampReadable, pageCount } from '../core/paywall.js';
import { renderPageText } from '../core/format.js';
import { esc, icon, priceHtml, priceText, toast, openSheet, prefersReducedMotion } from '../ui.js';

const app = document.getElementById('app');
const prefs = createPrefs();
const progress = createProgressStore();
const purchases = createPurchaseStore();
const i18n = createI18n(prefs.get().lang || detectLang());
const t = i18n.t;
const PREVIEW = new URLSearchParams(location.search).has('preview');
const FONT_STEPS = [16, 17, 18, 20, 22, 24];

const provider = new TestPaymentProvider({
  confirm: (item) =>
    openSheet(
      `<div class="sheet-head"><h2>${esc(t('buy.title'))}</h2><button class="iconbtn" data-close="false" aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
       <div class="sheet-body buy-sheet">
         <span class="testtag">${esc(t('app.testMode'))}</span>
         <p>${esc(t('buy.body', { title: item.title, price: priceText(t, item.price, item.currency) }))}</p>
         <div class="sheet-actions">
           <button class="btn btn-spot" data-close="true" autofocus>${esc(t('buy.confirm'))}</button>
           <button class="btn btn-quiet" data-close="false">${esc(t('buy.cancel'))}</button>
         </div>
       </div>`,
      { label: t('buy.title') },
    ).then((v) => v === true),
});

/* ---------------- data ---------------- */

let catalog = null;
const storyCache = new Map();

async function loadCatalog() {
  if (catalog) return catalog;
  const res = await fetch(new URL('data/catalog.json', document.baseURI), { cache: 'no-cache' });
  if (!res.ok) throw new Error(res.status);
  catalog = await res.json();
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

/* ---------------- chrome ---------------- */

function applyLang() {
  document.documentElement.lang = i18n.lang;
  document.title = 'Pagelark';
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const lid = getComputedStyle(document.documentElement).getPropertyValue('--lid').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', lid || '#4b1527');
}

function currentTheme() {
  return document.documentElement.dataset.theme || 'light';
}

function fontSize() {
  const f = prefs.get().font;
  return FONT_STEPS.includes(f) ? f : 18;
}

function lidHeader({ back } = {}) {
  return `<header class="lid${back ? ' lid-slim' : ''}">
    <div class="lid-row">
      ${back ? `<a class="iconbtn" href="${back}" aria-label="${esc(t('nav.back'))}">${icon('back')}</a>` : ''}
      <a class="brand" href="#/" aria-label="Pagelark">${icon('mark', 'brand-mark')}<span class="brand-word">Pagelark</span></a>
      <nav class="lid-nav" aria-label="Pagelark">
        <a href="#/library" class="lid-link${location.hash.startsWith('#/library') ? ' is-here' : ''}">${icon('ribbon', 'icon-s')}<span>${esc(t('nav.library'))}</span></a>
        <button class="iconbtn" data-act="settings" aria-label="${esc(t('nav.settings'))}">${icon('globe')}</button>
      </nav>
    </div>
  </header>`;
}

function openSettings() {
  const theme = currentTheme();
  const size = fontSize();
  const swatch = (id) => `<label class="swatch swatch-${id}"><input type="radio" name="theme" value="${id}"${theme === id ? ' checked' : ''}><span class="swatch-face" aria-hidden="true">Аа</span><span>${esc(t('theme.' + id))}</span></label>`;
  openSheet(
    `<div class="sheet-head"><h2>${esc(t('nav.settings'))}</h2><button class="iconbtn" data-close aria-label="${esc(t('reader.close'))}">${icon('close')}</button></div>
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
      label: t('nav.settings'),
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

/* ---------------- catalog ---------------- */

const filters = { q: '', genre: '', lang: '' };

function pieceHtml(s) {
  const own = owned(s.slug);
  const prog = progress.get(s.slug);
  const paid = isPaidStory(s);
  let mark = '';
  if (own) mark = `<span class="mark mark-seal" title="${esc(t('catalog.owned'))}">${icon('seal', 'icon')}<span class="sr-only">${esc(t('catalog.owned'))}</span></span>`;
  else if (prog && prog.page > 0) mark = `<span class="mark mark-flag">${icon('flag', 'icon-s')}<span>${prog.page + 1}</span><span class="sr-only">${esc(t('catalog.readingAt', { n: prog.page + 1 }))}</span></span>`;
  return `<li class="piece" style="--spot:${esc(s.accent || '#4b1527')}">
    <a class="piece-link" href="#/s/${encodeURIComponent(s.slug)}">
      <span class="cup">${s.cover ? `<img class="cover" src="${esc(media(s.cover))}" alt="" width="600" height="900" loading="lazy" decoding="async">` : `<span class="cover cover-blank" aria-hidden="true">${esc(s.title.slice(0, 1))}</span>`}${mark}</span>
      <span class="piece-name" lang="${esc(s.lang)}">${esc(s.title)}</span>
      <span class="piece-label">
        <span>${esc(t('genre.' + s.genre))}</span><span class="dot" aria-hidden="true"></span><span>${esc(t('langshort.' + s.lang))}</span>
      </span>
      <span class="piece-free">${paid ? esc(t('catalog.free', { n: freePages(s) })) : esc(t('catalog.allFree'))}</span>
    </a>
  </li>`;
}

function chips(f) {
  const genre = f.genres.length > 1
    ? `<span role="group" aria-label="${esc(t('catalog.genre'))}" class="chip-group">
        <button class="chip" data-filter="genre" data-value="" aria-pressed="${!filters.genre}">${esc(t('catalog.all'))}</button>
        ${f.genres.map((v) => `<button class="chip" data-filter="genre" data-value="${v}" aria-pressed="${filters.genre === v}">${esc(t('genre.' + v))}</button>`).join('')}
      </span>`
    : '';
  const lang = f.langs.length > 1
    ? `<span role="group" aria-label="${esc(t('catalog.lang'))}" class="chip-group">
        ${f.langs.map((v) => `<button class="chip" data-filter="lang" data-value="${v}" data-toggle aria-pressed="${filters.lang === v}" aria-label="${esc(t('langname.' + v))}" title="${esc(t('langname.' + v))}">${esc(t('langshort.' + v))}</button>`).join('')}
      </span>`
    : '';
  if (!genre && !lang) return '';
  return `<div class="chips">${genre}${genre && lang ? '<span class="chips-sep" aria-hidden="true"></span>' : ''}${lang}</div>`;
}

async function viewCatalog() {
  const cat = await loadCatalog();
  const f = facets(cat.stories);
  app.innerHTML = `${lidHeader()}
  <main class="tray-wrap">
    <section class="keycard" aria-labelledby="kc-title">
      <div class="keycard-head">
        <h1 id="kc-title">${esc(t('catalog.title'))}</h1>
        <span class="count">${esc(t('catalog.count', { n: cat.stories.length }))}</span>
      </div>
      <p class="keycard-lede">${esc(t('app.tagline'))} <span class="testtag">${esc(t('app.testMode'))}</span></p>
      <label class="search">${icon('search')}<span class="sr-only">${esc(t('catalog.searchLabel'))}</span>
        <input type="search" name="q" value="${esc(filters.q)}" placeholder="${esc(t('catalog.search'))}" autocomplete="off" enterkeyhint="search">
      </label>
      <div class="filters">
        ${chips(f)}
      </div>
    </section>
    <ul class="tray" id="tray"></ul>
    <div class="empty" id="empty" hidden><p>${esc(t('catalog.empty'))}</p><button class="btn btn-quiet" data-act="reset">${esc(t('catalog.reset'))}</button></div>
  </main>`;

  const drawTray = () => {
    const list = filterCatalog(cat.stories, filters);
    app.querySelector('#tray').innerHTML = list.map(pieceHtml).join('');
    app.querySelector('#empty').hidden = list.length > 0;
  };
  drawTray();

  app.querySelector('input[name=q]').addEventListener('input', (e) => { filters.q = e.target.value; drawTray(); });
  drawTrayFn = drawTray;
}

let drawTrayFn = null;
app.addEventListener('click', (e) => {
  const chip = e.target.closest('[data-filter]');
  if (chip && drawTrayFn) {
    const name = chip.dataset.filter;
    const value = 'toggle' in chip.dataset && filters[name] === chip.dataset.value ? '' : chip.dataset.value;
    filters[name] = value;
    app.querySelectorAll(`[data-filter=${name}]`).forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.value === value)));
    drawTrayFn();
  }
  if (e.target.closest('[data-act=reset]')) {
    Object.assign(filters, { q: '', genre: '', lang: '' });
    viewCatalog();
  }
});

/* ---------------- story page ---------------- */

function labelGrid(s) {
  const rows = [
    ['story.genre', esc(t('genre.' + s.genre))],
    ['story.lang', esc(t('langname.' + s.lang))],
    ['story.length', esc(t('pages', { n: pageCount(s) }))],
    ['story.free', isPaidStory(s) ? esc(t('pages', { n: freePages(s) })) : esc(t('catalog.allFree'))],
  ];
  if (isPaidStory(s)) rows.push(['story.price', `${priceHtml(t, s.price, s.currency)} <span class="price-word">${esc(priceText(t, s.price, s.currency).replace(/^\d+\s*/, ''))}</span>`]);
  return `<dl class="label-grid">${rows.map(([k, v]) => `<div><dt>${esc(t(k))}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}

function pageMap(s) {
  const total = pageCount(s);
  const free = freePages(s);
  const own = owned(s.slug);
  const prog = progress.get(s.slug);
  const readUpTo = prog ? prog.page : -1;
  const paid = isPaidStory(s);
  let ticks = '';
  for (let i = 0; i < total; i++) {
    const cls = ['tick', i < free || !paid ? 'is-free' : own ? 'is-open' : 'is-paid', i <= readUpTo ? 'is-read' : ''].join(' ');
    if (paid && i === free) ticks += `<li class="tick-ribbon" aria-hidden="true">${icon('ribbon', 'icon-s')}</li>`;
    ticks += `<li class="${cls}"><span class="sr-only">${i + 1}</span></li>`;
  }
  return `<section class="pagemap" aria-label="${esc(t('story.map'))}">
    <h2>${esc(t('story.map'))}</h2>
    <ol class="ticks">${ticks}</ol>
    <p class="legend"><span class="lg lg-free"></span>${esc(t('story.mapFree'))}${paid ? `<span class="lg lg-paid"></span>${esc(t(own ? 'catalog.owned' : 'story.mapPaid'))}` : ''}${prog ? `<span class="lg lg-read"></span>${esc(t('story.mapRead'))}` : ''}</p>
  </section>`;
}

async function viewStory(slug) {
  const s = await loadStory(slug);
  if (!s) return viewNotFound();
  const own = owned(slug);
  const prog = progress.get(slug);
  const paid = isPaidStory(s);
  const resumeAt = prog ? clampReadable(s, prog.page, own) : 0;
  const canResume = prog && prog.page > 0 && resumeAt > 0 && resumeAt < pageCount(s);
  app.innerHTML = `${lidHeader({ back: '#/' })}
  <div class="story" style="--spot:${esc(s.accent || '#4b1527')}">
    <section class="wrapper">
      <div class="wrapper-band" aria-hidden="true"></div>
      ${s.cover ? `<img class="cover-lg" src="${esc(media(s.cover))}" alt="" width="600" height="900">` : ''}
      ${own ? `<span class="mark mark-seal mark-lg">${icon('seal')}<span class="sr-only">${esc(t('catalog.owned'))}</span></span>` : ''}
    </section>
    <main class="story-body">
      <h1 class="story-title" lang="${esc(s.lang)}">${esc(s.title)}</h1>
      ${s.author ? `<p class="story-author">${esc(s.author)}</p>` : ''}
      ${labelGrid(s)}
      <div class="actions">
        <a class="btn btn-spot" href="#/r/${encodeURIComponent(slug)}/${canResume ? resumeAt + 1 : 1}" data-act="read">${esc(canResume ? t('story.continue', { n: resumeAt + 1 }) : t('story.read'))}</a>
        ${paid && !own ? `<button class="btn btn-quiet" data-act="buy">${t('story.buy', { price: priceHtml(t, s.price, s.currency) })}</button>` : ''}
        ${canResume ? `<a class="textlink" href="#/r/${encodeURIComponent(slug)}/1">${esc(t('story.restart'))}</a>` : ''}
      </div>
      ${paid && !own ? `<p class="fineprint"><span class="testtag">${esc(t('app.testMode'))}</span></p>` : ''}
      <p class="desc" lang="${esc(s.lang)}">${esc(s.description)}</p>
      ${pageMap(s)}
    </main>
  </div>`;
  app.querySelector('[data-act=buy]')?.addEventListener('click', async () => {
    const r = await buyStory({ provider, store: purchases, story: s });
    if (r.status === 'paid') { toast(t('buy.done')); viewStory(slug); }
    else if (r.status === 'failed') toast(t('buy.failed'));
  });
}

function viewNotFound() {
  app.innerHTML = `${lidHeader({ back: '#/' })}<main class="tray-wrap"><div class="empty"><p>${esc(t('story.notFound'))}</p><a class="btn btn-lid" href="#/">${esc(t('story.toCatalog'))}</a></div></main>`;
}

/* ---------------- reader ---------------- */

let cleanupReader = null;

function leafHtml(story, slot, total) {
  if (slot.type === 'page') {
    const p = story.pages[slot.index];
    const head = slot.index === 0 ? `<header class="opening"><p class="opening-kicker">${icon('mark', 'icon-s')}</p><h1 lang="${esc(story.lang)}">${esc(story.title)}</h1></header>` : '';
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
      <div class="pw-box" aria-hidden="true">
        ${story.cover ? `<img src="${esc(media(story.cover))}" alt="" class="pw-cover">` : ''}
        <span class="pw-ribbon"></span>
        <svg class="pw-tails" viewBox="0 0 120 96" aria-hidden="true"><path d="M56 0 L20 88 L33 80 L40 94 L62 4 Z" fill="currentColor"/><path d="M64 0 L100 88 L87 80 L80 94 L58 4 Z" fill="currentColor"/></svg>
        <span class="pw-seal"><span class="pw-seal-in">${priceHtml(t, story.price, story.currency)}</span></span>
      </div>
      <h2 class="pw-title">${esc(t('paywall.title'))}</h2>
      <p class="pw-body">${esc(t('paywall.body', { rest: t('pages', { n: rest }) }))}</p>
      <button class="btn btn-spot pw-buy" data-act="buy">${esc(t('paywall.buy'))} · ${priceHtml(t, story.price, story.currency)}</button>
      <p class="pw-note"><span class="testtag">${esc(t('app.testMode'))}</span><span>${esc(t('paywall.note'))}</span></p>
      <button class="textlink" data-act="prev">${esc(t('paywall.back'))}</button>
    </div>`;
  }
  return `<div class="leaf-inner theend">
    <p class="end-orn" aria-hidden="true">${icon('mark')}</p>
    <h2>${esc(t('reader.end'))}</h2>
    <p>${esc(t('reader.endText', { title: story.title }))}</p>
    ${PREVIEW ? '' : `<a class="btn btn-spot" href="#/">${esc(t('reader.more'))}</a><a class="textlink" href="#/r/${encodeURIComponent(story.slug)}/1">${esc(t('story.restart'))}</a>`}
  </div>`;
}

function trackHtml(story, own) {
  const total = Math.max(1, pageCount(story));
  const free = freePages(story);
  const paid = isPaidStory(story) && !own;
  return `<div class="track" aria-hidden="true">
    <span class="track-fill"></span>
    ${paid ? `<span class="track-lock" style="left:${(free / total) * 100}%"></span><span class="track-ribbon" style="left:${(free / total) * 100}%">${icon('ribbon', 'icon-s')}</span>` : ''}
  </div>`;
}

function renderReader(story, startSlot, { own = owned(story.slug), save = true } = {}) {
  cleanupReader?.();
  let slots = readerSlots(story, own);
  let at = Math.min(Math.max(0, startSlot), slots.length - 1);
  const total = pageCount(story);

  app.innerHTML = `<div class="reader" style="--spot:${esc(story.accent || '#4b1527')}">
    <header class="rbar rbar-top">
      ${PREVIEW ? '<span class="iconbtn" aria-hidden="true"></span>' : `<a class="iconbtn" href="#/s/${encodeURIComponent(story.slug)}" aria-label="${esc(t('reader.exit'))}">${icon('back')}</a>`}
      <p class="rtitle" lang="${esc(story.lang)}">${esc(story.title)}</p>
      <button class="iconbtn" data-act="settings" aria-label="${esc(t('reader.settings'))}">${icon('type')}</button>
    </header>
    <main class="stage" id="stage" aria-live="polite"></main>
    <footer class="rbar rbar-bottom">
      <button class="iconbtn" data-act="prev" aria-label="${esc(t('reader.prev'))}">${icon('back')}</button>
      <div class="track-wrap">${trackHtml(story, own)}<span class="folio"></span></div>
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
    leaf.innerHTML = leafHtml(story, slot, total);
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
    const fill = root.querySelector('.track-fill');
    const pageNo = slot.type === 'page' ? slot.index + 1 : Math.min(slot.index, total);
    folio.textContent = slot.type === 'page' ? t('reader.pageOf', { n: pageNo, total }) : slot.type === 'end' ? t('reader.end') : t('reader.pageOf', { n: pageNo, total });
    fill.style.width = `${(Math.min(slot.index + (slot.type === 'page' ? 1 : 0), total) / Math.max(1, total)) * 100}%`;
    root.querySelector('[data-act=prev]').disabled = at === 0;
    root.querySelector('[data-act=next]').disabled = at === slots.length - 1;
    root.dataset.slot = slot.type;
    if (save && !PREVIEW) {
      if (slot.type === 'page') progress.set(story.slug, slot.index, total);
      history.replaceState(null, '', `#/r/${encodeURIComponent(story.slug)}/${slot.type === 'page' ? slot.index + 1 : slot.index + 1}`);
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
    // The signature moment: the ribbon slides off and the seal breaks, then the page turns.
    const box = stage.querySelector('.pw-box');
    const reduce = prefersReducedMotion();
    if (box && !reduce) {
      box.classList.add('untie');
      await new Promise((res) => setTimeout(res, 760));
    }
    toast(t('buy.done'));
    slots = readerSlots(story, true);
    root.querySelector('.track-wrap').innerHTML = `${trackHtml(story, true)}<span class="folio"></span>`;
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
  const row = (s, meta, href, cta) => `<li class="shelf-row" style="--spot:${esc(s.accent || '#4b1527')}">
    <a class="shelf-link" href="${href}">
      ${s.cover ? `<img class="shelf-cover" src="${esc(media(s.cover))}" alt="" width="600" height="900" loading="lazy">` : '<span class="shelf-cover"></span>'}
      <span class="shelf-text"><span class="shelf-title" lang="${esc(s.lang)}">${esc(s.title)}</span><span class="shelf-meta">${meta}</span></span>
      <span class="shelf-cta">${esc(cta)}${icon('next', 'icon-s')}</span>
    </a>
  </li>`;
  const boughtHtml = bought
    .map((p) => {
      const s = bySlug.get(p.slug);
      const prog = progress.get(p.slug);
      const meta = `${icon('seal', 'icon-s')}<span>${esc(t('library.boughtOn', { date: i18n.date(p.at) }))}</span>`;
      const page = prog ? prog.page + 1 : 1;
      return row(s, meta, `#/r/${encodeURIComponent(p.slug)}/${page}`, prog && prog.page > 0 ? t('story.continue', { n: page }) : t('story.read'));
    })
    .join('');
  const startedHtml = started
    .map((p) => {
      const s = bySlug.get(p.slug);
      const meta = `${icon('flag', 'icon-s')}<span>${esc(t('library.at', { n: p.page + 1, total: s.pageCount }))}</span>`;
      return row(s, meta, `#/r/${encodeURIComponent(p.slug)}/${p.page + 1}`, t('story.continue', { n: p.page + 1 }));
    })
    .join('');
  const empty = !bought.length && !started.length;
  app.innerHTML = `${lidHeader({ back: '#/' })}
  <main class="tray-wrap library">
    <h1 class="page-title">${esc(t('library.title'))}</h1>
    ${empty ? `<div class="empty"><p>${esc(t('library.empty'))}</p><a class="btn btn-lid" href="#/">${esc(t('library.toCatalog'))}</a></div>` : ''}
    ${bought.length ? `<section><h2 class="shelf-h">${esc(t('library.bought'))}</h2><ul class="shelf">${boughtHtml}</ul></section>` : ''}
    ${started.length ? `<section><h2 class="shelf-h">${esc(t('library.reading'))}</h2><ul class="shelf">${startedHtml}</ul></section>` : ''}
    ${purchases.all().length ? `<p class="reset-row"><span class="testtag">${esc(t('app.testMode'))}</span><button class="textlink" data-act="reset-buys">${esc(t('library.reset'))}</button></p>` : ''}
  </main>`;
  app.querySelector('[data-act=reset-buys]')?.addEventListener('click', () => {
    if (!confirm(t('library.resetConfirm'))) return;
    purchases.clear();
    toast(t('library.resetDone'));
    viewLibrary();
  });
}

/* ---------------- router ---------------- */

function viewError() {
  app.innerHTML = `${lidHeader()}<main class="tray-wrap"><div class="empty"><p>${esc(t('error.load'))}</p><button class="btn btn-lid" data-act="retry">${esc(t('error.retry'))}</button></div></main>`;
  app.querySelector('[data-act=retry]').addEventListener('click', () => location.reload());
}

let routeToken = 0;
async function route() {
  const token = ++routeToken;
  cleanupReader?.();
  drawTrayFn = null;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const prevScroll = parts[0] ? 0 : null;
  try {
    if (parts[0] === 's' && parts[1]) await viewStory(parts[1]);
    else if (parts[0] === 'r' && parts[1]) await viewReader(parts[1], parts[2]);
    else if (parts[0] === 'library') await viewLibrary();
    else await viewCatalog();
  } catch (err) {
    console.error(err);
    if (token === routeToken) viewError();
    return;
  }
  if (token !== routeToken) return;
  document.body.dataset.view = parts[0] || 'catalog';
  if (prevScroll === 0) window.scrollTo(0, 0);
  // Move focus to the main heading for screen readers on route change.
  const h = app.querySelector('h1');
  if (h && document.activeElement === document.body) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-act=settings]')) openSettings();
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
