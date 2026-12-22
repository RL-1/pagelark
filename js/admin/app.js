// Pagelark workshop (admin). Runs entirely in the browser:
// stories and images live in IndexedDB; publishing commits to GitHub with the
// owner's token, which is kept only in this browser's localStorage.

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { slugify, validateStory, GENRES, LANGS, TYPES, COMPLETIONS, completionOf } from '../core/catalog.js';
import { freePages, pageCount, isPaidStory, chapterCount } from '../core/paywall.js';
import { chaptersOf, hasChapters, splitFlatStory } from '../core/chapters.js';
import { excerpt, wordCount } from '../core/format.js';
import { buildSiteFiles, referencedMedia } from '../core/sitebuild.js';
import { createGitHubClient, readRemote, planChanges, publish, pagesUrl, errorCode, commitMessage } from '../core/publish.js';
import { exportJson, exportZip, importBackup } from '../core/backup.js';
import { mimeFor } from '../core/bytes.js';
import * as db from './db.js';
import { compressImage, mediaName } from './image.js';
import { esc, icon, arrow, setSprite, toast, dotsHtml, blankCoverHtml, prefersReducedMotion, priceText } from '../ui.js';

setSprite('../assets/icons.svg');

const SITE = new URL('../', location.href);
// Transparent pixel shown until the real image is read from IndexedDB.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const LS_LANG = 'pagelark:admin-lang';
const LS_PUB = 'pagelark:publish';
const LS_TOKEN = 'pagelark:token';
const LS_VIEW = 'pagelark:admin-view';
const ACCENTS = ['#2c6f7b', '#b0501f', '#74386f', '#a5482e', '#3e5c2b', '#2f4c8c', '#8a5a12'];
const THEMES = ['light', 'dark', 'sepia'];

const i18n = createI18n(localStorage.getItem(LS_LANG) || detectLang());
const t = i18n.t;
const root = document.getElementById('admin');

let saved = {};
try { saved = JSON.parse(localStorage.getItem(LS_VIEW) || '{}'); } catch { /* empty */ }

const state = {
  stories: [],
  collections: [],
  selectedId: null,
  selectedCol: null,
  tab: 'details',
  // The chapter being edited, and the page inside that chapter.
  chIdx: 0,
  pageIdx: 0,
  view: 'edit',
  // On a phone the rail and the editor are one pane at a time.
  pane: 'edit',
  theme: THEMES.includes(saved.theme) ? saved.theme : 'light',
  preview: saved.preview !== false,
  previewPaywall: false,
  pub: { phase: 'idle', plan: null, steps: [], result: null, error: '' },
};

function setTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : 'light';
  document.documentElement.dataset.theme = state.theme;
}
function saveView() {
  localStorage.setItem(LS_VIEW, JSON.stringify({ theme: state.theme, preview: state.preview }));
}

/* ---------------- helpers ---------------- */

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
const current = () => state.stories.find((s) => s.id === state.selectedId) || null;
const newId = () => (crypto.randomUUID?.() || String(Date.now()) + Math.random()).replace(/-/g, '').slice(0, 16);

function uniqueSlug(base, id) {
  let slug = base || 'story';
  let n = 2;
  while (state.stories.some((s) => s.id !== id && s.slug === slug)) slug = `${base}-${n++}`;
  return slug;
}

/** A page with neither text nor a picture: the reader would turn to a blank leaf. */
const isEmptyPage = (p) => !String(p?.text || '').trim() && !p?.image;
/** Every empty page in the story, as { ci, pi, n } — chapter, page in it, page overall. */
function emptyPages(s) {
  const out = [];
  chaptersOf(s || {}).forEach((c, ci) => c.pages.forEach((p, pi) => { if (isEmptyPage(p)) out.push({ ci, pi, n: c.first + pi }); }));
  return out;
}

/** One dot per page: filled = written, hollow ring = empty, hatched = behind the paywall. */
function pageStates(s) {
  const out = [];
  for (const c of chaptersOf(s || {})) {
    c.pages.forEach((p, i) => out.push(`${isEmptyPage(p) ? 'gap' : 'on'}${i >= c.freeUntil ? ' lock' : ''}`));
  }
  return out;
}

/* ---- chapters in the workshop ----
   A story keeps either a flat `pages` array (the shape every story had before
   chapters) or a `chapters` array. Both are read through chaptersOf(); the
   helpers below are what the editor writes to. */

const chapterList = (s) => chaptersOf(s || {});
const clampCh = (s) => { const n = chapterList(s).length; if (state.chIdx >= n) state.chIdx = Math.max(0, n - 1); return state.chIdx; };
/** The live array of pages the editor mutates. */
function pagesArray(s, i = clampCh(s)) {
  if (!hasChapters(s)) return s.pages;
  return s.chapters[Math.min(i, s.chapters.length - 1)].pages;
}
const curPages = (s) => pagesArray(s);
const curChapter = (s) => chapterList(s)[clampCh(s)] || chapterList(s)[0];
/** The stored chapter object (not the normalised one), when the story has any. */
const rawChapter = (s, i = clampCh(s)) => (hasChapters(s) ? s.chapters[Math.min(i, s.chapters.length - 1)] : null);
const chapterName = (ch) => (String(ch?.title || '').trim() || t('chapter.untitled'));
/** Chapters with no title of their own: a readiness note, never a block. */
const untitledChapters = (s) => (hasChapters(s) ? s.chapters.filter((c) => !String(c.title || '').trim()).length : 0);

/** Turns a flat story into chapters, keeping the paid boundary exactly where it is. */
function materialiseChapters(s) {
  if (hasChapters(s)) return s.chapters;
  s.chapters = splitFlatStory(s, { freeTitle: '', paidTitle: '', id: () => newId() });
  delete s.pages;
  state.chIdx = 0;
  state.pageIdx = 0;
  return s.chapters;
}

/** What the paid part costs per chapter, as the owner set it. */
const chapterPriceOf = (s) => Math.max(0, Math.floor(Number(s?.chapterPrice) || 0));

/** Marks the first n chapters free and the rest paid at the story's chapter price. */
function applyFreeChapters(s, n) {
  if (!hasChapters(s)) return;
  const price = chapterPriceOf(s) || Math.max(1, Math.round((Number(s.price) || 0) / Math.max(1, s.chapters.length - n)));
  s.chapterPrice = price;
  s.chapters.forEach((c, i) => {
    c.free = i < n;
    c.price = i < n ? 0 : price;
  });
}
const freeChapters = (s) => chapterList(s).filter((c) => c.free).length;
/** Every locked chapter bought one by one: the figure the bundle price is judged against. */
const chaptersSum = (s) => chapterList(s).filter((c) => !c.free).reduce((n, c) => n + c.price, 0);

function coverThumb(s) {
  return s.cover ? `<img src="${BLANK}" data-media="${esc(s.cover)}" alt="">` : blankCoverHtml(s, '');
}

const objectUrls = new Map();
async function mediaUrl(path) {
  if (!path) return '';
  if (objectUrls.has(path)) return objectUrls.get(path);
  const bytes = await db.media.get(path);
  if (!bytes) return new URL(path, SITE).href;
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeFor(path) }));
  objectUrls.set(path, url);
  return url;
}

async function fillImages(scope = root) {
  for (const img of scope.querySelectorAll('img[data-media]')) {
    const url = await mediaUrl(img.dataset.media);
    if (img.dataset.media && img.src !== url) img.src = url;
  }
}

let saveTimer;
const dirty = new Set();
function touch(story) {
  story.updatedAt = Date.now();
  dirty.add(story.id);
  setSaved(false);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 350);
}
async function flush() {
  const ids = [...dirty];
  dirty.clear();
  const list = state.stories.filter((s) => ids.includes(s.id));
  if (list.length) await db.stories.putMany(list.map((s) => structuredClone(s)));
  setSaved(true);
}
function setSaved(ok) {
  const el = root.querySelector('[data-saved]');
  if (el) { el.textContent = ok ? t('admin.saved') : t('admin.saving'); el.classList.toggle('is-saving', !ok); }
}
window.addEventListener('beforeunload', () => { if (dirty.size) flush(); if (dirtyCols.size) flushCols(); });

function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------------- loading from the site ---------------- */

async function loadFromSite({ silent = false } = {}) {
  if (!silent && !confirm(t('admin.loadSiteConfirm'))) return;
  try {
    const res = await fetch(new URL(`data/catalog.json?v=${Date.now()}`, SITE), { cache: 'no-cache' });
    // A site that has never been published has no catalog yet: that is an empty site, not an error.
    if (res.status === 404) {
      if (!silent) toast(t('admin.loadSiteEmpty'));
      return 0;
    }
    if (!res.ok) throw new Error(`catalog ${res.status}`);
    const cat = await res.json();
    if (!Array.isArray(cat?.stories) || !cat.stories.length) {
      if (!silent) toast(t('admin.loadSiteEmpty'));
      return 0;
    }
    let n = 0;
    for (const entry of cat.stories || []) {
      const r = await fetch(new URL(`data/stories/${entry.slug}.json?v=${entry.updatedAt || Date.now()}`, SITE), { cache: 'no-cache' });
      if (!r.ok) continue;
      const pub = await r.json();
      for (const path of referencedMedia(pub)) {
        if (await db.media.has(path)) continue;
        const m = await fetch(new URL(path, SITE));
        if (m.ok) await db.media.put(path, new Uint8Array(await m.arrayBuffer()));
      }
      const existing = state.stories.find((s) => s.slug === pub.slug);
      const page = (p) => ({ id: newId(), text: p.text || '', image: p.image || '', alt: p.alt || '' });
      const story = {
        ...pub,
        type: TYPES.includes(pub.type) ? pub.type : 'story',
        completion: completionOf(pub),
        featured: Boolean(pub.featured),
        createdAt: pub.createdAt || pub.updatedAt || Date.now(),
        id: existing?.id || `site-${pub.slug}`,
        status: 'published',
        order: entry.order ?? existing?.order ?? 0,
      };
      if (Array.isArray(pub.chapters) && pub.chapters.length) {
        story.chapters = pub.chapters.map((c, i) => ({
          id: String(c.id || `c${i + 1}`),
          title: String(c.title || ''),
          free: c.free === true || !(Number(c.price) > 0),
          price: Math.max(0, Math.floor(Number(c.price) || 0)),
          pages: (c.pages || []).map(page),
        }));
        story.chapterPrice = story.chapters.find((c) => !c.free)?.price || existing?.chapterPrice || 0;
        delete story.pages;
      } else {
        story.pages = (pub.pages || []).map(page);
        delete story.chapters;
      }
      if (existing) Object.assign(existing, story);
      else state.stories.push(story);
      await db.stories.put(structuredClone(story));
      n++;
    }
    // Collections come with the catalog: the site is their only record.
    for (const c of cat.collections || []) {
      if (!c?.id) continue;
      const existing = state.collections.find((x) => x.id === c.id);
      const col = { id: c.id, title: c.title || '', note: c.note || '', slugs: [...(c.slugs || [])], order: existing?.order ?? state.collections.length };
      if (existing) Object.assign(existing, col);
      else state.collections.push(col);
      await db.collections.put(structuredClone(col));
    }
    state.stories.sort(byOrder);
    if (!current() && state.stories[0]) state.selectedId = state.stories[0].id;
    if (!silent) toast(t('admin.loadSiteDone', { n }));
    return n;
  } catch (e) {
    toast(t('admin.loadSiteFailed', { error: e.message }), 5000);
    return 0;
  }
}

