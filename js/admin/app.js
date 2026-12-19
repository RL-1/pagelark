// Pagelark workshop (admin). Runs entirely in the browser:
// stories and images live in IndexedDB; publishing commits to GitHub with the
// owner's token, which is kept only in this browser's localStorage.

import { createI18n, detectLang, UI_LANGS } from '../core/i18n.js';
import { slugify, validateStory, GENRES, LANGS, CURRENCIES, TYPES } from '../core/catalog.js';
import { freePages, pageCount, isPaidStory } from '../core/paywall.js';
import { excerpt, wordCount } from '../core/format.js';
import { buildSiteFiles, referencedMedia } from '../core/sitebuild.js';
import { createGitHubClient, readRemote, planChanges, publish, pagesUrl, errorCode, commitMessage } from '../core/publish.js';
import { exportJson, exportZip, importBackup } from '../core/backup.js';
import { mimeFor } from '../core/bytes.js';
import * as db from './db.js';
import { compressImage, mediaName } from './image.js';
import { esc, icon, arrow, setSprite, toast, dotsHtml, blankCoverHtml, prefersReducedMotion } from '../ui.js';

setSprite('../assets/icons.svg');

const SITE = new URL('../', location.href);
// Transparent pixel shown until the real image is read from IndexedDB.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const LS_LANG = 'pagelark:admin-lang';
const LS_PUB = 'pagelark:publish';
const LS_TOKEN = 'pagelark:token';
const LS_VIEW = 'pagelark:admin-view';
const ACCENTS = ['#2c6f7b', '#b0501f', '#74386f', '#a5482e', '#3e5c2b', '#2f4c8c', '#8a5a12'];
const THEMES = ['dark', 'light', 'sepia'];

const i18n = createI18n(localStorage.getItem(LS_LANG) || detectLang());
const t = i18n.t;
const root = document.getElementById('admin');

let saved = {};
try { saved = JSON.parse(localStorage.getItem(LS_VIEW) || '{}'); } catch { /* empty */ }

const state = {
  stories: [],
  selectedId: null,
  tab: 'details',
  pageIdx: 0,
  view: 'edit',
  // On a phone the rail and the editor are one pane at a time.
  pane: 'edit',
  theme: THEMES.includes(saved.theme) ? saved.theme : 'dark',
  preview: saved.preview !== false,
  previewPaywall: false,
  pub: { phase: 'idle', plan: null, steps: [], result: null, error: '' },
};

function setTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : 'dark';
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
const emptyPages = (s) => (s?.pages || []).map((p, i) => (isEmptyPage(p) ? i : -1)).filter((i) => i >= 0);

/** One dot per page: filled = written, hollow ring = empty, hatched = behind the paywall. */
function pageStates(s) {
  const free = freePages(s);
  const paid = isPaidStory(s);
  return (s.pages || []).map((p, i) => `${isEmptyPage(p) ? 'gap' : 'on'}${paid && i >= free ? ' lock' : ''}`);
}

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
window.addEventListener('beforeunload', () => { if (dirty.size) flush(); });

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
      const story = {
        ...pub,
        type: TYPES.includes(pub.type) ? pub.type : 'story',
        featured: Boolean(pub.featured),
        createdAt: pub.createdAt || pub.updatedAt || Date.now(),
        id: existing?.id || `site-${pub.slug}`,
        status: 'published',
        order: entry.order ?? existing?.order ?? 0,
        pages: (pub.pages || []).map((p) => ({ id: newId(), text: p.text || '', image: p.image || '', alt: p.alt || '' })),
      };
      if (existing) Object.assign(existing, story);
      else state.stories.push(story);
      await db.stories.put(structuredClone(story));
      n++;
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

function render() {
  const cls = state.view === 'publish' ? ' is-publish' : previewOn() ? '' : ' is-bare';
  root.innerHTML = `${topbar()}
  <div class="ashell${cls}" data-pane="${state.view === 'publish' ? 'edit' : state.pane}">
    ${sidebar()}
    <main class="amain" id="amain">${state.view === 'publish' ? publishView() : editorView()}</main>
    ${previewOn() ? previewPane() : ''}
  </div>`;
  fillImages();
  if (state.view === 'edit') { bindEditor(); mountPreview(); }
  else bindPublish();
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
    { go: 'pages', ok: total > 0 && !empties.length, name: t('admin.ready.pages'), val: t('admin.ready.pagesOf', { done: total - empties.length, total }), todo: i18n.tp('admin.emptyPages', empties.length) },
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
  const paywall = `<li class="aready-fact">
    <span class="aready-mark">${icon('ribbon', 'icon-xs')}</span>
    <span class="aready-name">${esc(t('admin.ready.paywall'))}</span>
    <span class="aready-val">${freeHint(s)}</span>
  </li>`;
  return `<section class="aready" aria-label="${esc(t('admin.ready'))}">
    <div class="aready-head">
      <h2>${esc(t('admin.ready'))}</h2>
      <span class="aready-gauge">${dotsHtml(r.checks.map((c) => (c.ok ? 'on' : 'gap')))}<b>${esc(t('admin.ready.count', { done: r.done, total: r.total }))}</b></span>
    </div>
    <ul class="aready-list">${rows}${paywall}</ul>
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
            <span class="aswatch-custom" style="background:${esc(s.accent || '#4b1527')}"><input type="color" data-field="accent" value="${esc(s.accent || '#4b1527')}" aria-label="${esc(t('admin.f.accent'))}"></span>
          </div>
        </div>
        <span class="afield-hint">${esc(s.cover ? t('admin.imageDrop') : t('admin.ready.coverTodo'))}</span>
      </div>
    </div>
  </div>`;
}

