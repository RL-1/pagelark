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
import { esc, icon, setSprite, toast } from '../ui.js';

setSprite('../assets/icons.svg');

const SITE = new URL('../', location.href);
// Transparent pixel shown until the real image is read from IndexedDB.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const LS_LANG = 'pagelark:admin-lang';
const LS_PUB = 'pagelark:publish';
const LS_TOKEN = 'pagelark:token';
const ACCENTS = ['#2c6f7b', '#b0501f', '#74386f', '#a5482e', '#3e5c2b', '#2f4c8c', '#8a5a12'];

const i18n = createI18n(localStorage.getItem(LS_LANG) || detectLang());
const t = i18n.t;
const root = document.getElementById('admin');

const state = {
  stories: [],
  selectedId: null,
  tab: 'details',
  pageIdx: 0,
  view: 'edit',
  previewPaywall: false,
  pub: { phase: 'idle', plan: null, steps: [], result: null, error: '' },
};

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
  return `<header class="atop">
    <a class="abrand" href="#">${icon('mark', 'abrand-mark')}<span><b>Pagelark</b> <span class="abrand-sub">${esc(t('admin.title').replace(/^Pagelark\s*[—-]?\s*/, ''))}</span></span></a>
    <div class="atop-actions">
      <button class="abtn abtn-ghost" data-act="load-site">${icon('refresh', 'icon-s')}${esc(t('admin.loadSite'))}</button>
      <details class="amenu">
        <summary class="abtn abtn-ghost">${icon('download', 'icon-s')}${esc(t('admin.backup'))}</summary>
        <div class="amenu-pop" role="menu">
          <button role="menuitem" data-act="export-json">${esc(t('admin.exportJson'))}</button>
          <button role="menuitem" data-act="export-zip">${esc(t('admin.exportZip'))}</button>
          <label role="menuitem" class="amenu-file">${esc(t('admin.import'))}<input type="file" accept=".json,.zip,application/json,application/zip" data-act="import" hidden></label>
        </div>
      </details>
      <label class="alang">${icon('globe', 'icon-s')}<span class="sr-only">${esc(t('admin.lang'))}</span>
        <select data-act="lang">${UI_LANGS.map((l) => `<option value="${l}"${l === i18n.lang ? ' selected' : ''}>${esc(t('langname.' + l))}</option>`).join('')}</select>
      </label>
      <button class="abtn abtn-foil${state.view === 'publish' ? ' is-on' : ''}" data-act="view-publish">${icon('send', 'icon-s')}${esc(t('admin.publish'))}</button>
    </div>
  </header>`;
}

function sidebar() {
  const items = state.stories
    .map((s) => {
      const problems = validateStory(s, state.stories);
      return `<li><button class="sitem${s.id === state.selectedId && state.view === 'edit' ? ' is-on' : ''}" data-select="${s.id}" style="--spot:${esc(s.accent || '#4b1527')}">
        <span class="sitem-cover">${s.cover ? `<img src="${BLANK}" data-media="${esc(s.cover)}" alt="">` : ''}</span>
        <span class="sitem-text">
          <span class="sitem-title">${esc(s.title || '—')}</span>
          <span class="sitem-meta"><span class="pill pill-${s.status}">${esc(t('admin.status.' + s.status))}</span>${esc(t('langshort.' + s.lang))} · ${esc(t('pages', { n: pageCount(s) }))}${problems.length ? ` <span class="warn" title="${esc(problems.map((p) => t('valid.' + p)).join(', '))}">!</span>` : ''}</span>
        </span>
      </button></li>`;
    })
    .join('');
  return `<aside class="aside">
    <div class="aside-head"><h2>${esc(t('admin.stories'))}</h2><button class="abtn abtn-small" data-act="new">${icon('plus', 'icon-s')}${esc(t('admin.new'))}</button></div>
    ${state.stories.length ? `<ul class="slist">${items}</ul>` : `<p class="aside-empty">${esc(t('admin.empty'))}</p>`}
  </aside>`;
}