/* ---------------- layout ---------------- */

function topbar() {
  const seg = (name, values, cur, label) =>
    `<div class="segmented" role="radiogroup" aria-label="${esc(label)}">${values
      .map((v) => `<label><input type="radio" name="${name}" value="${v}"${v === cur ? ' checked' : ''}><span>${esc(name === 'alang' ? t('langshort.' + v) : t('theme.' + v))}</span></label>`)
      .join('')}</div>`;
  const tag = t('admin.title').replace(/^Pagelark\s*[—-]?\s*/, '');
  return `<header class="atop">
    <a class="abrand" href="#" aria-label="Pagelark">${icon('mark', 'abrand-mark')}<b>Pagelark</b><span class="abrand-tag">${esc(tag)}</span></a>
    <div class="atop-actions">
      <button class="abtn abtn-ghost abtn-icon${state.view === 'collections' ? ' is-on' : ''}" data-act="view-collections" title="${esc(t('admin.collections'))}" aria-label="${esc(t('admin.collections'))}" aria-pressed="${state.view === 'collections'}">${icon('grid', 'icon-s')}<span class="abtn-label">${esc(t('admin.collections'))}</span></button>
      <button class="abtn abtn-ghost abtn-icon" data-act="load-site" title="${esc(t('admin.loadSite'))}" aria-label="${esc(t('admin.loadSite'))}">${icon('refresh', 'icon-s')}<span class="abtn-label">${esc(t('admin.loadSite'))}</span></button>
      <details class="amenu">
        <summary class="abtn abtn-ghost abtn-icon" title="${esc(t('admin.backup'))}" aria-label="${esc(t('admin.backup'))}">${icon('download', 'icon-s')}<span class="abtn-label">${esc(t('admin.backup'))}</span></summary>
        <div class="amenu-pop" role="menu">
          <button role="menuitem" data-act="export-json">${icon('download', 'icon-s')}${esc(t('admin.exportJson'))}</button>
          <button role="menuitem" data-act="export-zip">${icon('download', 'icon-s')}${esc(t('admin.exportZip'))}</button>
          <label role="menuitem" class="amenu-file">${icon('upload', 'icon-s')}${esc(t('admin.import'))}<input type="file" accept=".json,.zip,application/json,application/zip" data-act="import" hidden></label>
        </div>
      </details>
      <details class="amenu">
        <summary class="aicon" title="${esc(t('admin.settings'))}" aria-label="${esc(t('admin.settings'))}">${icon('globe', 'icon-s')}</summary>
        <div class="amenu-pop">
          <div class="amenu-group"><span class="amenu-label">${esc(t('admin.lang'))}</span>${seg('alang', UI_LANGS, i18n.lang, t('admin.lang'))}</div>
          <div class="amenu-group"><span class="amenu-label">${esc(t('admin.theme'))}</span>${seg('atheme', THEMES, state.theme, t('admin.theme'))}</div>
          <div class="amenu-group"><label class="aswitch"><input type="checkbox" name="apreview"${state.preview ? ' checked' : ''}><span class="aswitch-track"></span><span>${esc(t('admin.previewShow'))}</span></label></div>
        </div>
      </details>
      <button class="abtn abtn-solid" data-act="view-publish">${icon('send', 'icon-s')}${esc(t('admin.publish'))}</button>
    </div>
  </header>`;
}

function sidebar() {
  const items = state.stories
    .map((s) => {
      const problems = validateStory(s, state.stories);
      return `<li><button class="sitem${s.id === state.selectedId && state.view === 'edit' ? ' is-on' : ''}" data-select="${s.id}">
        <span class="sitem-cover">${coverThumb(s)}</span>
        <span class="sitem-text">
          <span class="sitem-title">${esc(s.title || '—')}</span>
          <span class="sitem-meta">
            <span class="pill pill-${s.status}">${esc(t('admin.status.' + s.status))}</span>
            ${dotsHtml(pageStates(s))}
            ${problems.length ? `<span class="warn" title="${esc(problems.map((x) => t('valid.' + x)).join(', '))}">${icon('flag', 'icon-xs', t('admin.problems'))}</span>` : ''}
          </span>
        </span>
      </button></li>`;
    })
    .join('');
  return `<aside class="aside">
    <div class="aside-head">
      <h2>${esc(t('admin.stories'))}</h2>
      <span class="aside-count">${state.stories.length || ''}</span>
      <button class="abtn abtn-small" data-act="new">${icon('plus', 'icon-s')}${esc(t('admin.new'))}</button>
    </div>
    ${state.stories.length ? `<ul class="slist">${items}</ul>` : `<p class="aside-empty">${esc(t('admin.empty'))}</p>`}
  </aside>`;
}

const previewOn = () => state.view === 'edit' && state.preview && Boolean(current());

function mainView() {
  if (state.view === 'publish') return publishView();
  if (state.view === 'collections') return collectionsView();
  return editorView();
}

function render() {
  const cls = state.view !== 'edit' ? ' is-publish' : previewOn() ? '' : ' is-bare';
  root.innerHTML = `${topbar()}
  <div class="ashell${cls}" data-pane="${state.view !== 'edit' ? 'edit' : state.pane}">
    ${sidebar()}
    <main class="amain" id="amain">${mainView()}</main>
    ${previewOn() ? previewPane() : ''}
  </div>`;
  fillImages();
  if (state.view === 'edit') { bindEditor(); mountPreview(); }
  else if (state.view === 'collections') bindCollections();
  else bindPublish();
}

/** Redraws just the chapter rail, so a field commit never rebuilds the whole editor. */
function refreshRail() {
  const s = current();
  const list = root.querySelector('.apages-list .achl');
  if (!s || !list) return;
  list.outerHTML = chapterRail(s);
  fillImages(root.querySelector('.apages-list'));
}

function refreshSidebar() {
  const aside = root.querySelector('.aside');
  if (!aside) return;
  aside.outerHTML = sidebar();
  fillImages(root.querySelector('.aside'));
}

/* ---------------- editor ---------------- */

function field(label, input, hint = '', cls = '') {
  return `<label class="afield ${cls}"><span class="afield-label">${esc(label)}</span>${input}${hint ? `<span class="afield-hint">${hint}</span>` : ''}</label>`;
}

