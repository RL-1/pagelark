// Payments behind a tiny provider interface.
//
// A provider is any object with:
//   id: string            e.g. 'test'
//   isTest: boolean       true while no real money moves
//   purchase({ slug, title, price, currency }) -> Promise<
//     { status: 'paid', receipt } | { status: 'cancelled' } | { status: 'failed', error }>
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
  /** confirm: async ({slug,title,price,currency}) => boolean; shows the "test purchase" sheet. */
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
        slug: item.slug,
        price: item.price,
        currency: item.currency,
        at: this.now(),
      },
    };
  }
}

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

/** Runs a purchase and records it. Returns the provider result. */
export async function buyStory({ provider, store, story }) {
  if (store.has(story.slug)) return { status: 'paid', receipt: store.get(story.slug), already: true };
  const result = await provider.purchase({
    slug: story.slug,
    title: story.title,
    price: story.price,
    currency: story.currency || 'star',
  });
  if (result.status === 'paid') store.add(story.slug, result.receipt);
  return result;
}
