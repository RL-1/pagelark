// Small DOM helpers shared by the reader and the admin.

import { escapeHtml } from './core/format.js';

export const esc = escapeHtml;

/** Path to the icon sprite, relative to the page that imports this module. */
let SPRITE = 'assets/icons.svg';
export function setSprite(path) { SPRITE = path; }

export function icon(name, cls = 'icon', label = '') {
  const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
  return `<svg class="${cls}" ${a11y} focusable="false"><use href="${SPRITE}#${name}"/></svg>`;
}

/** The ↗ glyph on links and buttons that go somewhere. */
export function arrow(cls = 'arr') {
  return icon('arrow-out', cls);
}

/**
 * The dot gauge: the house motif for any quantity of pages.
 * filled = free or already read, locked = behind the paywall, the rest hollow.
 * Long stories are scaled down to `max` dots, so one dot can stand for several pages.
 */
export function meterHtml({ total, filled = 0, locked = 0, max = 18, cls = '' } = {}) {
  const t = Math.max(1, Math.round(total) || 1);
  const n = Math.min(max, t);
  const scale = (x) => (x <= 0 ? 0 : Math.max(1, Math.min(n, Math.round((x / t) * n))));
  const on = t <= n ? Math.min(n, Math.max(0, filled)) : scale(filled);
  const lk = Math.min(n - on, t <= n ? Math.max(0, locked) : scale(locked));
  let dots = '';
  for (let i = 0; i < n; i++) dots += `<i class="${i < on ? 'on' : i >= n - lk ? 'lock' : ''}"></i>`;
  return `<span class="meter${cls ? ' ' + cls : ''}" style="--n:${n}" aria-hidden="true">${dots}</span>`;
}

/**
 * A row of dots with per-dot states, for the workshop: 'on' = the page has text,
 * 'gap' = the page is empty, 'lock' = behind the paywall (the two combine).
 */
export function dotsHtml(states, cls = '') {
  return `<span class="meter${cls ? ' ' + cls : ''}" style="--n:${states.length || 1}" aria-hidden="true">${states.map((s) => `<i class="${s}"></i>`).join('')}</span>`;
}

/** The letters on a cover that has no art: one per word, two at most. */
export function initials(title) {
  const words = String(title || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  // A one-word title gives one letter — unless the whole title is short enough to stand as it is.
  if (words.length === 1) return ([...words[0]].length <= 3 ? words[0] : [...words[0]][0]).toLocaleUpperCase();
  return words.slice(0, 2).map((w) => [...w][0] || '').join('').toLocaleUpperCase();
}

/**
 * The placeholder cover: the story's own colour, the house dot field and the initials.
 * Sized by container units, so the same markup holds from a 34px list thumb to a full cover.
 */
export function blankCoverHtml(story, cls = 'cover') {
  return `<span class="${cls} cover-blank" aria-hidden="true" style="--spot:${esc(story?.accent || '#c4583a')}">
    <span class="cover-field"></span>
    <span class="cover-ini">${esc(initials(story?.title))}</span>
    ${icon('mark', 'cover-mark')}
  </span>`;
}

/* Prices are in coins — the one currency the wallet holds. A story published
   before the wallet existed may still carry currency: 'star' in its file; it is
   read as the same number of coins, so the glyph never disagrees with the wallet. */
export function priceHtml(t, price) {
  const word = t('coins', { n: price });
  return `<span class="price" aria-label="${esc(word)}"><span aria-hidden="true">${price}</span>${icon('coin', 'icon-s')}</span>`;
}
export function priceText(t, price) {
  return t('coins', { n: price });
}

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/** Opens a <dialog class="sheet"> built from html; resolves with the value passed to close(). */
export function openSheet(html, { onMount, label, cls = '' } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'sheet' + (cls ? ' ' + cls : '');
    if (label) d.setAttribute('aria-label', label);
    d.innerHTML = html;
    document.body.appendChild(d);
    let value;
    const close = (v) => { value = v; d.close(); };
    d.addEventListener('close', () => { d.remove(); resolve(value); });
    d.addEventListener('click', (e) => {
      if (e.target === d) close(undefined); // backdrop
      const btn = e.target.closest('[data-close]');
      if (btn) close(btn.dataset.close === 'true' ? true : btn.dataset.close === 'false' ? false : btn.dataset.close || undefined);
    });
    onMount?.(d, close);
    d.showModal();
  });
}

export function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