/** A select that reads as a pill, with the house chevron instead of the platform arrow. */
function selField(label, name, values, cur, key, { hint = '', cls = '', labelOf } = {}) {
  const opts = values
    .map((v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(labelOf ? labelOf(v) : t(key + v))}</option>`)
    .join('');
  return field(label, `<span class="asel"><select data-field="${name}">${opts}</select>${icon('chevron', 'icon-s')}</span>`, hint, cls);
}

/** A number with its unit inside the field, so the figure stays the thing you read. */
function unitField(label, name, value, unit, { hint = '', cls = '', min = 0, max = '' } = {}) {
  const input = `<span class="aunit"><input type="number" data-field="${name}" value="${value}" min="${min}"${max === '' ? '' : ` max="${max}"`} step="1" inputmode="numeric">${unit ? `<span class="aunit-txt">${unit}</span>` : ''}</span>`;
  return field(label, input, hint, cls);
}

function freeHint(s) {
  if (hasChapters(s)) {
    const locked = s.chapters.length - freeChapters(s);
    if (!locked || !chapterPriceOf(s)) return esc(t('admin.f.freeAll'));
    return `${esc(i18n.tp('card.chapters', locked))} · ${esc(priceText(t, chapterPriceOf(s)))}`;
  }
  return isPaidStory(s) ? esc(t('admin.f.freeHint', { n: freePages(s) + 1 })) : esc(t('admin.f.freeAll'));
}

function problemsBox(s) {
  const problems = validateStory(s, state.stories);
  if (!problems.length) return '';
  return `<div class="aproblems" role="alert">${icon('flag', 'icon-s')}<span><b>${esc(t('admin.problems'))}</b> ${problems.map((x) => esc(t('valid.' + x))).join('; ')}</span></div>`;
}

/* ---------------- readiness ---------------- */

/**
 * What is filled in and what is still missing. Not validation: none of this
 * blocks publishing, it just says plainly how finished the story is.
 */
function readiness(s) {
  const total = pageCount(s);
  const empties = emptyPages(s);
  const title = String(s.title || '').trim();
  const author = String(s.author || '').trim();
  const desc = String(s.description || '').trim();
  const checks = [
    { go: 'title', ok: Boolean(title) && title !== t('admin.new'), name: t('admin.f.title'), val: title, todo: t('admin.ready.titleTodo') },
    { go: 'author', ok: Boolean(author), name: t('admin.f.author'), val: author, todo: t('admin.ready.authorTodo') },
    { go: 'description', ok: desc.length >= 20, name: t('admin.f.description'), val: excerpt(desc, 46), todo: t('admin.ready.descriptionTodo') },
    { go: 'cover', ok: Boolean(s.cover), name: t('admin.f.cover'), val: t('admin.ready.coverOk'), todo: t('admin.ready.coverTodo') },
    { go: 'pages', ok: total > 0 && !empties.length, name: t('admin.ready.pages'), val: t('admin.ready.pagesOf', { done: total - empties.length, total }), todo: total ? i18n.tp('admin.emptyPages', empties.length) : t('admin.ch.empty') },
    { go: 'status', ok: s.status === 'published', name: t('admin.f.status'), val: t('admin.status.' + s.status), todo: t('admin.ready.statusTodo') },
  ];
  return { checks, done: checks.filter((c) => c.ok).length, total: checks.length, empties };
}

function readyCard(s) {
  const r = readiness(s);
  const rows = r.checks
    .map((c) => `<li class="${c.ok ? '' : 'is-todo'}">
      <span class="aready-mark">${c.ok ? icon('check', 'icon-xs') : '<span class="aready-ring"></span>'}</span>
      ${c.ok ? `<span class="aready-name">${esc(c.name)}</span>` : `<button class="aready-name aready-go" data-go="${c.go}">${esc(c.name)}</button>`}
      <span class="aready-val">${esc(c.ok ? c.val : c.todo)}</span>
    </li>`)
    .join('');
  const fact = (ic, name, val) => `<li class="aready-fact">
    <span class="aready-mark">${icon(ic, 'icon-xs')}</span>
    <span class="aready-name">${esc(name)}</span>
    <span class="aready-val">${val}</span>
  </li>`;
  const untitled = untitledChapters(s);
  const chapters = hasChapters(s)
    ? esc(t('admin.ready.chaptersVal', { chapters: i18n.tp('card.chapters', s.chapters.length), free: freeChapters(s) })) + (untitled ? ` · ${esc(i18n.tp('admin.ready.chaptersTodo', untitled))}` : '')
    : esc(t('admin.ready.chaptersOne'));
  const facts = fact('pages', t('admin.ready.chapters'), chapters)
    + fact(completionOf(s) === 'complete' ? 'seal' : 'clock', t('admin.ready.completion'), esc(t('status.' + completionOf(s))))
    + fact('ribbon', t('admin.ready.paywall'), freeHint(s));
  return `<section class="aready" aria-label="${esc(t('admin.ready'))}">
    <div class="aready-head">
      <h2>${esc(t('admin.ready'))}</h2>
      <span class="aready-gauge">${dotsHtml(r.checks.map((c) => (c.ok ? 'on' : 'gap')))}<b>${esc(t('admin.ready.count', { done: r.done, total: r.total }))}</b></span>
    </div>
    <ul class="aready-list">${rows}${facts}</ul>
    ${r.done === r.total ? `<p class="aready-done">${icon('check', 'icon-s')}${esc(t('admin.ready.allDone'))}</p>` : ''}
  </section>`;
}

/* ---------------- details ---------------- */

function coverBlock(s) {
  return `<div class="afield span-2">
    <span class="afield-label">${esc(t('admin.f.cover'))}</span>
    <div class="acover-row">
      <span class="acover-thumb" data-drop="cover">${coverThumb(s)}</span>
      <div class="acover-side">
        <div class="acover-actions">
          <button type="button" class="abtn abtn-small" data-act="pick" data-pick="cover">${icon('upload', 'icon-s')}${esc(t('admin.f.coverPick'))}</button>
          ${s.cover ? `<button type="button" class="abtn abtn-small abtn-ghost" data-act="cover-remove">${esc(t('admin.f.coverRemove'))}</button>` : ''}
          <input type="file" accept="image/*" data-upload="cover" hidden>
        </div>
        <div class="afield">
          <span class="afield-label" id="accent-label">${esc(t('admin.f.accent'))}</span>
          <div class="aswatches" role="group" aria-labelledby="accent-label">
            ${ACCENTS.map((c) => `<button type="button" class="aswatch${c === s.accent ? ' is-on' : ''}" data-accent="${c}" style="--c:${c}" aria-label="${c}" aria-pressed="${c === s.accent}"></button>`).join('')}
            <span class="aswatch-custom" style="background:${esc(s.accent || '#c4583a')}"><input type="color" data-field="accent" value="${esc(s.accent || '#c4583a')}" aria-label="${esc(t('admin.f.accent'))}"></span>
          </div>
        </div>
        <span class="afield-hint">${esc(s.cover ? t('admin.imageDrop') : t('admin.ready.coverTodo'))}</span>
      </div>
    </div>
  </div>`;
}

/** Whether buying the whole story is the better deal, said as a fact, not a promise. */
function bundleHint(s) {
  const sum = chaptersSum(s);
  const whole = Math.max(0, Number(s.price) || 0);
  if (!sum) return esc(t('admin.f.freeAll'));
  const cmp = whole < sum ? t('admin.f.bundleCheaper') : whole > sum ? t('admin.f.bundleDearer') : '';
  return `${esc(t('admin.f.bundle', { price: priceText(t, whole), sum: priceText(t, sum) }))} ${cmp ? `<b>${esc(cmp)}</b>` : ''}`;
}

function detailsTab(s) {
  const price = `${icon('coin', 'icon-s')}`;
  return `${readyCard(s)}
  <section class="asection">
    <h2>${esc(t('admin.sectionCard'))}</h2>
    <div class="aform">
      ${field(t('admin.f.title'), `<input data-field="title" value="${esc(s.title)}" maxlength="120" required>`, '', 'span-2')}
      ${field(t('admin.f.author'), `<input data-field="author" value="${esc(s.author || '')}" maxlength="80" placeholder="${esc(t('admin.ready.authorTodo'))}">`)}
      ${field(t('admin.f.slug'), `<input data-field="slug" value="${esc(s.slug)}" maxlength="60" spellcheck="false" autocapitalize="off" pattern="[a-z0-9\\-]+">`, esc(t('admin.f.slugHint', { slug: s.slug })), 'amono')}
      ${field(t('admin.f.description'), `<textarea data-field="description" rows="4" maxlength="600" placeholder="${esc(t('admin.ready.descriptionTodo'))}">${esc(s.description || '')}</textarea>`, '', 'span-2')}
      ${coverBlock(s)}
      ${field(t('admin.f.tags'), `<input data-field="tags" value="${esc((s.tags || []).join(', '))}">`, esc(t('admin.f.tagsHint')), 'span-2')}
    </div>
  </section>
  <section class="asection">
    <h2>${esc(t('admin.sectionShelf'))}</h2>
    <div class="aform">
      ${selField(t('admin.f.lang'), 'lang', LANGS, s.lang, 'langname.')}
      ${selField(t('admin.f.genre'), 'genre', GENRES, s.genre, 'genre.')}
      ${selField(t('admin.f.type'), 'type', TYPES, TYPES.includes(s.type) ? s.type : 'story', 'type.')}
      ${selField(t('admin.f.completion'), 'completion', COMPLETIONS, completionOf(s), 'status.', { hint: esc(t('admin.f.completionHint')) })}
      ${unitField(t('admin.f.order'), 'order', Number(s.order) || 0, '', { min: -999 })}
      <div class="afield span-2">
        <span class="afield-label" id="featured-label">${esc(t('admin.f.featured'))}</span>
        <label class="aswitch"><input type="checkbox" data-field="featured" aria-labelledby="featured-label"${s.featured ? ' checked' : ''}><span class="aswitch-track"></span><span>${esc(t('admin.f.featuredOn'))}</span></label>
        <span class="afield-hint">${esc(t('admin.f.featuredHint'))}</span>
      </div>
    </div>
  </section>
  <section class="asection">
    <h2>${esc(t('admin.sectionMoney'))}</h2>
    <div class="aform">
      ${unitField(t('admin.f.price'), 'price', Number(s.price) || 0, price, { hint: esc(t('admin.f.priceHint')) })}
      ${hasChapters(s)
        ? `${unitField(t('admin.f.chapterPrice'), 'chapterPrice', chapterPriceOf(s), price)}
           ${unitField(t('admin.f.freeChapters'), 'freeChapters', freeChapters(s), esc(i18n.tp('card.chapters', freeChapters(s)).replace(/^\d+\s*/, '')), { max: s.chapters.length, hint: esc(t('admin.f.freeChaptersHint')), cls: 'span-2' })}
           <p class="abundle span-2" data-bundle>${bundleHint(s)}</p>`
        : unitField(t('admin.f.freeUntil'), 'freeUntil', freePages(s), esc(i18n.tp('unit.pages', freePages(s))), { max: pageCount(s), hint: `<span data-freehint>${freeHint(s)}</span>`, cls: 'span-2' })}
    </div>
  </section>`;
}

/* ---------------- pages ---------------- */

/** The pages of one chapter. `data-page` counts inside that chapter. */
function pageList(s, ch) {
  const flat = !hasChapters(s);
  return ch.pages
    .map((p, i) => {
      const empty = isEmptyPage(p);
      const locked = i >= ch.freeUntil;
      // In a flat story the paid part starts in the middle of the one chapter, so the
      // ribbon marks the page it starts on. Chapters carry that state on the chapter itself.
      const ribbon = flat && isPaidStory(s) && i === ch.freeUntil
        ? `<li class="aribbon" aria-label="${esc(t('admin.paywallHere'))}">${icon('ribbon', 'icon-s')}<span>${esc(t('admin.paywallHere'))}</span></li>` : '';
      const text = empty ? t('admin.pageEmptyShort') : excerpt(p.text, 70) || t('admin.image');
      return `${ribbon}<li><button class="apage${i === state.pageIdx ? ' is-on' : ''}${locked ? ' is-paid' : ''}${empty ? ' is-empty' : ''}" data-page="${i}" draggable="true">
        <span class="apage-no">${ch.first + i + 1}</span>
        <span class="apage-text">${esc(text)}</span>
        <span class="apage-end">
          ${p.image ? `<img class="apage-img" src="${BLANK}" data-media="${esc(p.image)}" alt="">` : ''}
          ${locked ? icon('lock', 'apage-lock') : ''}
        </span>
      </button></li>`;
    })
    .join('');
}

/** The chapter rail: every chapter, with the pages of the open one nested under it. */
function chapterRail(s) {
  const chs = chapterList(s);
  const sel = clampCh(s);
  const flat = !hasChapters(s);
  const rows = chs.map((ch, ci) => {
    const on = ci === sel;
    return `<li class="achapter${on ? ' is-on' : ''}${ch.free ? '' : ' is-paid'}">
      <button class="ach" data-chapter="${ci}" aria-expanded="${on}">
        <span class="ach-n">${flat ? icon('pages', 'icon-s') : ch.number}</span>
        <span class="ach-text">
          <span class="ach-title">${esc(flat ? t('admin.ch.one') : chapterName(ch))}</span>
          <span class="ach-meta">${esc(t('pages', { n: ch.pageCount }))}${flat ? '' : `<span class="dot" aria-hidden="true"></span>${esc(ch.free ? t('admin.ch.free') : t('admin.ch.paid'))}`}</span>
        </span>
        ${ch.free ? '' : icon('lock', 'apage-lock')}
      </button>
      ${on ? `<ol class="apl" id="apl">${pageList(s, ch)}</ol>
        <button class="abtn abtn-small abtn-wide" data-act="page-add">${icon('plus', 'icon-s')}${esc(flat ? t('admin.pageAdd') : t('admin.ch.addPage'))}</button>` : ''}
    </li>`;
  }).join('');
  return `<ol class="achl">${rows}</ol>`;
}

/** The open chapter's own settings: its title, whether it is free, and its price. */
function chapterCard(s) {
  const raw = rawChapter(s);
  if (!raw) return '';
  const ch = curChapter(s);
  const i = clampCh(s);
  const n = s.chapters.length;
  return `<section class="achead">
    <div class="achead-top">
      <h3>${esc(t('chapter.n', { n: ch.number }))}</h3>
      <div class="ape-tools">
        <button class="aicon" data-act="ch-up" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('admin.pageUp'))}" title="${esc(t('admin.pageUp'))}">${icon('up', 'icon-s')}</button>
        <button class="aicon" data-act="ch-down" ${i === n - 1 ? 'disabled' : ''} aria-label="${esc(t('admin.pageDown'))}" title="${esc(t('admin.pageDown'))}">${icon('down', 'icon-s')}</button>
        <button class="aicon aicon-danger" data-act="ch-delete" ${n === 1 ? 'disabled' : ''} aria-label="${esc(t('admin.ch.delete'))}" title="${esc(t('admin.ch.delete'))}">${icon('trash', 'icon-s')}</button>
      </div>
    </div>
    <div class="aform">
      ${field(t('admin.ch.title'), `<input data-chfield="title" value="${esc(raw.title || '')}" maxlength="120" placeholder="${esc(t('admin.ch.titlePlaceholder'))}">`, '', 'span-2')}
      <div class="afield">
        <span class="afield-label" id="chfree-label">${esc(t('admin.ch.access'))}</span>
        <label class="aswitch"><input type="checkbox" data-chfield="free" aria-labelledby="chfree-label"${ch.free ? ' checked' : ''}><span class="aswitch-track"></span><span>${esc(ch.free ? t('admin.ch.free') : t('admin.ch.paid'))}</span></label>
      </div>
      ${ch.free ? '<div class="afield"></div>' : unitField(t('admin.ch.price'), 'chprice', ch.price, icon('coin', 'icon-s'), { min: 0 })}
    </div>
  </section>`;
}

function pagesTab(s) {
  const ch = curChapter(s);
  const pages = curPages(s);
  const i = state.pageIdx;
  const n = pages.length;
  const empties = emptyPages(s);
  const flat = !hasChapters(s);
  const p = pages[i];
  const chs = chapterList(s);
  return `<div class="apages">
    <div class="apages-list">
      ${chapterRail(s)}
      <button class="abtn abtn-wide" data-act="${flat ? 'ch-split' : 'ch-add'}">${icon('plus', 'icon-s')}${esc(flat ? t('admin.ch.split') : t('admin.ch.add'))}</button>
      ${flat ? `<p class="afield-hint">${esc(t('admin.ch.oneHint'))}</p>` : ''}
      ${empties.length ? `<p class="aempties">${icon('flag', 'icon-xs')}<span>${esc(i18n.tp('admin.emptyPages', empties.length))}</span><button class="alink" data-act="go-empty">${esc(t('admin.emptyPagesGo'))}</button></p>` : ''}
    </div>
    <div class="apage-editor">
      ${chapterCard(s)}
      ${!p ? `<p class="aempties">${icon('flag', 'icon-xs')}<span>${esc(t('admin.ch.empty'))}</span></p>` : `
      <div class="ape-head">
        <h3>${esc(t('admin.page', { n: ch.first + i + 1 }))}</h3>
        <div class="ape-tools">
          <button class="aicon" data-act="page-up" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('admin.pageUp'))}" title="${esc(t('admin.pageUp'))}">${icon('up', 'icon-s')}</button>
          <button class="aicon" data-act="page-down" ${i === n - 1 ? 'disabled' : ''} aria-label="${esc(t('admin.pageDown'))}" title="${esc(t('admin.pageDown'))}">${icon('down', 'icon-s')}</button>
          <button class="aicon" data-act="page-insert" aria-label="${esc(t('admin.pageInsert'))}" title="${esc(t('admin.pageInsert'))}">${icon('plus', 'icon-s')}</button>
          <button class="aicon aicon-danger" data-act="page-delete" ${n === 1 && flat ? 'disabled' : ''} aria-label="${esc(t('admin.pageDelete'))}" title="${esc(t('admin.pageDelete'))}">${icon('trash', 'icon-s')}</button>
        </div>
      </div>
      <div class="afmt" role="toolbar" aria-label="${esc(t('admin.text'))}">
        <button data-fmt="bold" title="${esc(t('admin.bold'))}"><b>Ж</b><span class="sr-only">${esc(t('admin.bold'))}</span></button>
        <button data-fmt="italic" title="${esc(t('admin.italic'))}"><i>К</i><span class="sr-only">${esc(t('admin.italic'))}</span></button>
        <button data-fmt="dialogue" title="${esc(t('admin.dialogue'))}">— ${esc(t('admin.dialogue'))}</button>
        <button data-fmt="break">${esc(t('admin.sceneBreak'))}</button>
        <span class="afmt-count" data-words>${esc(t('admin.words', { n: wordCount(p.text) }))}</span>
      </div>
      <label class="sr-only" for="ptext">${esc(t('admin.text'))}</label>
      <textarea id="ptext" class="ptext" data-pfield="text" lang="${esc(s.lang)}" spellcheck="true" placeholder="${esc(t('admin.textHelp'))}">${esc(p.text)}</textarea>
      <p class="afield-hint">${esc(t('admin.textHelp'))}</p>
      <div class="aimage">
        <span class="afield-label">${esc(t('admin.image'))}</span>
        <div class="adrop${p.image ? '' : ' adrop-empty'}" data-drop="page">
          ${p.image ? `<img class="aimage-thumb" src="${BLANK}" data-media="${esc(p.image)}" alt="">` : `<span class="adrop-art">${icon('image')}</span>`}
          <div class="adrop-text">
            <div class="aimage-actions">
              <button type="button" class="abtn abtn-small" data-act="pick" data-pick="page">${icon('upload', 'icon-s')}${esc(p.image ? t('admin.imageReplace') : t('admin.imagePick'))}</button>
              ${p.image ? `<button type="button" class="abtn abtn-small abtn-ghost" data-act="image-remove">${esc(t('admin.imageRemove'))}</button>` : ''}
              <input type="file" accept="image/*" data-upload="page" hidden>
            </div>
            <span class="adrop-hint">${esc(t('admin.imageDrop'))}</span>
          </div>
        </div>
        ${p.image ? field(t('admin.imageAlt'), `<input data-pfield="alt" value="${esc(p.alt || '')}" maxlength="200">`) : ''}
      </div>
      <div class="apaywall-set">
        ${flat
          ? (isPaidStory(s) && i === freePages(s)
            ? `<p class="apaywall-on">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallHere'))}</p>`
            : `<button class="abtn abtn-small" data-act="paywall-here">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallSet'))}</button>`)
          : chs.length > 1
            ? `<label class="amove"><span class="afield-label">${esc(t('admin.ch.moveTo'))}</span>
                <span class="asel"><select data-act="move-page">
                  ${chs.map((c, ci) => `<option value="${ci}"${ci === clampCh(s) ? ' selected' : ''}>${esc(t('chapter.n', { n: c.number }))}${c.title.trim() ? ' · ' + esc(c.title.trim()) : ''}</option>`).join('')}
                </select>${icon('chevron', 'icon-s')}</span>
              </label>`
            : ''}
      </div>`}
    </div>
  </div>`;
}

