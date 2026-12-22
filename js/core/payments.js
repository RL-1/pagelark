// Payments behind a tiny provider interface.
//
// A provider is any object with:
//   id: string            e.g. 'test'
//   isTest: boolean       true while no real money moves
//   purchase({ sku, title, coins, price, currency }) -> Promise<
//     { status: 'paid', receipt } | { status: 'cancelled' } | { status: 'failed', error }>
//
// Money enters two ways, both through the provider: a pack of coins, or a reading
// plan (plans.js) that drops coins in every month. Coins then unlock a chapter or a whole story, and that part never touches the
// provider — it is the wallet (wallet.js) spending what is in it.
//
// Today only TestPaymentProvider exists. A real provider (Stripe Checkout, a
// payment link with a server webhook, etc.) needs a server that verifies the
// payment and hands out the paid pages; see README "Real payments later".

import { safeStorage } from './progress.js';

const KEY = 'pagelark:purchases';

function randomId() {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 16);
  return Math.random().toString(36).slice(2, 18);
}

export class TestPaymentProvider {
  /** confirm: async ({sku,title,coins,price,currency}) => boolean; shows the "test purchase" sheet. */
  constructor({ confirm, now = () => Date.now() } = {}) {
    this.id = 'test';
    this.isTest = true;
    this.confirm = confirm ?? (async () => true);
    this.now = now;
  }

  async purchase(item) {
    let ok;
    try {
      ok = await this.confirm(item);
    } catch (error) {
      return { status: 'failed', error: String(error?.message || error) };
    }
    if (!ok) return { status: 'cancelled' };
    return {
      status: 'paid',
      receipt: {
        id: `test_${randomId()}`,
        provider: this.id,
        test: true,
        sku: item.sku ?? item.slug,
        slug: item.slug,
        coins: item.coins,
        price: item.price,
        currency: item.currency,
        at: this.now(),
      },
    };
  }
}

/** Whole-story purchases. The records written before chapters existed still count. */
export function createPurchaseStore(storage) {
  const s = safeStorage(storage);
  const load = () => {
    try {
      const v = JSON.parse(s.getItem(KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  return {
    has: (slug) => Boolean(load()[slug]),
    get: (slug) => load()[slug] ?? null,
    add(slug, receipt) {
      const all = load();
      all[slug] = receipt;
      s.setItem(KEY, JSON.stringify(all));
    },
    all: () => Object.values(load()).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    clear: () => s.removeItem(KEY),
  };
}

/**
 * Buys a pack of coins through the provider and credits the wallet, plus the bonus
 * coins the reader's plan gives on top-ups. Test-only today.
 */
export async function buyCoins({ provider, wallet, coins, title = '', price = 0, bonus = 0 }) {
  const n = Math.max(0, Math.floor(Number(coins) || 0));
  if (!n) return { status: 'failed', error: 'empty pack' };
  const extra = Math.max(0, Math.floor(Number(bonus) || 0));
  const result = await provider.purchase({ sku: `coins-${n}`, title, coins: n, price, currency: 'USD' });
  if (result.status === 'paid') {
    wallet.topUp(n + extra, { receipt: result.receipt?.id, test: provider.isTest !== false, ...(extra ? { bonus: extra } : {}) });
    return { ...result, coins: n + extra, bonus: extra, balance: wallet.balance() };
  }
  return result;
}

/**
 * Unlocks one chapter with coins.
 * Returns 'paid', 'already', or 'short' with how many coins are missing.
 */
export function unlockChapter({ wallet, unlocks, story, chapter }) {
  if (unlocks.has(story.slug, chapter.id)) return { status: 'already' };
  const price = Math.max(0, Math.floor(Number(chapter.price) || 0));
  const balance = wallet.balance();
  if (price > balance) return { status: 'short', need: price - balance, price, balance };
  if (price > 0 && !wallet.spend(price, { slug: story.slug, title: story.title, chapter: chapter.id, chapterTitle: chapter.title, chapterNumber: chapter.number, kindOf: 'chapter' })) {
    return { status: 'short', need: price - balance, price, balance };
  }
  unlocks.add(story.slug, chapter.id, { id: `chapter_${randomId()}`, test: true, price, at: Date.now() });
  return { status: 'paid', price, balance: wallet.balance() };
}

/**
 * Buys the whole story with coins: every chapter opens, including ones added later.
 * Returns 'paid', 'already', or 'short'.
 */
export function buyStory({ wallet, store, story }) {
  if (store.has(story.slug)) return { status: 'already', receipt: store.get(story.slug) };
  const price = Math.max(0, Math.floor(Number(story.price) || 0));
  const balance = wallet.balance();
  if (price > balance) return { status: 'short', need: price - balance, price, balance };
  if (price > 0 && !wallet.spend(price, { slug: story.slug, title: story.title, kindOf: 'story' })) {
    return { status: 'short', need: price - balance, price, balance };
  }
  const receipt = { id: `story_${randomId()}`, provider: 'wallet', test: true, slug: story.slug, price, currency: 'coin', at: Date.now() };
  store.add(story.slug, receipt);
  return { status: 'paid', receipt, price, balance: wallet.balance() };
}
