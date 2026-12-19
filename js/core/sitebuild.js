// Turns the admin's library into the files the static site serves.
// Only published stories and the media they reference are included.

import { buildCatalog, storyFile } from './catalog.js';
import { chaptersOf } from './chapters.js';
import { utf8 } from './bytes.js';

export const MANAGED_PREFIXES = ['data/', 'media/'];

export function referencedMedia(story) {
  const set = new Set();
  if (story.cover) set.add(story.cover);
  for (const ch of chaptersOf(story)) for (const p of ch.pages) if (p.image) set.add(p.image);
  return [...set].filter((p) => p.startsWith('media/'));
}

/**
 * library: { stories: Story[], collections: Collection[], getMedia(path) -> Promise<Uint8Array|null> }
 * returns Map<path, Uint8Array> and a list of missing media paths.
 */
export async function buildSiteFiles({ stories, getMedia, siteTitle, collections = [] }) {
  const files = new Map();
  const missing = [];
  const published = stories.filter((s) => s.status === 'published');
  const json = (v) => utf8(JSON.stringify(v, null, 1) + '\n');
  // generatedAt follows the content (newest story edit), so an unchanged library makes no commit.
  const now = published.reduce((m, s) => Math.max(m, s.updatedAt || 0), 0);

  files.set('data/catalog.json', json(buildCatalog(published, { now, siteTitle, collections })));
  for (const s of published) {
    files.set(`data/stories/${s.slug}.json`, json(storyFile(s)));
    for (const path of referencedMedia(s)) {
      if (files.has(path)) continue;
      const bytes = await getMedia(path);
      if (bytes) files.set(path, bytes);
      else missing.push(path);
    }
  }
  return { files, missing };
}
