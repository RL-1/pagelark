// IndexedDB storage for the admin: stories (drafts included), the curated
// collections and media bytes.

const DB_NAME = 'pagelark-admin';
const VERSION = 2;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('stories')) db.createObjectStore('stories', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'path' });
      // Added with chapters: the collections the owner curates for the home page.
      if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbp;
const db = () => (dbp ??= open());

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const stories = {
  all: () => tx('stories', 'readonly', (s) => req(s.getAll())),
  put: (story) => tx('stories', 'readwrite', (s) => req(s.put(story))),
  putMany: (list) => tx('stories', 'readwrite', (s) => Promise.all(list.map((x) => req(s.put(x))))),
  delete: (id) => tx('stories', 'readwrite', (s) => req(s.delete(id))),
};

export const collections = {
  all: () => tx('collections', 'readonly', (s) => req(s.getAll())),
  put: (c) => tx('collections', 'readwrite', (s) => req(s.put(c))),
  putMany: (list) => tx('collections', 'readwrite', (s) => Promise.all(list.map((x) => req(s.put(x))))),
  delete: (id) => tx('collections', 'readwrite', (s) => req(s.delete(id))),
};

export const media = {
  get: async (path) => (await tx('media', 'readonly', (s) => req(s.get(path))))?.bytes ?? null,
  has: async (path) => Boolean(await tx('media', 'readonly', (s) => req(s.getKey(path)))),
  put: (path, bytes) => tx('media', 'readwrite', (s) => req(s.put({ path, bytes }))),
  keys: () => tx('media', 'readonly', (s) => req(s.getAllKeys())),
};