function detailsTab(s) {
  const price = `${icon(s.currency === 'coin' ? 'coin' : 'star', 'icon-s')}`;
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
      ${unitField(t('admin.f.price'), 'price', Number(s.price) || 0, price)}
      ${selField(t('admin.f.currency'), 'currency', CURRENCIES, s.currency, 'admin.f.currency.')}
      ${unitField(t('admin.f.freeUntil'), 'freeUntil', freePages(s), esc(i18n.tp('unit.pages', freePages(s))), { max: pageCount(s), hint: `<span data-freehint>${freeHint(s)}</span>`, cls: 'span-2' })}
    </div>
  </section>`;
}

/* ---------------- pages ---------------- */

function pageList(s) {
  const free = freePages(s);
  const paid = isPaidStory(s);
  return s.pages
    .map((p, i) => {
      const empty = isEmptyPage(p);
      const ribbon = paid && i === free ? `<li class="aribbon" aria-label="${esc(t('admin.paywallHere'))}">${icon('ribbon', 'icon-s')}<span>${esc(t('admin.paywallHere'))}</span></li>` : '';
      const text = empty ? t('admin.pageEmptyShort') : excerpt(p.text, 70) || t('admin.image');
      return `${ribbon}<li><button class="apage${i === state.pageIdx ? ' is-on' : ''}${paid && i >= free ? ' is-paid' : ''}${empty ? ' is-empty' : ''}" data-page="${i}" draggable="true">
        <span class="apage-no">${i + 1}</span>
        <span class="apage-text">${esc(text)}</span>
        <span class="apage-end">
          ${p.image ? `<img class="apage-img" src="${BLANK}" data-media="${esc(p.image)}" alt="">` : ''}
          ${paid && i >= free ? icon('lock', 'apage-lock') : ''}
        </span>
      </button></li>`;
    })
    .join('');
}

function pagesTab(s) {
  const p = s.pages[state.pageIdx];
  const i = state.pageIdx;
  const n = s.pages.length;
  const empties = emptyPages(s);
  return `<div class="apages">
    <div class="apages-list">
      <ol class="apl" id="apl">${pageList(s)}</ol>
      <button class="abtn abtn-wide" data-act="page-add">${icon('plus', 'icon-s')}${esc(t('admin.pageAdd'))}</button>
      ${empties.length ? `<p class="aempties">${icon('flag', 'icon-xs')}<span>${esc(i18n.tp('admin.emptyPages', empties.length))}</span><button class="alink" data-act="go-empty">${esc(t('admin.emptyPagesGo'))}</button></p>` : ''}
    </div>
    <div class="apage-editor">
      <div class="ape-head">
        <h3>${esc(t('admin.page', { n: i + 1 }))}</h3>
        <div class="ape-tools">
          <button class="aicon" data-act="page-up" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('admin.pageUp'))}" title="${esc(t('admin.pageUp'))}">${icon('up', 'icon-s')}</button>
          <button class="aicon" data-act="page-down" ${i === n - 1 ? 'disabled' : ''} aria-label="${esc(t('admin.pageDown'))}" title="${esc(t('admin.pageDown'))}">${icon('down', 'icon-s')}</button>
          <button class="aicon" data-act="page-insert" aria-label="${esc(t('admin.pageInsert'))}" title="${esc(t('admin.pageInsert'))}">${icon('plus', 'icon-s')}</button>
          <button class="aicon aicon-danger" data-act="page-delete" ${n === 1 ? 'disabled' : ''} aria-label="${esc(t('admin.pageDelete'))}" title="${esc(t('admin.pageDelete'))}">${icon('trash', 'icon-s')}</button>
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
        ${isPaidStory(s) && i === freePages(s)
          ? `<p class="apaywall-on">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallHere'))}</p>`
          : `<button class="abtn abtn-small" data-act="paywall-here">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallSet'))}</button>`}
      </div>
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
  if (state.pageIdx >= s.pages.length) state.pageIdx = s.pages.length - 1;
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
      <button role="tab" aria-selected="${state.tab === 'pages'}" data-tab="pages">${esc(t('admin.tab.pages'))} <span class="atab-count">${pageCount(s)}</span></button>
    </div>
    <div class="atab-body" role="tabpanel">${state.tab === 'details' ? detailsTab(s) : pagesTab(s)}</div>`;
}

function rerenderMain() {
  const main = root.querySelector('#amain');
  if (!main) return render();
  main.innerHTML = state.view === 'publish' ? publishView() : editorView();
  fillImages(main);
  if (state.view === 'edit') bindEditor();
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
    else s.pages[state.pageIdx].image = path;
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
    if (empties.length) state.pageIdx = empties[0];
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
      const [page] = s.pages.splice(from, 1);
      s.pages.splice(to, 0, page);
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
      if (['price', 'freeUntil', 'order'].includes(f)) v = v === '' ? 0 : Math.max(f === 'order' ? -999 : 0, Math.floor(Number(v)));
      if (f === 'slug') { v = v.toLowerCase().replace(/[^a-z0-9-]/g, '-'); s.slugAuto = false; }
      s[f] = v;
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
    if (pf) {
      const p = s.pages[state.pageIdx];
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
    if (e.target.dataset.field === 'lang' || e.target.dataset.field === 'genre') { refreshSidebar(); return; }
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
    const move = (from, to) => {
      const [p] = s.pages.splice(from, 1);
      s.pages.splice(to, 0, p);
      state.pageIdx = to;
    };
    switch (act) {
      case 'page-add': s.pages.push({ id: newId(), text: '', image: '', alt: '' }); state.pageIdx = s.pages.length - 1; break;
      case 'page-insert': s.pages.splice(i + 1, 0, { id: newId(), text: '', image: '', alt: '' }); state.pageIdx = i + 1; break;
      case 'page-up': if (i > 0) move(i, i - 1); break;
      case 'page-down': if (i < s.pages.length - 1) move(i, i + 1); break;
      case 'page-delete':
        if (s.pages.length === 1 || !confirm(t('admin.pageDeleteConfirm', { n: i + 1 }))) return;
        s.pages.splice(i, 1);
        state.pageIdx = Math.max(0, i - 1);
        if (s.freeUntil > s.pages.length) s.freeUntil = s.pages.length;
        break;
      case 'paywall-here': s.freeUntil = i; break;
      case 'image-remove': s.pages[i].image = ''; s.pages[i].alt = ''; break;
      case 'cover-remove': s.cover = ''; break;
      case 'duplicate': return duplicateStory(s);
      case 'delete': return deleteStory(s);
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
    price: 29,
    currency: 'star',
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
  s.pages.forEach((p) => { p.id = newId(); });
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
  for (const p of story.pages) p.image = await mediaUrl(p.image);
  frame.contentWindow.postMessage(
    { type: 'pagelark:preview', story, page: state.tab === 'pages' ? state.pageIdx : 0, paywall: state.previewPaywall, lang: i18n.lang, theme: state.theme },
    location.origin,
  );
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

function whichRow(s, url) {
  const paid = isPaidStory(s);
  const link = url ? `<a class="awhich-link" href="${esc(url)}#/s/${encodeURIComponent(s.slug)}" target="_blank" rel="noopener">${esc(t('pub.openStory'))}${arrow()}</a>` : '<span></span>';
  return `<li>
    <span class="awhich-cover">${coverThumb(s)}</span>
    <span class="awhich-text">
      <span class="awhich-title">${esc(s.title)}</span>
      <span class="awhich-meta">
        ${dotsHtml(pageStates(s))}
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
    state.view = state.view === 'publish' ? 'edit' : 'publish';
    state.pane = 'edit';
    if (state.view === 'publish') state.pub = { phase: 'idle', plan: null, steps: [], result: null, error: '' };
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
    if (act === 'export-json') download(`pagelark-library-${stamp}.json`, exportJson(state.stories, media), 'application/json');
    else download(`pagelark-library-${stamp}.zip`, exportZip(state.stories, media), 'application/zip');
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
      const { stories, media } = await importBackup(new Uint8Array(await e.target.files[0].arrayBuffer()));
      for (const [p, b] of media) { await db.media.put(p, b); objectUrls.delete(p); }
      for (const s of stories) {
        const existing = state.stories.find((x) => x.slug === s.slug);
        const story = { ...s, id: existing?.id || s.id || newId() };
        if (existing) Object.assign(existing, story); else state.stories.push(story);
        await db.stories.put(structuredClone(story));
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
  if (!state.stories.length) await loadFromSite({ silent: true });
  state.selectedId = state.stories[0]?.id || null;
  render();
}

boot();

// Exposed for the end-to-end test only.
window.__pagelarkAdmin = { state, flush };