/* ---------------- the empty workshop ---------------- */

function shelfArt() {
  return `<svg class="aempty-art" viewBox="0 0 320 150" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-linecap="round">
      <path d="M20 118h280" stroke-width="3"/>
      <path d="M40 118v16M280 118v16" stroke-width="3"/>
      <rect x="62" y="44" width="34" height="74" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
      <rect x="104" y="58" width="30" height="60" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
      <rect x="142" y="36" width="36" height="82" rx="3" stroke-width="2" stroke-dasharray="5 6"/>
    </g>
    <svg class="aempty-lark" x="206" y="52" width="66" height="66" viewBox="0 0 32 32"><use href="../assets/icons.svg#mark"/></svg>
  </svg>`;
}

function firstRun() {
  return `<div class="aempty">
    ${shelfArt()}
    <h2>${esc(t('admin.firstTitle'))}</h2>
    <p>${esc(t('admin.firstBody'))}</p>
    <div class="aempty-acts">
      <button class="abtn abtn-solid" data-act="new">${icon('plus', 'icon-s')}${esc(t('admin.new'))}</button>
    </div>
  </div>`;
}

function editorView() {
  const s = current();
  if (!s) return firstRun();
  const pages = curPages(s) || [];
  if (state.pageIdx >= pages.length) state.pageIdx = Math.max(0, pages.length - 1);
  return `<button class="abtn abtn-ghost abtn-small aback" data-act="to-list">${icon('back', 'icon-s')}${esc(t('admin.back'))}</button>
    <div class="ahead">
      <div class="ahead-title">
        <h1>${esc(s.title || '—')}</h1>
        <span class="asaved" data-saved>${esc(t('admin.saved'))}</span>
      </div>
      <div class="ahead-actions">
        <div class="aseg" role="radiogroup" aria-label="${esc(t('admin.f.status'))}">
          ${['draft', 'published'].map((st) => `<label><input type="radio" name="status" value="${st}"${s.status === st ? ' checked' : ''}><span>${esc(t('admin.status.' + st))}</span></label>`).join('')}
        </div>
        <button class="abtn abtn-ghost" data-act="duplicate">${icon('copy', 'icon-s')}<span class="abtn-label">${esc(t('admin.duplicate'))}</span></button>
        <button class="abtn abtn-ghost abtn-danger" data-act="delete">${icon('trash', 'icon-s')}<span class="abtn-label">${esc(t('admin.delete'))}</span></button>
      </div>
    </div>
    <div id="aproblems">${problemsBox(s)}</div>
    <div class="atabs" role="tablist">
      <button role="tab" aria-selected="${state.tab === 'details'}" data-tab="details">${esc(t('admin.tab.details'))}</button>
      <button role="tab" aria-selected="${state.tab === 'pages'}" data-tab="pages">${esc(hasChapters(s) ? t('admin.tab.chapters') : t('admin.tab.pages'))} <span class="atab-count">${hasChapters(s) ? s.chapters.length : pageCount(s)}</span></button>
    </div>
    <div class="atab-body" role="tabpanel">${state.tab === 'details' ? detailsTab(s) : pagesTab(s)}</div>`;
}

