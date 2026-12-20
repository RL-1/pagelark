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
  for (let i = 0; i < n; i++) dots += `<i class="${i < on ? 'on' : i >= n - lk ? 'lock' : ''}" style="--i:${i}"></i>`;
  return `<span class="meter${cls ? ' ' + cls : ''}" style="--n:${n}" aria-hidden="true">${dots}</span>`;
}

/* Dot numerals: the big figures drawn as dots, the way the gauge draws pages. Each glyph
   is a list of dot centres in a 10 × 16 box, sampled once at an even step along a
   single-stroke figure (so strokes that meet share a dot instead of doubling it). */
const DOT_GLYPHS = {
  0: '5,1 7,1.6 8.3,3.3 8.8,5.3 9,7.5 8.9,9.6 8.6,11.7 7.8,13.7 6.1,14.9 3.9,14.9 2.2,13.7 1.4,11.7 1.1,9.6 1,7.5 1.2,5.3 1.7,3.3 3,1.6',
  1: '6,1 6,3 6,5 6,7 6,9 6,11 6,13 6,15 2.6,3.8 4.3,2.4',
  2: '1.2,15 3.1,15 5.1,15 7.1,15 9,15 1.4,4.6 2.1,2.5 3.9,1.2 6.1,1.1 7.9,2.2 8.7,4.2 8.2,6.4 6.9,8.2 5.4,9.8 4,11.5 2.6,13.3',
  3: '1.5,3.2 3,1.6 5.1,1 7.3,1.5 8.5,3.3 8.3,5.5 6.7,7 4.6,7.6 8.4,9.3 9,11.3 8.5,13.3 6.9,14.7 4.8,15 2.7,14.5 1.2,13',
  4: '7,15 7,13 7,11 7,9 7,7 7,5 7,3 7,1 1,11 3.1,11 5.2,11 9.4,11 5.8,3 4.6,5 3.4,7 2.2,9',
  5: '8.6,1 6.5,1 4.3,1 2.2,1 2,3.2 1.8,5.3 1.6,7.5 3.5,6.4 5.6,6.2 7.5,7 8.7,8.8 9,10.9 8.5,13 7,14.5 4.9,15 2.8,14.6 1.2,13.2',
  6: '7.9,1.7 5.9,1 3.7,1.4 2.2,2.9 1.4,4.9 1.1,7 1,9.2 1.3,11.3 2.1,13.3 3.7,14.7 5.8,14.9 7.7,13.9 8.8,12.1 9,9.9 8.2,7.9 6.5,6.6 4.4,6.5 2.4,7.3',
  7: '1,1 3,1 5,1 7,1 9,1 8.3,3 7.6,5 6.9,7 6.1,9 5.4,11 4.7,13 4,15',
  8: '5,7.6 3,7 1.7,5.4 1.7,3.2 3,1.6 5,1 7,1.6 8.3,3.2 8.3,5.4 7,7 1.3,9.7 1,11.8 2,13.8 3.9,14.9 6.1,14.9 8,13.8 9,11.8 8.7,9.7',
  9: '2.1,14.3 4.1,15 6.3,14.6 7.8,13.1 8.6,11.1 8.9,9 9,6.8 8.7,4.7 7.9,2.7 6.3,1.3 4.2,1.1 2.3,2.1 1.2,3.9 1,6.1 1.8,8.1 3.5,9.4 5.6,9.5 7.6,8.7',
  "+": '5,4.5 5,6.8 5,9.2 5,11.5 1.5,8 3.8,8 6.2,8 8.5,8',
  "\u2212": '1.5,8 3.8,8 6.2,8 8.5,8',
  '.': '2,15',
};
/* advance per glyph (default 10), and a shift for the narrow 1 so it sits with its neighbours */
const DOT_ADV = { '.': 4, 1: 7.4 };
const DOT_SHIFT = { 1: -1.6 };

/**
 * A figure drawn in dots, with its real text kept for screen readers (and for
 * anything that reads innerText). `text` defaults to the figure itself.
 */
export function dotNumHtml(value, { cls = '', text = '' } = {}) {
  const chars = [...String(value)].map((c) => (c === '-' ? '−' : c)).filter((c) => DOT_GLYPHS[c]);
  let x = 0;
  let k = 0;
  const dots = chars.map((c) => {
    const out = DOT_GLYPHS[c].split(' ').map((pt) => {
      const [cx, cy] = pt.split(',').map(Number);
      return `<circle cx="${Math.round((cx + x + (DOT_SHIFT[c] ?? 0)) * 10) / 10}" cy="${cy}" r="0.78" style="--i:${k++}"/>`;
    }).join('');
    x += (DOT_ADV[c] ?? 10) + 3;
    return out;
  }).join('');
  const w = Math.max(1, x - 3);
  return `<span class="dnum${cls ? ' ' + cls : ''}"><svg viewBox="-1 -1 ${w + 2} 18" width="${w + 2}" height="18" aria-hidden="true" focusable="false"><g class="dnum-g">${dots}</g></svg><span class="sr-only">${esc(text || String(value))}</span></span>`;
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