function render() {
  root.innerHTML = `${topbar()}
  <div class="ashell${state.view === 'publish' ? ' is-publish' : ''}">
    ${sidebar()}
    <main class="amain" id="amain">${state.view === 'publish' ? publishView() : editorView()}</main>
    ${state.view === 'edit' && current() ? previewPane() : ''}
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

function freeHint(s) {
  return isPaidStory(s) ? esc(t('admin.f.freeHint', { n: freePages(s) + 1 })) : esc(t('admin.f.freeAll'));
}

function problemsBox(s) {
  const problems = validateStory(s, state.stories);
  if (!problems.length) return '';
  return `<div class="aproblems" role="alert"><b>${esc(t('admin.problems'))}</b> ${problems.map((p) => esc(t('valid.' + p))).join('; ')}</div>`;
}

function detailsTab(s) {
  const opt = (vals, cur, key) => vals.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(t(key + v))}</option>`).join('');
  return `<div class="aform">
    ${field(t('admin.f.title'), `<input data-field="title" value="${esc(s.title)}" maxlength="120" required>`, '', 'span-2')}
    ${field(t('admin.f.slug'), `<input data-field="slug" value="${esc(s.slug)}" maxlength="60" spellcheck="false" autocapitalize="off" pattern="[a-z0-9\\-]+">`, esc(t('admin.f.slugHint', { slug: s.slug })))}
    ${field(t('admin.f.author'), `<input data-field="author" value="${esc(s.author || '')}" maxlength="80">`)}
    ${field(t('admin.f.lang'), `<select data-field="lang">${opt(LANGS, s.lang, 'langname.')}</select>`)}
    ${field(t('admin.f.genre'), `<select data-field="genre">${opt(GENRES, s.genre, 'genre.')}</select>`)}
    ${field(t('admin.f.type'), `<select data-field="type">${opt(TYPES, TYPES.includes(s.type) ? s.type : 'story', 'type.')}</select>`)}
    <div class="afield">
      <span class="afield-label" id="featured-label">${esc(t('admin.f.featured'))}</span>
      <label class="acheck"><input type="checkbox" data-field="featured" aria-labelledby="featured-label"${s.featured ? ' checked' : ''}><span>${esc(t('admin.f.featuredOn'))}</span></label>
      <span class="afield-hint">${esc(t('admin.f.featuredHint'))}</span>
    </div>
    ${field(t('admin.f.tags'), `<input data-field="tags" value="${esc((s.tags || []).join(', '))}">`, esc(t('admin.f.tagsHint')), 'span-2')}
    ${field(t('admin.f.description'), `<textarea data-field="description" rows="4" maxlength="600">${esc(s.description || '')}</textarea>`, '', 'span-2')}
    <div class="afield span-2 acover">
      <span class="afield-label">${esc(t('admin.f.cover'))}</span>
      <div class="acover-row">
        <span class="acover-thumb" style="--spot:${esc(s.accent || '#4b1527')}">${s.cover ? `<img src="${BLANK}" data-media="${esc(s.cover)}" alt="">` : icon('image')}</span>
        <div class="acover-actions">
          <label class="abtn">${icon('upload', 'icon-s')}${esc(t('admin.f.coverPick'))}<input type="file" accept="image/*" data-upload="cover" hidden></label>
          ${s.cover ? `<button class="abtn abtn-ghost" data-act="cover-remove">${esc(t('admin.f.coverRemove'))}</button>` : ''}
          <div class="aswatches" role="group" aria-label="${esc(t('admin.f.accent'))}">
            <span class="afield-label">${esc(t('admin.f.accent'))}</span>
            ${ACCENTS.map((c) => `<button class="aswatch${c === s.accent ? ' is-on' : ''}" data-accent="${c}" style="--c:${c}" aria-label="${c}" aria-pressed="${c === s.accent}"></button>`).join('')}
            <input type="color" data-field="accent" value="${esc(s.accent || '#4b1527')}" aria-label="${esc(t('admin.f.accent'))}">
          </div>
        </div>
      </div>
    </div>
    ${field(t('admin.f.price'), `<input type="number" data-field="price" min="0" step="1" inputmode="numeric" value="${Number(s.price) || 0}">`)}
    ${field(t('admin.f.currency'), `<select data-field="currency">${CURRENCIES.map((c) => `<option value="${c}"${c === s.currency ? ' selected' : ''}>${esc(t('admin.f.currency.' + c))}</option>`).join('')}</select>`)}
    ${field(t('admin.f.freeUntil'), `<input type="number" data-field="freeUntil" min="0" max="${pageCount(s)}" step="1" inputmode="numeric" value="${freePages(s)}">`, `<span data-freehint>${freeHint(s)}</span>`)}
    ${field(t('admin.f.order'), `<input type="number" data-field="order" step="1" value="${Number(s.order) || 0}">`)}
  </div>`;
}

