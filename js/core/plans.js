// Reading plans: a monthly or yearly subscription that drops coins into the wallet
// every month and adds a bonus to every top-up. Test-only, like everything that
// takes money here: the provider (payments.js) is the one door money would enter by.
//
// The rules, the way the plans page states them:
//   - A plan's coins arrive on the day it starts and then once a month, for yearly
//     plans too. Coins never expire: what is left over stays in the wallet.
//   - A yearly plan costs ten months: two months free.
//   - The first month of the first plan a reader takes costs `intro`, if the plan has one.
//   - Moving up starts the new plan at once (a new period, its coins at once).
//     Moving down or cancelling waits for the end of the paid period.
//   - Top-ups get the plan's bonus coins on top.

import { safeStorage } from './progress.js';

const KEY = 'pagelark:plan';

export const BILLINGS = ['month', 'year'];

/** Prices are in US dollars; they are what a real checkout would charge, and nothing is charged here. */
export const PLANS = [
  { id: 'free', month: 0, coins: 0, bonus: 0 },
  { id: 'reader', month: 2.99, intro: 0.99, coins: 250, bonus: 10 },
  { id: 'avid', month: 6.99, coins: 650, bonus: 20, popular: true },
  { id: 'collector', month: 14.99, coins: 1500, bonus: 30 },
];

/**
 * Coin packs, with what each would cost. The economy is one ladder: every step,
 * from the smallest pack to the biggest plan, makes a coin cheaper than the step
 * before it (tests/plans.test.mjs holds that), so a plan is never a worse deal
 * than buying the same coins in packs.
 */
export const PACKS = [
  { coins: 60, price: 0.99 },
  { coins: 200, price: 2.99 },
  { coins: 450, price: 6.49 },
  { coins: 1000, price: 12.99 },
];

/** What one coin costs, in cents, at a price for a number of coins. */
export const centsPerCoin = (price, coins) => (coins > 0 ? (price * 100) / coins : 0);

/** How much cheaper a coin is here than in the smallest pack, in whole per cent. */
export function savingPct(price, coins) {
  const base = centsPerCoin(PACKS[0].price, PACKS[0].coins);
  const here = centsPerCoin(price, coins);
  return here > 0 && here < base ? Math.floor((1 - here / base) * 100) : 0;
}

/** The ladder, cheapest coin last: each pack, then each paid plan's month. */
export function coinLadder() {
  return [
    ...PACKS.map((p) => ({ kind: 'pack', id: String(p.coins), coins: p.coins, price: p.price })),
    ...PLANS.filter((p) => p.month > 0).map((p) => ({ kind: 'plan', id: p.id, coins: p.coins, price: p.month })),
  ].map((x) => ({ ...x, cents: centsPerCoin(x.price, x.coins), saving: savingPct(x.price, x.coins) }));
}

export const YEAR_MONTHS_PAID = 10;
const DAY = 86400000;

export const planById = (id) => PLANS.find((p) => p.id === id) || PLANS[0];
const rank = (id) => PLANS.findIndex((p) => p.id === id);
const money = (x) => Math.round(x * 100) / 100;

/** What a plan costs for one billing period. */
export function planPrice(plan, billing = 'month') {
  const p = typeof plan === 'string' ? planById(plan) : plan;
  return billing === 'year' ? money(p.month * YEAR_MONTHS_PAID) : p.month;
}

/** The yearly price spread over twelve months, for "$5.83 / mo, billed yearly". */
export function monthlyEquivalent(plan, billing = 'month') {
  const p = typeof plan === 'string' ? planById(plan) : plan;
  return billing === 'year' ? money((p.month * YEAR_MONTHS_PAID) / 12) : p.month;
}

/** Bonus coins a top-up of `coins` earns on this plan. */
export function topUpBonus(planId, coins) {
  return Math.floor((Math.max(0, Math.floor(Number(coins) || 0)) * planById(planId).bonus) / 100);
}

