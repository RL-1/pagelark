// Bottom sheets for the reader app: a modal <dialog> (so focus stays inside and Esc
// closes it), a grip to drag it down, a tap on the dimmed backdrop to dismiss, and an
// animated close. On desktop the same dialog sits in the middle as a card (CSS).

import { prefersReducedMotion } from '../ui.js';

/**
 * Opens a sheet built from `html` (usually a .sheet-head, a .sheet-body and an optional
 * .sheet-foot). Resolves with the value given to close(); an element with data-close
 * closes it with that value ("true"/"false" become booleans).
 */
export function openSheet(html, { label = '', cls = '', onMount } = {}) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const d = document.createElement('dialog');
    d.className = 'sheet' + (cls ? ' ' + cls : '');
    if (label) d.setAttribute('aria-label', label);
    d.innerHTML = `<div class="grip" aria-hidden="true"></div>${html}`;
    document.body.appendChild(d);

    let value;
    let closing = false;
    const finish = () => { if (d.open) d.close(); };
    const close = (v) => {
      if (closing) return;
      closing = true;
      value = v;
      if (prefersReducedMotion() || !d.open) return finish();
      d.classList.add('is-closing');
      d.addEventListener('animationend', finish, { once: true });
      setTimeout(finish, 320);
    };
    d.addEventListener('close', () => {
      d.remove();
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
      resolve(value);
    });
    d.addEventListener('cancel', (e) => { e.preventDefault(); close(undefined); });
    d.addEventListener('click', (e) => {
      if (e.target === d) return close(undefined); // the backdrop
      const btn = e.target.closest('[data-close]');
      if (btn) close(btn.dataset.close === 'true' ? true : btn.dataset.close === 'false' ? false : btn.dataset.close || undefined);
    });
    dragToDismiss(d, d.querySelector('.grip'), () => close(undefined));
    const head = d.querySelector('.sheet-head');
    if (head) dragToDismiss(d, head, () => close(undefined));

    onMount?.(d, close);
    d.showModal();
  });
}

/**
 * Lets a handle drag `panel` down; past a distance or with a quick flick it calls
 * `onDismiss`, otherwise the panel springs back. Taps on buttons inside the handle
 * stay taps.
 */
export function dragToDismiss(panel, handle, onDismiss) {
  if (!handle) return;
  let y0 = 0, t0 = 0, dy = 0, active = false, id = null;
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, label')) return;
    active = true; id = e.pointerId; y0 = e.clientY; t0 = performance.now(); dy = 0;
    handle.setPointerCapture?.(id);
    panel.style.transition = 'none';
  });
  handle.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    panel.style.transform = dy ? `translateY(${dy}px)` : '';
  });
  const end = (e) => {
    if (!active || (e && e.pointerId !== id)) return;
    active = false;
    const speed = dy / Math.max(1, performance.now() - t0);
    panel.style.transition = '';
    if (dy > 90 || (dy > 24 && speed > 0.6)) {
      onDismiss();
    } else {
      panel.style.transition = 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)';
      panel.style.transform = '';
      setTimeout(() => { panel.style.transition = ''; }, 320);
    }
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}