function rerenderMain() {
  const main = root.querySelector('#amain');
  if (!main) return render();
  main.innerHTML = mainView();
  fillImages(main);
  if (state.view === 'edit') bindEditor();
  else if (state.view === 'collections') bindCollections();
  else bindPublish();
}

function afterChange(s, { sidebar = true, problems = true, preview = true } = {}) {
  touch(s);
  if (sidebar) refreshSidebar();
  if (problems) {
    const box = root.querySelector('#aproblems');
    if (box) box.innerHTML = problemsBox(s);
    const h = root.querySelector('.ahead-title h1');
    if (h) h.textContent = s.title || '—';
  }
  if (preview) schedulePreview();
}

function wrapSelection(ta, before, after = before) {
  const { selectionStart: a, selectionEnd: b, value } = ta;
  const sel = value.slice(a, b) || '…';
  ta.setRangeText(before + sel + after, a, b, 'select');
  ta.setSelectionRange(a + before.length, a + before.length + sel.length);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

function insertLine(ta, text) {
  const { selectionStart: a, value } = ta;
  const lineStart = value.lastIndexOf('\n', a - 1) + 1;
  const prefix = a > lineStart ? '\n' : '';
  ta.setRangeText(prefix + text, a, a, 'end');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

/** One path for a picked file and for a dropped one. */
async function takeImage(s, where, file) {
  if (!file || !/^image\//.test(file.type)) return;
  toast(t('admin.imageWorking'));
  try {
    const { bytes, ext } = await compressImage(file);
    const path = mediaName(ext);
    await db.media.put(path, bytes);
    if (where === 'cover') s.cover = path;
    else curPages(s)[state.pageIdx].image = path;
    afterChange(s);
    rerenderMain();
  } catch (err) {
    console.error(err);
    toast(t('admin.imageFailed'));
  }
}

/** The readiness list sends you to the field that is still empty. */
function goTo(what) {
  const s = current();
  if (!s) return;
  const smooth = prefersReducedMotion() ? 'auto' : 'smooth';
  if (what === 'pages') {
    const empties = emptyPages(s);
    state.tab = 'pages';
    if (empties.length) { state.chIdx = empties[0].ci; state.pageIdx = empties[0].pi; }
    rerenderMain();
    schedulePreview();
    root.querySelector('#ptext')?.focus();
    return;
  }
  if (state.tab !== 'details') { state.tab = 'details'; rerenderMain(); schedulePreview(); }
  if (what === 'status') { root.querySelector('.aseg input[value=published]')?.focus(); return; }
  if (what === 'cover') {
    const row = root.querySelector('.acover-row');
    row?.scrollIntoView({ block: 'center', behavior: smooth });
    row?.querySelector('[data-pick=cover]')?.focus();
    return;
  }
  const el = root.querySelector(`[data-field=${what}]`);
  el?.scrollIntoView({ block: 'center', behavior: smooth });
  el?.focus();
}

/** Drag a page row onto another to reorder; the arrow buttons do the same thing. */
function bindPageDrag(main, s) {
  const list = main.querySelector('#apl');
  if (!list) return;
  let from = -1;
  list.addEventListener('dragstart', (e) => {
    const row = e.target.closest('[data-page]');
    if (!row) return;
    from = Number(row.dataset.page);
    row.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(from));
  });
  list.addEventListener('dragover', (e) => {
    const row = e.target.closest('[data-page]');
    if (from < 0 || !row) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    for (const x of list.querySelectorAll('.is-over')) x.classList.remove('is-over');
    row.classList.add('is-over');
  });
  list.addEventListener('drop', (e) => {
    const row = e.target.closest('[data-page]');
    if (from < 0 || !row) return;
    e.preventDefault();
    const to = Number(row.dataset.page);
    if (to !== from) {
      const pages = curPages(s);
      const [page] = pages.splice(from, 1);
      pages.splice(to, 0, page);
      state.pageIdx = to;
      afterChange(s);
      rerenderMain();
    }
    from = -1;
  });
  list.addEventListener('dragend', () => {
    from = -1;
    for (const x of list.querySelectorAll('.is-dragging, .is-over')) x.classList.remove('is-dragging', 'is-over');
  });
}

/** Dropping a picture on the cover or on the page's image slot. */
function bindDrops(main, s) {
  for (const zone of main.querySelectorAll('[data-drop]')) {
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('is-over');
      takeImage(s, zone.dataset.drop, e.dataTransfer?.files?.[0]);
    });
  }
}

function bindEditor() {
  const s = current();
  const main = root.querySelector('#amain');
  if (!s || !main) return;

  main.oninput = (e) => {
    const f = e.target.dataset.field;
    const pf = e.target.dataset.pfield;
    if (f) {
      let v = e.target.value;
      if (f === 'tags') v = v.split(',').map((x) => x.trim()).filter(Boolean);
      if (f === 'featured') v = e.target.checked;
      if (['price', 'freeUntil', 'order', 'chapterPrice', 'freeChapters'].includes(f)) v = v === '' ? 0 : Math.max(f === 'order' ? -999 : 0, Math.floor(Number(v)));
      if (f === 'slug') { v = v.toLowerCase().replace(/[^a-z0-9-]/g, '-'); s.slugAuto = false; }
      // Chapter money is set on the story and written through to every chapter.
      if (f === 'freeChapters' || f === 'chapterPrice') {
        if (f === 'chapterPrice') s.chapterPrice = v;
        applyFreeChapters(s, f === 'freeChapters' ? Math.min(Math.max(0, v), s.chapters.length) : freeChapters(s));
        afterChange(s);
        const b = main.querySelector('[data-bundle]');
        if (b) b.innerHTML = bundleHint(s);
        refreshRail();
        return;
      }
      s[f] = v;
      if (f === 'price' && hasChapters(s)) {
        const b = main.querySelector('[data-bundle]');
        if (b) b.innerHTML = bundleHint(s);
      }
      if (f === 'title' && s.slugAuto) {
        s.slug = uniqueSlug(slugify(v), s.id);
        const slugInput = main.querySelector('[data-field=slug]');
        if (slugInput) slugInput.value = s.slug;
      }
      if (f === 'price' || f === 'freeUntil') {
        const h = main.querySelector('[data-freehint]');
        if (h) h.innerHTML = freeHint(s);
      }
      if (f === 'accent') {
        const sw = main.querySelector('.aswatch-custom');
        if (sw) sw.style.background = v;
      }
      afterChange(s);
    }
    const cf = e.target.dataset.chfield;
    if (cf === 'title') {
      const raw = rawChapter(s);
      if (raw) raw.title = e.target.value;
      const row = main.querySelector(`[data-chapter="${clampCh(s)}"] .ach-title`);
      if (row) row.textContent = String(e.target.value).trim() || t('chapter.untitled');
      afterChange(s);
    }
    if (e.target.dataset.field === 'chprice') {
      const raw = rawChapter(s);
      if (raw) { raw.price = Math.max(0, Math.floor(Number(e.target.value) || 0)); raw.free = raw.price === 0; }
      afterChange(s);
      refreshRail();
    }
    if (pf) {
      const p = curPages(s)[state.pageIdx];
      p[pf] = e.target.value;
      if (pf === 'text') {
        const w = main.querySelector('[data-words]');
        if (w) w.textContent = t('admin.words', { n: wordCount(p.text) });
        const item = main.querySelector(`[data-page="${state.pageIdx}"] .apage-text`);
        if (item) item.textContent = excerpt(p.text, 70) || t('admin.pageEmpty');
      }
      afterChange(s, { sidebar: false });
    }
  };

  main.onchange = async (e) => {
    if (e.target.name === 'status') {
      s.status = e.target.value;
      afterChange(s);
      return;
    }
    if (e.target.dataset.field === 'accent') { rerenderMain(); return; }
    if (e.target.dataset.field === 'lang' || e.target.dataset.field === 'genre' || e.target.dataset.field === 'completion') { refreshSidebar(); return; }
    if (e.target.dataset.chfield === 'free') {
      const raw = rawChapter(s);
      if (raw) {
        raw.free = e.target.checked;
        raw.price = e.target.checked ? 0 : (chapterPriceOf(s) || Math.max(1, Number(s.price) || 1));
      }
      afterChange(s);
      rerenderMain();
      return;
    }
    // No rerender here on purpose: a number field commits on blur, and rebuilding the
    // editor at that moment would swallow the very click that blurred it.
    if (['chprice', 'freeChapters', 'chapterPrice'].includes(e.target.dataset.field)) { refreshRail(); return; }
    // Moving the open page into another chapter.
    if (e.target.dataset.act === 'move-page') {
      const to = Number(e.target.value);
      const from = clampCh(s);
      if (to === from || !hasChapters(s)) return;
      const [page] = pagesArray(s, from).splice(state.pageIdx, 1);
      pagesArray(s, to).push(page);
      state.chIdx = to;
      state.pageIdx = Math.max(0, pagesArray(s, to).length - 1);
      afterChange(s);
      rerenderMain();
      toast(t('admin.ch.moved', { n: to + 1 }));
      return;
    }
    const up = e.target.dataset.upload;
    if (up && e.target.files?.[0]) await takeImage(s, up, e.target.files[0]);
  };

  bindPageDrag(main, s);
  bindDrops(main, s);

  main.onclick = (e) => {
    const go = e.target.closest('[data-go]');
    if (go) return goTo(go.dataset.go);
    const tab = e.target.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; state.previewPaywall = false; rerenderMain(); schedulePreview(); return; }
    const pg = e.target.closest('[data-page]');
    if (pg) { state.pageIdx = Number(pg.dataset.page); state.previewPaywall = false; rerenderMain(); schedulePreview(); return; }
    const chSel = e.target.closest('[data-chapter]');
    if (chSel) { state.chIdx = Number(chSel.dataset.chapter); state.pageIdx = 0; state.previewPaywall = false; rerenderMain(); schedulePreview(); return; }
    const acc = e.target.closest('[data-accent]');
    if (acc) { s.accent = acc.dataset.accent; afterChange(s); rerenderMain(); return; }
    const fmt = e.target.closest('[data-fmt]');
    if (fmt) {
      const ta = main.querySelector('#ptext');
      if (fmt.dataset.fmt === 'bold') wrapSelection(ta, '**');
      if (fmt.dataset.fmt === 'italic') wrapSelection(ta, '*');
      if (fmt.dataset.fmt === 'dialogue') insertLine(ta, '— ');
      if (fmt.dataset.fmt === 'break') insertLine(ta, '\n* * *\n\n');
      return;
    }
    const actEl = e.target.closest('[data-act]');
    const act = actEl?.dataset.act;
    if (!act) return;
    if (act === 'pick') { main.querySelector(`input[data-upload="${actEl.dataset.pick}"]`)?.click(); return; }
    if (act === 'go-empty') return goTo('pages');
    const i = state.pageIdx;
    const pages = curPages(s) || [];
    const move = (from, to) => {
      const [p] = pages.splice(from, 1);
      pages.splice(to, 0, p);
      state.pageIdx = to;
    };
    switch (act) {
      case 'page-add': pages.push({ id: newId(), text: '', image: '', alt: '' }); state.pageIdx = pages.length - 1; break;
      case 'page-insert': pages.splice(i + 1, 0, { id: newId(), text: '', image: '', alt: '' }); state.pageIdx = i + 1; break;
      case 'page-up': if (i > 0) move(i, i - 1); break;
      case 'page-down': if (i < pages.length - 1) move(i, i + 1); break;
      case 'page-delete':
        if ((pages.length === 1 && !hasChapters(s)) || !confirm(t('admin.pageDeleteConfirm', { n: curChapter(s).first + i + 1 }))) return;
        pages.splice(i, 1);
        state.pageIdx = Math.max(0, i - 1);
        if (!hasChapters(s) && s.freeUntil > pages.length) s.freeUntil = pages.length;
        break;
      case 'paywall-here': s.freeUntil = i; break;
      case 'image-remove': pages[i].image = ''; pages[i].alt = ''; break;
      case 'cover-remove': s.cover = ''; break;
      case 'duplicate': return duplicateStory(s);
      case 'delete': return deleteStory(s);
      // Chapters: the first split keeps the paid boundary, then chapters are plain rows.
      case 'ch-split': {
        if (!confirm(t('admin.ch.splitConfirm'))) return;
        materialiseChapters(s);
        applyFreeChapters(s, freeChapters(s));
        break;
      }
      case 'ch-add': {
        const price = chapterPriceOf(s) || Math.max(1, Number(s.price) || 1);
        s.chapters.push({ id: newId(), title: '', free: false, price, pages: [{ id: newId(), text: '', image: '', alt: '' }] });
        s.chapterPrice = price;
        state.chIdx = s.chapters.length - 1;
        state.pageIdx = 0;
        break;
      }
      case 'ch-up':
      case 'ch-down': {
        const from = clampCh(s);
        const to = from + (act === 'ch-up' ? -1 : 1);
        if (!hasChapters(s) || to < 0 || to >= s.chapters.length) return;
        const [c] = s.chapters.splice(from, 1);
        s.chapters.splice(to, 0, c);
        state.chIdx = to;
        break;
      }
      case 'ch-delete': {
        const at = clampCh(s);
        if (!hasChapters(s) || s.chapters.length === 1 || !confirm(t('admin.ch.deleteConfirm', { n: at + 1 }))) return;
        s.chapters.splice(at, 1);
        state.chIdx = Math.max(0, at - 1);
        state.pageIdx = 0;
        break;
      }
      default: return;
    }
    afterChange(s);
    rerenderMain();
    if (['page-up', 'page-down', 'page-add', 'page-insert'].includes(act)) root.querySelector('#ptext')?.focus();
  };
}

