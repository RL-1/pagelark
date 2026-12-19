import test from 'node:test';
import assert from 'node:assert/strict';
import { initials, blankCoverHtml, dotsHtml, meterHtml } from '../js/ui.js';

test('cover initials: one letter per word, two at most, short titles kept whole', () => {
  assert.equal(initials('Последний паром на Сольвику'), 'ПП');
  assert.equal(initials('Letters from the Lighthouse'), 'LF');
  assert.equal(initials('Рассвет'), 'Р');
  assert.equal(initials('67'), '67');
  assert.equal(initials('  '), '?');
  assert.equal(initials(undefined), '?');
  assert.equal(initials('їжак'), 'Ї', 'Cyrillic uppercases');
});

test('the placeholder cover carries the story colour, the dot field and the mark', () => {
  const html = blankCoverHtml({ title: 'Сад на крыше', accent: '#2c6f7b' }, 'cover');
  assert.match(html, /class="cover cover-blank"/);
  assert.match(html, /--spot:#2c6f7b/);
  assert.match(html, /cover-field/);
  assert.match(html, />СН</);
  assert.match(html, /cover-mark/);
  assert.match(html, /aria-hidden="true"/);
  // a story with no accent still gets a colour
  assert.match(blankCoverHtml({ title: 'X' }), /--spot:#c4583a/);
  // the title is escaped, never injected
  assert.match(blankCoverHtml({ title: '<b>x</b> y' }), /<span class="cover-ini">&lt;Y<\/span>/);
});

test('workshop dots: written, empty and behind the paywall', () => {
  const html = dotsHtml(['on', 'on', 'gap', 'on lock', 'gap lock']);
  assert.match(html, /--n:5/);
  assert.equal((html.match(/<i /g) || []).length, 5);
  assert.equal((html.match(/class="gap"/g) || []).length, 1);
  assert.equal((html.match(/class="on lock"/g) || []).length, 1);
  assert.equal((html.match(/class="gap lock"/g) || []).length, 1);
  assert.match(dotsHtml([]), /--n:1/, 'never divides by zero');
});

test('the reader gauge still scales long stories down to its cap', () => {
  const html = meterHtml({ total: 40, filled: 10, locked: 30, max: 12 });
  assert.equal((html.match(/<i /g) || []).length, 12);
  assert.equal((html.match(/class="on"/g) || []).length, 3);
  assert.equal((html.match(/class="lock"/g) || []).length, 9);
});