/** A calendar month later, clamped to the month's last day (31 Jan → 28/29 Feb). */
export function addMonths(ts, n) {
  const d = new Date(ts);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

const FREE = { plan: 'free', billing: 'month', since: 0, drops: 0, renewsAt: 0, nextCoinsAt: 0, cancelAt: 0, next: '', usedIntro: false };

export function createPlanStore(storage) {
  const s = safeStorage(storage);
  const load = () => {
    try {
      const v = JSON.parse(s.getItem(KEY) || 'null');
      if (!v || typeof v !== 'object') return { ...FREE };
      const out = { ...FREE, ...v };
      if (!PLANS.some((p) => p.id === out.plan)) out.plan = 'free';
      if (!BILLINGS.includes(out.billing)) out.billing = 'month';
      return out;
    } catch {
      return { ...FREE };
    }
  };
  return {
    get: load,
    set: (v) => s.setItem(KEY, JSON.stringify({ ...load(), ...v })),
    clear: () => s.removeItem(KEY),
  };
}

/** The intro price applies to a first plan, paid monthly, when the plan has one. */
export function introApplies(state, plan, billing) {
  const p = typeof plan === 'string' ? planById(plan) : plan;
  return Boolean(p.intro) && billing === 'month' && !state.usedIntro && state.plan === 'free';
}

/** What the next charge for this choice would be: the intro price or the full one. */
export function chargeFor(state, plan, billing) {
  const p = typeof plan === 'string' ? planById(plan) : plan;
  return introApplies(state, p, billing) ? p.intro : planPrice(p, billing);
}

/**
 * What choosing `planId` with `billing` does from the current state:
 *   'current'  nothing to do
 *   'start'    a first paid plan, paid now
 *   'upgrade'  a bigger plan (or the same plan billed yearly), paid now, starts now
 *   'later'    a smaller plan or monthly billing, from the end of the paid period
 *   'cancel'   back to free at the end of the paid period
 *   'resume'   the current plan again, dropping a booked change or cancel
 */
export function changeKind(state, planId, billing) {
  if (planId === state.plan && (planId === 'free' || billing === state.billing)) {
    return planId !== 'free' && (state.next || state.cancelAt) ? 'resume' : 'current';
  }
  if (planId === 'free') return state.plan === 'free' ? 'current' : 'cancel';
  if (state.plan === 'free') return 'start';
  if (rank(planId) > rank(state.plan)) return 'upgrade';
  if (planId === state.plan && billing === 'year') return 'upgrade';
  return 'later';
}

/**
 * Takes the plan through the provider. A paid start or upgrade begins a new period
 * now and drops the plan's coins at once; a smaller plan or a cancel is booked for
 * the end of the period. Returns { status, kind, coins?, receipt? }.
 */
export async function choosePlan({ provider, store, wallet, planId, billing = 'month', now = Date.now(), title = '' }) {
  const state = store.get();
  const plan = planById(planId);
  const kind = changeKind(state, plan.id, billing);
  if (kind === 'current') return { status: 'current', kind };
  if (kind === 'resume') {
    store.set({ cancelAt: 0, next: '' });
    return { status: 'done', kind };
  }
  if (kind === 'cancel') {
    store.set({ cancelAt: state.renewsAt, next: '' });
    return { status: 'done', kind, at: state.renewsAt };
  }
  if (kind === 'later') {
    store.set({ next: `${plan.id}:${billing}`, cancelAt: 0 });
    return { status: 'done', kind, at: state.renewsAt };
  }
  const price = chargeFor(state, plan, billing);
  const r = await provider.purchase({ sku: `plan-${plan.id}-${billing}`, title, kind: 'plan', plan: plan.id, billing, price, currency: 'USD', coins: plan.coins });
  if (r.status !== 'paid') return { ...r, kind };
  const intro = introApplies(state, plan, billing);
  store.set({
    plan: plan.id, billing, since: now, drops: 1,
    renewsAt: addMonths(now, billing === 'year' ? 12 : 1),
    nextCoinsAt: addMonths(now, 1),
    cancelAt: 0, next: '',
    usedIntro: state.usedIntro || intro,
  });
  wallet.topUp(plan.coins, { kind: 'plan', plan: plan.id, billing, receipt: r.receipt?.id, test: provider.isTest !== false });
  return { status: 'paid', kind, coins: plan.coins, price, receipt: r.receipt };
}

/**
 * Brings the plan up to `now`: drops each month's coins that came due, renews the
 * period (a test renewal charges nothing), and applies a booked change or cancel at
 * the end of the period. Safe to call on every page view. Returns coins dropped.
 */
export function accruePlan({ store, wallet, now = Date.now(), max = 36 }) {
  let st = store.get();
  let dropped = 0;
  if (st.plan === 'free' || !st.nextCoinsAt || now < st.nextCoinsAt) return 0;
  // Coin days count from the start of the period (31 Jan, 28 Feb, 31 Mar), so a
  // short month never pulls the following ones earlier.
  for (let i = 0; i < max && st.plan !== 'free' && st.nextCoinsAt && now >= st.nextCoinsAt; i++) {
    const at = st.nextCoinsAt;
    if (at >= st.renewsAt) {
      // the end of a paid period: cancel, switch, or renew
      if (st.cancelAt) {
        st = { ...st, plan: 'free', billing: 'month', renewsAt: 0, nextCoinsAt: 0, cancelAt: 0, next: '', drops: 0 };
        break;
      }
      if (st.next) {
        const [id, billing] = st.next.split(':');
        st = { ...st, plan: planById(id).id, billing: BILLINGS.includes(billing) ? billing : 'month', next: '' };
      }
      const start = st.renewsAt;
      st = { ...st, since: start, drops: 0, renewsAt: addMonths(start, st.billing === 'year' ? 12 : 1) };
    }
    const coins = planById(st.plan).coins;
    wallet.topUp(coins, { kind: 'plan', plan: st.plan, billing: st.billing, renewal: true, test: true, at });
    dropped += coins;
    const drops = (st.drops || 0) + 1;
    st = { ...st, drops, nextCoinsAt: addMonths(st.since, drops) };
  }
  store.set(st);
  return dropped;
}

/** Days left until a timestamp, rounded up, never below zero. */
export const daysUntil = (ts, now = Date.now()) => Math.max(0, Math.ceil((ts - now) / DAY));