function newStory() {
  const order = state.stories.reduce((m, s) => Math.max(m, s.order ?? 0), 0) + 1;
  const title = t('admin.new');
  const s = {
    id: newId(),
    title,
    slug: uniqueSlug(slugify(title), null),
    slugAuto: true,
    author: '',
    lang: LANGS.includes(i18n.lang) ? i18n.lang : 'ru',
    genre: 'romance',
    type: 'story',
    featured: false,
    tags: [],
    description: '',
    cover: '',
    accent: ACCENTS[state.stories.length % ACCENTS.length],
    completion: 'ongoing',
    price: 29,
    currency: 'coin',
    chapterPrice: 9,
    freeUntil: 1,
    status: 'draft',
    order,
    pages: [{ id: newId(), text: '', image: '', alt: '' }],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.stories.push(s);
  state.selectedId = s.id;
  state.tab = 'details';
  state.chIdx = 0;
  state.pageIdx = 0;
  state.view = 'edit';
  state.pane = 'edit';
  touch(s);
  render();
  root.querySelector('[data-field=title]')?.select();
}

function duplicateStory(src) {
  const s = structuredClone(src);
  s.id = newId();
  s.title = `${src.title} (${t('admin.duplicate').toLowerCase()})`;
  s.slug = uniqueSlug(`${src.slug}-2`, s.id);
  s.status = 'draft';
  s.createdAt = Date.now();
  if (Array.isArray(s.chapters)) s.chapters.forEach((c) => { c.id = newId(); c.pages.forEach((p) => { p.id = newId(); }); });
  else s.pages.forEach((p) => { p.id = newId(); });
  state.stories.push(s);
  state.selectedId = s.id;
  touch(s);
  render();
}

async function deleteStory(s) {
  if (!confirm(t('admin.deleteConfirm', { title: s.title }))) return;
  state.stories = state.stories.filter((x) => x.id !== s.id);
  await db.stories.delete(s.id);
  state.selectedId = state.stories[0]?.id || null;
  render();
}

/* ---------------- preview ---------------- */

function previewPane() {
  const s = current();
  return `<aside class="apreview" aria-label="${esc(t('admin.preview'))}">
    <div class="apreview-head">
      <h2>${esc(t('admin.preview'))}</h2>
      ${isPaidStory(s) ? `<button class="abtn abtn-small abtn-ghost" data-act="preview-toggle">${icon(state.previewPaywall ? 'eye' : 'ribbon', 'icon-s')}<span class="abtn-label">${esc(state.previewPaywall ? t('admin.previewPage') : t('admin.previewPaywall'))}</span></button>` : ''}
    </div>
    <div class="aphone"><iframe id="preview" title="${esc(t('admin.preview'))}" src="../index.html?preview=1"></iframe></div>
  </aside>`;
}

let previewReady = false;
let previewTimer;
function mountPreview() {
  previewReady = false;
}

function refreshPreviewHead() {
  const head = root.querySelector('.apreview-head');
  if (!head) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = previewPane();
  head.replaceWith(tmp.querySelector('.apreview-head'));
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'pagelark:preview-ready') return;
  previewReady = true;
  sendPreview();
});

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(sendPreview, 220);
}

async function sendPreview() {
  const s = current();
  const frame = root.querySelector('#preview');
  if (!s || !frame || !previewReady) return;
  const story = structuredClone(s);
  story.cover = await mediaUrl(story.cover);
  for (const c of story.chapters || [{ pages: story.pages || [] }]) {
    for (const p of c.pages || []) p.image = await mediaUrl(p.image);
  }
  frame.contentWindow.postMessage(
    {
      type: 'pagelark:preview',
      story,
      chapter: state.tab === 'pages' ? clampCh(s) : 0,
      page: state.tab === 'pages' ? state.pageIdx : 0,
      paywall: state.previewPaywall,
      lang: i18n.lang,
      theme: state.theme,
    },
    location.origin,
  );
}

/* ---------------- collections ---------------- */

/* A collection is a row on the home page: a name, an optional line under it, and
   the stories the owner chose, in the order they chose. Nothing about it is
   guessed — this is what replaces pretending to know what is popular. */

let colTimer;
const dirtyCols = new Set();
function touchCol(c) {
  dirtyCols.add(c.id);
  clearTimeout(colTimer);
  colTimer = setTimeout(flushCols, 350);
}
async function flushCols() {
  const ids = [...dirtyCols];
  dirtyCols.clear();
  const list = state.collections.filter((c) => ids.includes(c.id));
  if (list.length) await db.collections.putMany(list.map((c) => structuredClone(c)));
}

function newCollection() {
  const c = { id: newId(), title: t('admin.col.newName'), note: '', slugs: [], order: state.collections.length + 1 };
  state.collections.push(c);
  state.selectedCol = c.id;
  touchCol(c);
  rerenderMain();
  root.querySelector(`[data-col="${c.id}"] [data-colfield=title]`)?.select();
}

function colStoryRow(c, slug, i) {
  const s = state.stories.find((x) => x.slug === slug);
  const last = c.slugs.length - 1;
  if (!s) {
    return `<li class="acol-row is-gone"><span class="acol-cover"></span>
      <span class="acol-text"><span class="acol-title"><code>${esc(slug)}</code></span><span class="acol-meta">${esc(t('admin.col.drafts'))}</span></span>
      <span class="acol-tools"><button class="aicon aicon-danger" data-act="col-remove" data-slug="${esc(slug)}" aria-label="${esc(t('admin.col.remove'))}" title="${esc(t('admin.col.remove'))}">${icon('trash', 'icon-s')}</button></span></li>`;
  }
  return `<li class="acol-row">
    <span class="acol-cover">${coverThumb(s)}</span>
    <span class="acol-text">
      <span class="acol-title">${esc(s.title || '—')}</span>
      <span class="acol-meta"><span class="pill pill-${s.status}">${esc(t('admin.status.' + s.status))}</span><span>${esc(t('genre.' + s.genre))}</span></span>
    </span>
    <span class="acol-tools">
      <button class="aicon" data-act="col-up" data-slug="${esc(slug)}" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('admin.pageUp'))}" title="${esc(t('admin.pageUp'))}">${icon('up', 'icon-s')}</button>
      <button class="aicon" data-act="col-down" data-slug="${esc(slug)}" ${i === last ? 'disabled' : ''} aria-label="${esc(t('admin.pageDown'))}" title="${esc(t('admin.pageDown'))}">${icon('down', 'icon-s')}</button>
      <button class="aicon aicon-danger" data-act="col-remove" data-slug="${esc(slug)}" aria-label="${esc(t('admin.col.remove'))}" title="${esc(t('admin.col.remove'))}">${icon('trash', 'icon-s')}</button>
    </span>
  </li>`;
}

