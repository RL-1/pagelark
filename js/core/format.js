// The page text format the admin writes. Deliberately small:
//   blank line           new paragraph
//   — line / - line      dialogue line (each one its own paragraph)
//   **bold**  *italic*
//   * * *                scene break
// Everything else is escaped; no HTML passes through.

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function inline(s) {
  return escapeHtml(s)
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?=\S)([^*]*?\S)\*(?!\*)/g, '$1<em>$2</em>');
}

const DIALOGUE = /^\s*[—–-]\s+/;
const BREAK = /^\s*(\*\s*){3}$/;

export function renderPageText(text) {
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (BREAK.test(line)) { flush(); blocks.push('<hr class="scene-break" aria-label="* * *">'); continue; }
    if (DIALOGUE.test(line)) {
      flush();
      blocks.push(`<p class="dlg">${inline('— ' + line.replace(DIALOGUE, ''))}</p>`);
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks.join('\n');
}

/** Plain first line for lists and previews. */
export function excerpt(text, max = 90) {
  const s = String(text || '').replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

export function wordCount(text) {
  return (String(text || '').match(/[\p{L}\p{N}’'-]+/gu) || []).length;
}
