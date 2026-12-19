// Whole-library backups: one JSON file (images inlined as base64) or a ZIP
// (library.json + media/ files). Drafts are included; nothing secret is.

import { createZip, readZip } from './zip.js';
import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes.js';

export const BACKUP_FORMAT = 'pagelark-library';

export function libraryJson(stories, media, { inlineMedia = true, now = Date.now(), collections = [] } = {}) {
  const doc = { format: BACKUP_FORMAT, version: 2, exportedAt: now, stories };
  if (collections.length) doc.collections = collections;
  if (inlineMedia) {
    doc.media = {};
    for (const [path, bytes] of media) doc.media[path] = toBase64(bytes);
  }
  return doc;
}

export function exportJson(stories, media, collections = []) {
  return utf8(JSON.stringify(libraryJson(stories, media, { collections })));
}

export function exportZip(stories, media, collections = []) {
  const entries = [{ path: 'library.json', bytes: utf8(JSON.stringify(libraryJson(stories, media, { inlineMedia: false, collections }), null, 1)) }];
  for (const [path, bytes] of media) entries.push({ path, bytes });
  return createZip(entries);
}

function check(doc) {
  if (!doc || doc.format !== BACKUP_FORMAT || !Array.isArray(doc.stories)) throw new Error('not a Pagelark backup');
  return doc;
}

/** Accepts the bytes of a .json or .zip backup. Returns { stories, media: Map, collections }. */
export async function importBackup(bytes) {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    const doc = check(JSON.parse(fromUtf8(bytes)));
    const media = new Map(Object.entries(doc.media || {}).map(([p, b64]) => [p, fromBase64(b64)]));
    return { stories: doc.stories, media, collections: doc.collections || [] };
  }
  const files = await readZip(bytes);
  const lib = files.find((f) => f.path === 'library.json');
  if (!lib) throw new Error('not a Pagelark backup');
  const doc = check(JSON.parse(fromUtf8(lib.bytes)));
  const media = new Map(files.filter((f) => f.path.startsWith('media/')).map((f) => [f.path, f.bytes]));
  return { stories: doc.stories, media, collections: doc.collections || [] };
}