function collectionCard(c, i) {
  const rest = state.stories.filter((s) => !c.slugs.includes(s.slug));
  const last = state.collections.length - 1;
  return `<section class="acol" data-col="${esc(c.id)}">
    <div class="acol-top">
      <span class="acol-n">${i + 1}</span>
      <div class="aform acol-form">
        ${field(t('admin.col.name'), `<input data-colfield="title" value="${esc(c.title || '')}" maxlength="80">`, '', 'span-2')}
        ${field(t('admin.col.note'), `<input data-colfield="note" value="${esc(c.note || '')}" maxlength="120" placeholder="${esc(t('admin.col.notePlaceholder'))}">`, '', 'span-2')}
      </div>
      <div class="ape-tools">
        <button class="aicon" data-act="colset-up" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('admin.pageUp'))}" title="${esc(t('admin.pageUp'))}">${icon('up', 'icon-s')}</button>
        <button class="aicon" data-act="colset-down" ${i === last ? 'disabled' : ''} aria-label="${esc(t('admin.pageDown'))}" title="${esc(t('admin.pageDown'))}">${icon('down', 'icon-s')}</button>
        <button class="aicon aicon-danger" data-act="col-delete" aria-label="${esc(t('admin.col.delete'))}" title="${esc(t('admin.col.delete'))}">${icon('trash', 'icon-s')}</button>
      </div>
    </div>
    <h3 class="acol-h">${esc(t('admin.col.stories'))} <span class="atab-count">${c.slugs.length}</span></h3>
    ${c.slugs.length
      ? `<ol class="acol-list">${c.slugs.map((slug, k) => colStoryRow(c, slug, k)).join('')}</ol>`
      : `<p class="afield-hint">${esc(t('admin.col.emptyList'))}</p>`}
    ${state.stories.length
      ? rest.length
        ? `<label class="acol-add"><span class="sr-only">${esc(t('admin.col.pick'))}</span>
            <span class="asel"><select data-act="col-add">
              <option value="">${esc(t('admin.col.pick'))}</option>
              ${rest.map((s) => `<option value="${esc(s.slug)}">${esc(s.title || s.slug)}${s.status === 'draft' ? ' · ' + esc(t('admin.status.draft')) : ''}</option>`).join('')}
            </select>${icon('chevron', 'icon-s')}</span>
          </label>`
        : `<p class="afield-hint">${esc(t('admin.col.allPicked'))}</p>`
      : `<p class="afield-hint">${esc(t('admin.col.noStories'))}</p>`}
  </section>`;
}

function collectionsView() {
  return `<div class="acols">
    <div class="ahead">
      <div class="ahead-title"><h1>${esc(t('admin.col.title'))}</h1></div>
      <div class="ahead-actions"><button class="abtn abtn-solid" data-act="col-new">${icon('plus', 'icon-s')}${esc(t('admin.col.add'))}</button></div>
    </div>
    <p class="asecurity">${icon('grid', 'icon-s')}<span>${esc(t('admin.col.hint'))}</span></p>
    ${state.collections.length
      ? `<div class="acol-grid">${state.collections.map(collectionCard).join('')}</div>`
      : `<div class="aempty">${shelfArt()}<h2>${esc(t('admin.collections'))}</h2><p>${esc(t('admin.col.empty'))}</p>
          <div class="aempty-acts"><button class="abtn abtn-solid" data-act="col-new">${icon('plus', 'icon-s')}${esc(t('admin.col.add'))}</button></div></div>`}
  </div>`;
}

function bindCollections() {
  const main = root.querySelector('#amain');
  if (!main) return;
  const colOf = (el) => state.collections.find((c) => c.id === el.closest('[data-col]')?.dataset.col);

  main.oninput = (e) => {
    const f = e.target.dataset.colfield;
    if (!f) return;
    const c = colOf(e.target);
    if (!c) return;
    c[f] = e.target.value;
    touchCol(c);
  };

  main.onchange = (e) => {
    if (e.target.dataset.act !== 'col-add') return;
    const c = colOf(e.target);
    const slug = e.target.value;
    if (!c || !slug) return;
    if (!c.slugs.includes(slug)) c.slugs.push(slug);
    touchCol(c);
    rerenderMain();
  };

  main.onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'col-new') return newCollection();
    const c = colOf(btn);
    if (!c) return;
    const i = state.collections.indexOf(c);
    const slug = btn.dataset.slug;
    const at = c.slugs.indexOf(slug);
    if (act === 'col-remove') c.slugs.splice(at, 1);
    else if (act === 'col-up' || act === 'col-down') {
      const to = at + (act === 'col-up' ? -1 : 1);
      if (to < 0 || to >= c.slugs.length) return;
      c.slugs.splice(at, 1);
      c.slugs.splice(to, 0, slug);
    } else if (act === 'colset-up' || act === 'colset-down') {
      const to = i + (act === 'colset-up' ? -1 : 1);
      if (to < 0 || to >= state.collections.length) return;
      state.collections.splice(i, 1);
      state.collections.splice(to, 0, c);
      state.collections.forEach((x, k) => { x.order = k + 1; dirtyCols.add(x.id); });
      await flushCols();
      return rerenderMain();
    } else if (act === 'col-delete') {
      if (!confirm(t('admin.col.deleteConfirm', { title: c.title }))) return;
      state.collections.splice(i, 1);
      await db.collections.delete(c.id);
      return rerenderMain();
    } else return;
    touchCol(c);
    rerenderMain();
  };
}

/* ---------------- publish ---------------- */

/** The admin is served from the very repo it publishes to, so its own URL names owner and repo. */
function guessRepo() {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
  if (!m) return { owner: '', repo: '' };
  const owner = m[1];
  const seg = location.pathname.split('/').filter(Boolean);
  // A project site is /<repo>/admin/; a user site is /admin/, and its repo is the host itself.
  const repo = seg.length > 1 ? seg[0] : location.hostname;
  return { owner, repo };
}

function pubSettings() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem(LS_PUB) || '{}'); } catch { /* empty */ }
  const g = guessRepo();
  return { owner: v.owner || g.owner, repo: v.repo || g.repo, branch: v.branch || 'main', apiBase: v.apiBase || 'https://api.github.com', token: localStorage.getItem(LS_TOKEN) || '' };
}

const STEPS = ['ref', 'diff', 'blobs', 'tree', 'commit', 'update', 'done'];

/** Collections that will actually show: a name and at least one published story. */
function liveCollections() {
  const live = new Set(state.stories.filter((s) => s.status === 'published').map((s) => s.slug));
  return state.collections.filter((c) => String(c.title || '').trim() && (c.slugs || []).some((x) => live.has(x)));
}

function whichRow(s, url) {
  const paid = isPaidStory(s);
  const link = url ? `<a class="awhich-link" href="${esc(url)}#/s/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener">${esc(t('pub.openStory'))}${arrow()}</a>` : '<span></span>';
  return `<li>
    <span class="awhich-cover">${coverThumb(s)}</span>
    <span class="awhich-text">
      <span class="awhich-title">${esc(s.title)}</span>
      <span class="awhich-meta">
        ${dotsHtml(pageStates(s))}
        ${hasChapters(s) ? `<span>${esc(i18n.tp('card.chapters', s.chapters.length))}</span>` : ''}
        <span>${esc(t('pages', { n: pageCount(s) }))}</span>
        <span>${esc(paid ? t('card.free', { n: freePages(s) }) : t('card.allFree'))}</span>
      </span>
    </span>
    ${link}
  </li>`;
}

function publishView() {
  const cfg = pubSettings();
  const P = state.pub;
  const published = state.stories.filter((s) => s.status === 'published');
  const plan = P.plan;
  const planHtml = plan
    ? plan.changes.length || plan.deletions.length
      ? `<p class="apub-summary">${esc(t('pub.summary', { add: plan.changes.filter((c) => c.kind === 'add').length, update: plan.changes.filter((c) => c.kind === 'update').length, del: plan.deletions.length, same: plan.unchanged }))}</p>
         <ul class="adiff">${plan.changes.map((c) => `<li class="adiff-${c.kind}"><span class="adiff-kind">${esc(t('pub.kind.' + c.kind))}</span><code>${esc(c.path)}</code><span class="adiff-size">${(c.size / 1024).toFixed(1)} KB</span></li>`).join('')}
         ${plan.deletions.map((x) => `<li class="adiff-delete"><span class="adiff-kind">${esc(t('pub.kind.delete'))}</span><code>${esc(x)}</code><span></span></li>`).join('')}</ul>
         ${plan.missing?.length ? `<p class="awarn">${icon('flag', 'icon-s')}<span>${plan.missing.map((m) => esc(t('pub.missingMedia', { path: m }))).join('<br>')}</span></p>` : ''}`
      : `<p class="apub-summary">${esc(t('pub.nothing'))}</p>`
    : '';
  const stepsHtml = P.steps.length
    ? `<ol class="asteps">${STEPS.map((st) => {
        const found = P.steps.find((x) => x.step === st);
        const doneIdx = Math.max(...P.steps.map((x) => STEPS.indexOf(x.step)));
        const status = !found ? (STEPS.indexOf(st) < doneIdx ? 'done' : 'todo') : STEPS.indexOf(st) < doneIdx || st === 'done' ? 'done' : P.phase === 'error' ? 'error' : 'now';
        const label = st === 'blobs' && found ? t('pub.step.blobs', { done: found.done ?? 0, total: found.total ?? 0 }) : t('pub.step.' + st).replace(' {done} из {total}', '').replace(' {done} з {total}', '').replace(' {done} of {total}', '');
        return `<li class="astep astep-${status}">${status === 'done' ? icon('check', 'icon-s') : '<span class="astep-dot"></span>'}<span>${esc(label)}</span></li>`;
      }).join('')}</ol>
      ${(() => { const b = P.steps.find((x) => x.step === 'blobs'); return b && b.total ? `<div class="abar"><span style="width:${(100 * (b.done || 0)) / b.total}%"></span></div>` : ''; })()}`
    : '';
  const url = cfg.owner && cfg.repo ? pagesUrl(cfg.owner, cfg.repo) : '';
  const warnings = published
    .map((s) => ({ s, n: emptyPages(s).length }))
    .filter((x) => x.n)
    .map((x) => `<p class="awarn">${icon('flag', 'icon-s')}<span>${esc(t('pub.warnEmpty', { title: x.s.title, empty: i18n.tp('admin.emptyPages', x.n) }))}</span></p>`)
    .join('');
  return `<div class="apub">
    <div class="ahead"><div class="ahead-title"><h1>${esc(t('pub.title'))}</h1></div></div>
    <p class="asecurity">${icon('lock', 'icon-s')}<span>${esc(t('pub.security'))}</span></p>
    <form class="aform apub-form" id="pubform" autocomplete="off" novalidate>
      ${field(t('pub.owner'), `<input name="owner" value="${esc(cfg.owner)}" spellcheck="false" autocapitalize="off">`, '', 'amono')}
      ${field(t('pub.repo'), `<input name="repo" value="${esc(cfg.repo)}" spellcheck="false" autocapitalize="off">`, '', 'amono')}
      ${field(t('pub.branch'), `<input name="branch" value="${esc(cfg.branch)}" spellcheck="false" autocapitalize="off">`, '', 'amono')}
      ${field(t('pub.token'), `<input name="token" type="password" value="${esc(cfg.token)}" placeholder="github_pat_…" spellcheck="false" autocapitalize="off" autocomplete="off">`, `${esc(t('pub.tokenHint'))}${cfg.token ? ` <button type="button" class="alink" data-act="forget-token">${esc(t('pub.tokenForget'))}</button>` : ''}`, 'amono')}
      <details class="span-2 aadv"${cfg.apiBase !== 'https://api.github.com' ? ' open' : ''}><summary>${esc(t('pub.advanced'))}</summary>
        ${field(t('pub.api'), `<input name="apiBase" value="${esc(cfg.apiBase)}" spellcheck="false" autocapitalize="off">`, esc(t('pub.apiHint')), 'amono')}
      </details>
      <div class="span-2 apub-actions">
        <button type="submit" class="abtn" data-act="pub-check" ${P.phase === 'checking' || P.phase === 'publishing' ? 'disabled' : ''}>${icon('refresh', 'icon-s')}${esc(P.phase === 'checking' ? t('pub.checking') : t('pub.check'))}</button>
        <button type="button" class="abtn abtn-solid" data-act="pub-go" ${plan && (plan.changes.length || plan.deletions.length) && P.phase === 'planned' ? '' : 'disabled'}>${icon('send', 'icon-s')}${esc(P.phase === 'publishing' ? t('pub.publishing') : t('pub.go'))}</button>
      </div>
    </form>
    <section class="apub-which">
      <h2>${esc(t('pub.which'))}</h2>
      <p class="afield-hint">${esc(t('pub.whichHint'))}</p>
      <ul class="awhich">${published.map((x) => whichRow(x, P.result ? url : '')).join('') || `<li class="awhich-none">${esc(t('admin.empty'))}</li>`}</ul>
      ${liveCollections().length ? `<p class="afield-hint apub-cols">${icon('grid', 'icon-xs')}<span>${esc(i18n.tp('pub.collections', liveCollections().length))} ${liveCollections().map((c) => '«' + esc(c.title) + '»').join(', ')}</span></p>` : ''}
      ${warnings}
    </section>
    <section class="apub-result" aria-live="polite">
      ${P.error ? `<p class="aproblems">${icon('flag', 'icon-s')}<span>${esc(P.error)}</span></p>` : ''}
      ${planHtml}
      ${stepsHtml}
      ${P.result ? `<div class="adone">
        <h2>${icon('check', 'icon-s')}${esc(t('pub.doneTitle'))}</h2>
        <p>${esc(t('pub.done', { sha: P.result.commitSha.slice(0, 7) }))}</p>
        ${url ? `<div class="adone-acts"><a class="abtn abtn-solid" href="${esc(url)}" target="_blank" rel="noopener">${esc(t('pub.open'))}${arrow()}</a></div><span class="aurl">${esc(url)}</span>` : ''}
      </div>` : ''}
    </section>
  </div>`;
}