function pageList(s) {
  const free = freePages(s);
  const paid = isPaidStory(s);
  return s.pages
    .map((p, i) => {
      const ribbon = paid && i === free ? `<li class="aribbon" aria-label="${esc(t('admin.paywallHere'))}">${icon('ribbon', 'icon-s')}<span>${esc(t('admin.paywallHere'))}</span></li>` : '';
      return `${ribbon}<li><button class="apage${i === state.pageIdx ? ' is-on' : ''}${paid && i >= free ? ' is-paid' : ''}" data-page="${i}">
        <span class="apage-no">${i + 1}</span>
        <span class="apage-text">${esc(excerpt(p.text, 70) || t('admin.pageEmpty'))}</span>
        ${p.image ? `<img class="apage-img" src="${BLANK}" data-media="${esc(p.image)}" alt="">` : ''}
      </button></li>`;
    })
    .join('');
}

function pagesTab(s) {
  const p = s.pages[state.pageIdx];
  const i = state.pageIdx;
  const n = s.pages.length;
  return `<div class="apages">
    <div class="apages-list">
      <ol class="apl" id="apl">${pageList(s)}</ol>
      <button class="abtn abtn-wide" data-act="page-add">${icon('plus', 'icon-s')}${esc(t('admin.pageAdd'))}</button>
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
      <textarea id="ptext" class="ptext" data-pfield="text" lang="${esc(s.lang)}" spellcheck="true">${esc(p.text)}</textarea>
      <p class="afield-hint">${esc(t('admin.textHelp'))}</p>
      <div class="aimage">
        <span class="afield-label">${esc(t('admin.image'))}</span>
        <div class="aimage-row">
          ${p.image ? `<img class="aimage-thumb" src="${BLANK}" data-media="${esc(p.image)}" alt="">` : ''}
          <div class="aimage-actions">
            <label class="abtn">${icon('image', 'icon-s')}${esc(p.image ? t('admin.imageReplace') : t('admin.imagePick'))}<input type="file" accept="image/*" data-upload="page" hidden></label>
            ${p.image ? `<button class="abtn abtn-ghost" data-act="image-remove">${esc(t('admin.imageRemove'))}</button>` : ''}
          </div>
        </div>
        ${p.image ? field(t('admin.imageAlt'), `<input data-pfield="alt" value="${esc(p.alt || '')}" maxlength="200">`) : ''}
      </div>
      <div class="apaywall-set">
        ${isPaidStory(s) && i === freePages(s) ? `<p class="apaywall-on">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallHere'))}</p>` : `<button class="abtn abtn-ghost" data-act="paywall-here">${icon('ribbon', 'icon-s')}${esc(t('admin.paywallSet'))}</button>`}
      </div>
    </div>
  </div>`;
}

function editorView() {
  const s = current();
  if (!s) return `<div class="aempty"><p>${esc(t('admin.empty'))}</p><button class="abtn abtn-foil" data-act="new">${icon('plus', 'icon-s')}${esc(t('admin.new'))}</button></div>`;
  if (state.pageIdx >= s.pages.length) state.pageIdx = s.pages.length - 1;
  return `<div class="ahead">
      <div class="ahead-title">
        <h1>${esc(s.title || '—')}</h1>
        <span class="asaved" data-saved>${esc(t('admin.saved'))}</span>
      </div>
      <div class="ahead-actions">
        <div class="aseg" role="radiogroup" aria-label="${esc(t('admin.f.status'))}">
          ${['draft', 'published'].map((st) => `<label><input type="radio" name="status" value="${st}"${s.status === st ? ' checked' : ''}><span>${esc(t('admin.status.' + st))}</span></label>`).join('')}
        </div>
        <button class="abtn abtn-ghost" data-act="duplicate">${icon('copy', 'icon-s')}${esc(t('admin.duplicate'))}</button>
        <button class="abtn abtn-ghost abtn-danger" data-act="delete">${icon('trash', 'icon-s')}${esc(t('admin.delete'))}</button>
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
    if (up && e.target.files?.[0]) {
      const file = e.target.files[0];
      toast(t('admin.imageWorking'));
      try {
        const { bytes, ext } = await compressImage(file);
        const path = mediaName(ext);
        await db.media.put(path, bytes);
        if (up === 'cover') s.cover = path;
        else s.pages[state.pageIdx].image = path;
        afterChange(s);
        rerenderMain();
      } catch (err) {
        console.error(err);
        toast(t('admin.imageFailed'));
      }
    }
  };

  main.onclick = (e) => {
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
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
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
      ${isPaidStory(s) ? `<button class="abtn abtn-small abtn-ghost" data-act="preview-toggle">${icon(state.previewPaywall ? 'eye' : 'ribbon', 'icon-s')}${esc(state.previewPaywall ? t('admin.previewPage') : t('admin.previewPaywall'))}</button>` : ''}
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
    { type: 'pagelark:preview', story, page: state.tab === 'pages' ? state.pageIdx : 0, paywall: state.previewPaywall, lang: i18n.lang, theme: 'light' },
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

function publishView() {
  const cfg = pubSettings();
  const P = state.pub;
  const published = state.stories.filter((s) => s.status === 'published');
  const plan = P.plan;
  const planHtml = plan
    ? plan.changes.length || plan.deletions.length
      ? `<p class="apub-summary">${esc(t('pub.summary', { add: plan.changes.filter((c) => c.kind === 'add').length, update: plan.changes.filter((c) => c.kind === 'update').length, del: plan.deletions.length, same: plan.unchanged }))}</p>
         <ul class="adiff">${plan.changes.map((c) => `<li class="adiff-${c.kind}"><span class="adiff-kind">${esc(t('pub.kind.' + c.kind))}</span><code>${esc(c.path)}</code><span class="adiff-size">${(c.size / 1024).toFixed(1)} KB</span></li>`).join('')}
         ${plan.deletions.map((p) => `<li class="adiff-delete"><span class="adiff-kind">${esc(t('pub.kind.delete'))}</span><code>${esc(p)}</code><span></span></li>`).join('')}</ul>
         ${plan.missing?.length ? `<p class="aproblems">${plan.missing.map((m) => esc(t('pub.missingMedia', { path: m }))).join('<br>')}</p>` : ''}`
      : `<p class="apub-summary">${esc(t('pub.nothing'))}</p>`
    : '';
  const stepsHtml = P.steps.length
    ? `<ol class="asteps">${STEPS.map((st) => {
        const s = P.steps.find((x) => x.step === st);
        const doneIdx = Math.max(...P.steps.map((x) => STEPS.indexOf(x.step)));
        const status = !s ? (STEPS.indexOf(st) < doneIdx ? 'done' : 'todo') : STEPS.indexOf(st) < doneIdx || st === 'done' ? 'done' : P.phase === 'error' ? 'error' : 'now';
        const label = st === 'blobs' && s ? t('pub.step.blobs', { done: s.done ?? 0, total: s.total ?? 0 }) : t('pub.step.' + st).replace(' {done} из {total}', '').replace(' {done} з {total}', '').replace(' {done} of {total}', '');
        return `<li class="astep astep-${status}">${status === 'done' ? icon('check', 'icon-s') : '<span class="astep-dot"></span>'}<span>${esc(label)}</span></li>`;
      }).join('')}</ol>
      ${(() => { const b = P.steps.find((x) => x.step === 'blobs'); return b && b.total ? `<div class="abar"><span style="width:${(100 * (b.done || 0)) / b.total}%"></span></div>` : ''; })()}`
    : '';
  const url = cfg.owner && cfg.repo ? pagesUrl(cfg.owner, cfg.repo) : '';
  return `<div class="apub">
    <div class="ahead"><div class="ahead-title"><h1>${esc(t('pub.title'))}</h1></div></div>
    <p class="asecurity">${icon('lock', 'icon-s')}<span>${esc(t('pub.security'))}</span></p>
    <form class="aform apub-form" id="pubform" autocomplete="off">
      ${field(t('pub.owner'), `<input name="owner" value="${esc(cfg.owner)}" required spellcheck="false" autocapitalize="off">`)}
      ${field(t('pub.repo'), `<input name="repo" value="${esc(cfg.repo)}" required spellcheck="false" autocapitalize="off">`)}
      ${field(t('pub.branch'), `<input name="branch" value="${esc(cfg.branch)}" required spellcheck="false" autocapitalize="off">`)}
      ${field(t('pub.token'), `<input name="token" type="password" value="${esc(cfg.token)}" placeholder="github_pat_…" spellcheck="false" autocapitalize="off" autocomplete="off">`, `${esc(t('pub.tokenHint'))}${cfg.token ? ` <button type="button" class="alink" data-act="forget-token">${esc(t('pub.tokenForget'))}</button>` : ''}`)}
      <details class="span-2 aadv"${cfg.apiBase !== 'https://api.github.com' ? ' open' : ''}><summary>${esc(t('pub.advanced'))}</summary>
        ${field(t('pub.api'), `<input name="apiBase" value="${esc(cfg.apiBase)}" spellcheck="false" autocapitalize="off">`, esc(t('pub.apiHint')))}
      </details>
      <div class="span-2 apub-actions">
        <button type="submit" class="abtn" data-act="pub-check" ${P.phase === 'checking' || P.phase === 'publishing' ? 'disabled' : ''}>${icon('refresh', 'icon-s')}${esc(P.phase === 'checking' ? t('pub.checking') : t('pub.check'))}</button>
        <button type="button" class="abtn abtn-foil" data-act="pub-go" ${plan && (plan.changes.length || plan.deletions.length) && P.phase === 'planned' ? '' : 'disabled'}>${icon('send', 'icon-s')}${esc(P.phase === 'publishing' ? t('pub.publishing') : t('pub.go'))}</button>
      </div>
    </form>
    <section class="apub-which">
      <h2>${esc(t('pub.which'))}</h2>
      <p class="afield-hint">${esc(t('pub.whichHint'))}</p>
      <ul class="awhich">${published.map((s) => `<li style="--spot:${esc(s.accent)}"><span class="awhich-dot"></span>${esc(s.title)} <span class="afield-hint">${esc(t('pages', { n: pageCount(s) }))}</span></li>`).join('') || `<li class="afield-hint">—</li>`}</ul>
    </section>
    <section class="apub-result" aria-live="polite">
      ${P.error ? `<p class="aproblems">${esc(P.error)}</p>` : ''}
      ${planHtml}
      ${stepsHtml}
      ${P.result ? `<p class="adone">${icon('check', 'icon-s')}<span>${esc(t('pub.done', { sha: P.result.commitSha.slice(0, 7) }))}</span></p>${url ? `<p><a class="abtn abtn-foil" href="${esc(url)}" target="_blank" rel="noopener">${esc(t('pub.open'))}</a> <code class="aurl">${esc(url)}</code></p>` : ''}` : ''}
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
    state.pageIdx = 0;
    state.previewPaywall = false;
    return render();
  }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'new') return newStory();
  if (act === 'preview-toggle') {
    state.previewPaywall = !state.previewPaywall;
    refreshPreviewHead();
    return sendPreview();
  }
  if (act === 'view-publish') {
    await flush();
    state.view = state.view === 'publish' ? 'edit' : 'publish';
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
  if (e.target.dataset.act === 'lang') {
    i18n.lang = e.target.value;
    localStorage.setItem(LS_LANG, i18n.lang);
    document.documentElement.lang = i18n.lang;
    document.title = t('admin.title');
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
