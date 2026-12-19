// The reader's coin wallet and the chapters it has unlocked. Browser-only state,
// kept in localStorage (or any Storage-like object for tests).
//
// Coins are the one currency: a top-up puts coins in, unlocking a chapter or
// buying a whole story takes coins out. Top-ups are test-only and go through the
// payment provider interface (payments.js), so a real provider can replace them.
// Nothing here ever mentions real money, and no pack carries a money price,
// because this site has none to quote.

import { safeStorage } from './progress.js';

const WALLET = 'pagelark:wallet';
const UNLOCKS = 'pagelark:unlocks';
const LOG_MAX = 60;

/** The test top-up packs: coin amounts only. */
export const COIN_PACKS = [50, 150, 500];

function readJson(storage, key, fallback) {
  try {
    const raw = storage.getItem(key);
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : { ...fallback };
  } catch {
    return { ...fallback };
  }
}

function randomId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
}

const coins = (n) => Math.max(0, Math.floor(Number(n) || 0));

export function createWallet(storage, { now = () => Date.now() } = {}) {
  const s = safeStorage(storage);
  const load = () => {
    const v = readJson(s, WALLET, { balance: 0, log: [] });
    return { balance: coins(v.balance), log: Array.isArray(v.log) ? v.log : [] };
  };
  const save = (v) => s.setItem(WALLET, JSON.stringify({ balance: v.balance, log: v.log.slice(0, LOG_MAX) }));
  const entry = (delta, meta) => ({ id: randomId(), at: now(), delta, ...meta });

  return {
    balance: () => load().balance,
    /** Adds coins after a (test) purchase of a pack. */
    topUp(amount, meta = {}) {
      const v = load();
      const n = coins(amount);
      v.balance += n;
      v.log.unshift(entry(n, { kind: 'topup', ...meta }));
      save(v);
      return v.balance;
    },
    /** Takes coins out. Returns false and changes nothing when there are not enough. */
    spend(amount, meta = {}) {
      const v = load();
      const n = coins(amount);
      if (n > v.balance) return false;
      v.balance -= n;
      v.log.unshift(entry(-n, { kind: 'spend', ...meta }));
      save(v);
      return true;
    },
    /** Most recent first. */
    history: () => load().log,
    reset: () => s.removeItem(WALLET),
  };
}

/** Which chapters of which stories this reader has unlocked, one by one. */
export function createUnlockStore(storage) {
  const s = safeStorage(storage);
  const load = () => readJson(s, UNLOCKS, {});
  const save = (v) => s.setItem(UNLOCKS, JSON.stringify(v));
  return {
    has(slug, chapterId) {
      return Boolean(load()[slug]?.[chapterId]);
    },
    /** Chapter ids unlocked in this story. */
    list(slug) {
      return Object.keys(load()[slug] || {});
    },
    add(slug, chapterId, receipt) {
      const all = load();
      all[slug] = { ...(all[slug] || {}), [chapterId]: receipt };
      save(all);
    },
    /** Slugs with at least one unlocked chapter, and how many. */
    slugs() {
      return Object.entries(load()).map(([slug, m]) => ({ slug, count: Object.keys(m || {}).length })).filter((x) => x.count);
    },
    count: () => Object.values(load()).reduce((n, m) => n + Object.keys(m || {}).length, 0),
    clear: () => s.removeItem(UNLOCKS),
  };
}