function readForm() {
  const f = new FormData(root.querySelector('#pubform'));
  const cfg = {
    owner: String(f.get('owner') || '').trim(),
    repo: String(f.get('repo') || '').trim(),
    branch: String(f.get('branch') || '').trim() || 'main',
    apiBase: String(f.get('apiBase') || '').trim() || 'https://api.github.com',
  };
  const token = String(f.get('token') || '').trim();
  localStorage.setItem(LS_PUB, JSON.stringify(cfg));
  if (token) localStorage.setItem(LS_TOKEN, token);
  return { ...cfg, token };
}

async function siteFiles() {
  return buildSiteFiles({
    stories: state.stories,
    collections: state.collections,
    siteTitle: 'Pagelark',
    getMedia: (path) => db.media.get(path),
  });
}

function blockedStories() {
  return state.stories.filter((s) => s.status === 'published' && validateStory(s, state.stories).length);
}

function pubError(e) {
  const code = errorCode(e);
  return t('pub.err.' + code, { error: e?.message || String(e) });
}

function bindPublish() {
  const form = root.querySelector('#pubform');
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    await flush();
    const cfg = readForm();
    state.pub = { phase: 'checking', plan: null, steps: [], result: null, error: '' };
    if (!cfg.owner || !cfg.repo || !cfg.token) { state.pub = { ...state.pub, phase: 'idle', error: t('pub.need') }; return rerenderMain(); }
    const blocked = blockedStories();
    if (blocked.length) { state.pub = { ...state.pub, phase: 'idle', error: t('pub.blocked', { titles: blocked.map((s) => s.title).join(', ') }) }; return rerenderMain(); }
    rerenderMain();
    try {
      const client = createGitHubClient({ ...cfg, fetchImpl: (...a) => fetch(...a) });
      const remote = await readRemote(client, cfg.branch);
      const { files, missing } = await siteFiles();
      const plan = await planChanges(files, remote.entries);
      plan.missing = missing;
      state.pub = { ...state.pub, phase: 'planned', plan };
    } catch (err) {
      state.pub = { ...state.pub, phase: 'idle', error: pubError(err) };
    }
    rerenderMain();
  };
  root.querySelector('[data-act=pub-go]')?.addEventListener('click', async () => {
    const cfg = readForm();
    if (!cfg.token) return;
    state.pub = { ...state.pub, phase: 'publishing', steps: [], result: null, error: '' };
    rerenderMain();
    try {
      const client = createGitHubClient({ ...cfg, fetchImpl: (...a) => fetch(...a) });
      const { files } = await siteFiles();
      const plan = state.pub.plan;
      const result = await publish({
        client,
        branch: cfg.branch,
        files,
        message: commitMessage(plan.changes, plan.deletions),
        onProgress: (p) => {
          const steps = state.pub.steps.filter((x) => x.step !== p.step);
          steps.push(p);
          state.pub.steps = steps;
          rerenderMain();
        },
      });
      state.pub = { ...state.pub, phase: 'done', result: result.nothing ? null : result, plan: result.nothing ? { changes: [], deletions: [], unchanged: result.unchanged } : state.pub.plan };
    } catch (err) {
      state.pub = { ...state.pub, phase: 'error', error: pubError(err) };
    }
    rerenderMain();
  });
  root.querySelector('[data-act=forget-token]')?.addEventListener('click', () => {
    localStorage.removeItem(LS_TOKEN);
    rerenderMain();
  });
}

/* ---------------- global actions ---------------- */

root.addEventListener('click', async (e) => {
  const sel = e.target.closest('[data-select]');
  if (sel) {
    await flush();
    state.selectedId = sel.dataset.select;
    state.view = 'edit';
    state.pane = 'edit';
    state.pageIdx = 0;
    state.previewPaywall = false;
    return render();
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'new') return newStory();
  if (act === 'to-list') { state.pane = 'list'; return render(); }
  if (act === 'preview-toggle') {
    state.previewPaywall = !state.previewPaywall;
    refreshPreviewHead();
    return sendPreview();
  }
  if (act === 'view-publish') {
    await flush();
    await flushCols();
    state.view = state.view === 'publish' ? 'edit' : 'publish';
    state.pane = 'edit';
    if (state.view === 'publish') state.pub = { phase: 'idle', plan: null, steps: [], result: null, error: '' };
    return render();
  }
  if (act === 'view-collections') {
    await flush();
    state.view = state.view === 'collections' ? 'edit' : 'collections';
    state.pane = 'edit';
    return render();
  }
  if (act === 'load-site') {
    const n = await loadFromSite();
    if (n) render();
  }
  if (act === 'export-json' || act === 'export-zip') {
    e.target.closest('details')?.removeAttribute('open');
    await flush();
    const media = new Map();
    for (const s of state.stories) for (const p of referencedMedia(s)) { const b = await db.media.get(p); if (b) media.set(p, b); }
    const stamp = new Date().toISOString().slice(0, 10);
    await flushCols();
    if (act === 'export-json') download(`pagelark-library-${stamp}.json`, exportJson(state.stories, media, state.collections), 'application/json');
    else download(`pagelark-library-${stamp}.zip`, exportZip(state.stories, media, state.collections), 'application/zip');
  }
});

root.addEventListener('change', async (e) => {
  if (e.target.name === 'alang') {
    i18n.lang = e.target.value;
    localStorage.setItem(LS_LANG, i18n.lang);
    document.documentElement.lang = i18n.lang;
    document.title = t('admin.title');
    return render();
  }
  if (e.target.name === 'atheme') {
    setTheme(e.target.value);
    saveView();
    return sendPreview();
  }
  if (e.target.name === 'apreview') {
    state.preview = e.target.checked;
    saveView();
    return render();
  }
  if (e.target.dataset.act === 'import' && e.target.files?.[0]) {
    e.target.closest('details')?.removeAttribute('open');
    if (!confirm(t('admin.importConfirm'))) return;
    try {
      const { stories, media, collections } = await importBackup(new Uint8Array(await e.target.files[0].arrayBuffer()));
      for (const [p, b] of media) { await db.media.put(p, b); objectUrls.delete(p); }
      for (const s of stories) {
        const existing = state.stories.find((x) => x.slug === s.slug);
        const story = { ...s, id: existing?.id || s.id || newId() };
        if (existing) Object.assign(existing, story); else state.stories.push(story);
        await db.stories.put(structuredClone(story));
      }
      for (const c of collections || []) {
        if (!c?.id) continue;
        const existing = state.collections.find((x) => x.id === c.id);
        const col = { id: c.id, title: c.title || '', note: c.note || '', slugs: [...(c.slugs || [])], order: c.order ?? state.collections.length };
        if (existing) Object.assign(existing, col);
        else state.collections.push(col);
        await db.collections.put(structuredClone(col));
      }
      state.stories.sort(byOrder);
      state.selectedId = state.selectedId || state.stories[0]?.id;
      toast(t('admin.importDone', { n: stories.length }));
      render();
    } catch (err) {
      console.error(err);
      toast(t('admin.importFailed'), 4000);
    }
  }
});

/* ---------------- boot ---------------- */

async function boot() {
  setTheme(state.theme);
  document.documentElement.lang = i18n.lang;
  document.title = t('admin.title');
  state.stories = (await db.stories.all()).sort(byOrder);
  state.collections = (await db.collections.all()).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!state.stories.length) await loadFromSite({ silent: true });
  state.selectedId = state.stories[0]?.id || null;
  render();
}

boot();

// Exposed for the end-to-end test only.
window.__pagelarkAdmin = { state, flush, flushCols };
