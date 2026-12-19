// Reading position, kept in localStorage (or any Storage-like object for tests).

const KEY = 'pagelark:progress';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

export function safeStorage(storage) {
  try {
    const s = storage ?? globalThis.localStorage;
    if (!s) return memoryStorage();
    const probe = '__pagelark_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    // Private mode or storage disabled: keep working for this visit.
    return memoryStorage();
  }
}

function readJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    const v = raw ? JSON.parse(raw) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function createProgressStore(storage, { now = () => Date.now() } = {}) {
  const s = safeStorage(storage);
  const load = () => readJson(s, KEY);
  const save = (v) => s.setItem(KEY, JSON.stringify(v));

  return {
    get(slug) {
      const e = load()[slug];
      if (!e || !Number.isFinite(e.page)) return null;
      return { page: e.page, total: e.total ?? null, updatedAt: e.updatedAt ?? 0, chapter: e.chapter ?? null, chapters: e.chapters ?? null };
    },
    /** meta carries what only the reader knows, such as the chapter that page was in. */
    set(slug, page, total, meta = {}) {
      const all = load();
      const p = Math.max(0, Math.floor(Number(page) || 0));
      const t = Number.isFinite(total) ? total : all[slug]?.total ?? null;
      all[slug] = { ...meta, page: t != null ? Math.min(p, Math.max(0, t - 1)) : p, total: t, updatedAt: now() };
      save(all);
      return all[slug];
    },
    clear(slug) {
      const all = load();
      delete all[slug];
      save(all);
    },
    /** Most recent first. */
    all() {
      return Object.entries(load())
        .filter(([, e]) => e && Number.isFinite(e.page))
        .map(([slug, e]) => ({ slug, page: e.page, total: e.total ?? null, updatedAt: e.updatedAt ?? 0, chapter: e.chapter ?? null, chapters: e.chapters ?? null }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },
  };
}

const PREFS = 'pagelark:prefs';
export function createPrefs(storage) {
  const s = safeStorage(storage);
  return {
    get: () => readJson(s, PREFS),
    set(patch) {
      const v = { ...readJson(s, PREFS), ...patch };
      s.setItem(PREFS, JSON.stringify(v));
      return v;
    },
  };
}
