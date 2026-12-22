// Reading plans: prices, monthly coins, upgrades now, downgrades and cancels later.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createWallet } from '../js/core/wallet.js';
import { TestPaymentProvider, buyCoins } from '../js/core/payments.js';
import {
  PLANS, PACKS, planById, planPrice, monthlyEquivalent, topUpBonus, addMonths,
  createPlanStore, changeKind, chargeFor, choosePlan, accruePlan, daysUntil,
  coinLadder, savingPct, centsPerCoin,
} from '../js/core/plans.js';

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const R = planById('reader').coins;
const A = planById('avid').coins;
const C = planById('collector').coins;

const T0 = Date.UTC(2026, 0, 31, 12); // 31 January: the month-end case on the very first step
const yes = new TestPaymentProvider({ confirm: async () => true });
const no = new TestPaymentProvider({ confirm: async () => false });

function setup() {
  const storage = fakeStorage();
  return { store: createPlanStore(storage), wallet: createWallet(storage, { now: () => T0 }) };
}

test('prices: yearly is ten months, plans grow in coins and bonus, one popular plan', () => {
  assert.equal(planPrice('avid', 'year'), 69.9);
  assert.equal(monthlyEquivalent('avid', 'year'), 5.83);
  assert.equal(planPrice('free', 'year'), 0);
  for (let i = 1; i < PLANS.length; i++) {
    assert.ok(PLANS[i].coins > PLANS[i - 1].coins);
    assert.ok(PLANS[i].bonus >= PLANS[i - 1].bonus);
    assert.ok(PLANS[i].coins / PLANS[i].month >= PLANS[i - 1].coins / (PLANS[i - 1].month || Infinity), 'bigger plans give more coins per dollar');
  }
  assert.equal(PLANS.filter((p) => p.popular).length, 1);
  for (let i = 1; i < PACKS.length; i++) assert.ok(PACKS[i].coins / PACKS[i].price > PACKS[i - 1].coins / PACKS[i - 1].price);
  assert.equal(planById('nope').id, 'free');
  assert.equal(topUpBonus('free', 150), 0);
  assert.equal(topUpBonus('avid', 200), 40);
  assert.equal(topUpBonus('collector', 55), 16);
});

test('the coin ladder: every step from the smallest pack to the biggest plan makes a coin cheaper', () => {
  const ladder = coinLadder();
  assert.equal(ladder.length, PACKS.length + PLANS.filter((p) => p.month > 0).length);
  for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i].cents < ladder[i - 1].cents, `${ladder[i].id} beats ${ladder[i - 1].id}`);
  assert.equal(ladder[0].saving, 0, 'the smallest pack is the base');
  assert.ok(ladder.at(-1).saving > 30);
  assert.equal(centsPerCoin(1, 0), 0);
  assert.equal(savingPct(PACKS[0].price, PACKS[0].coins), 0);
});

test('addMonths keeps to the calendar and clamps month ends', () => {
  assert.equal(new Date(addMonths(T0, 1)).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(new Date(addMonths(T0, 2)).toISOString().slice(0, 10), '2026-03-31');
  assert.equal(new Date(addMonths(T0, 12)).toISOString().slice(0, 10), '2027-01-31');
  assert.equal(daysUntil(T0 + 86400000 * 2.5, T0), 3);
  assert.equal(daysUntil(T0 - 1, T0), 0);
});

test('a first plan: intro price, coins at once, a cancelled checkout changes nothing', async () => {
  const { store, wallet } = setup();
  assert.equal(chargeFor(store.get(), 'reader', 'month'), 0.99, 'first month at the intro price');
  assert.equal(chargeFor(store.get(), 'reader', 'year'), 29.9, 'no intro on yearly');
  assert.equal((await choosePlan({ provider: no, store, wallet, planId: 'reader', now: T0 })).status, 'cancelled');
  assert.equal(store.get().plan, 'free');
  assert.equal(wallet.balance(), 0);
  const r = await choosePlan({ provider: yes, store, wallet, planId: 'reader', now: T0 });
  assert.equal(r.status, 'paid');
  assert.equal(r.kind, 'start');
  assert.equal(r.price, 0.99);
  assert.equal(wallet.balance(), R);
  assert.equal(wallet.history()[0].kind, 'plan');
  const st = store.get();
  assert.equal(st.plan, 'reader');
  assert.equal(st.usedIntro, true);
  assert.equal(new Date(st.renewsAt).toISOString().slice(0, 10), '2026-02-28');
  assert.equal(chargeFor(st, 'avid', 'month'), 6.99, 'the intro is once');
});

test('monthly coins arrive each month and roll over; renewals keep going', async () => {
  const { store, wallet } = setup();
  await choosePlan({ provider: yes, store, wallet, planId: 'avid', now: T0 });
  assert.equal(accruePlan({ store, wallet, now: T0 + 1000 }), 0, 'nothing due yet');
  const threeMonths = addMonths(T0, 3) + 1000;
  assert.equal(accruePlan({ store, wallet, now: threeMonths }), A * 3);
  assert.equal(wallet.balance(), A * 4, 'unused coins stay');
  assert.equal(accruePlan({ store, wallet, now: threeMonths }), 0, 'calling again drops nothing twice');
  assert.ok(store.get().renewsAt > threeMonths);
});

test('a yearly plan drops coins monthly and renews after twelve months', async () => {
  const { store, wallet } = setup();
  const r = await choosePlan({ provider: yes, store, wallet, planId: 'reader', billing: 'year', now: T0 });
  assert.equal(r.price, 29.9);
  const yearOn = addMonths(T0, 12);
  assert.equal(store.get().renewsAt, yearOn);
  accruePlan({ store, wallet, now: yearOn - 1000 });
  assert.equal(wallet.balance(), R * 12);
  accruePlan({ store, wallet, now: yearOn + 1000 });
  assert.equal(wallet.balance(), R * 13);
  assert.equal(store.get().renewsAt, addMonths(yearOn, 12));
});

test('upgrades start now; downgrades and cancels wait for the end of the period', async () => {
  const { store, wallet } = setup();
  await choosePlan({ provider: yes, store, wallet, planId: 'reader', now: T0 });
  assert.equal(changeKind(store.get(), 'reader', 'month'), 'current');
  assert.equal(changeKind(store.get(), 'reader', 'year'), 'upgrade');
  assert.equal(changeKind(store.get(), 'collector', 'month'), 'upgrade');
  const later = T0 + 86400000 * 5;
  const up = await choosePlan({ provider: yes, store, wallet, planId: 'collector', now: later });
  assert.equal(up.kind, 'upgrade');
  assert.equal(wallet.balance(), R + C);
  assert.equal(store.get().renewsAt, addMonths(later, 1), 'a new period from today');

  const down = await choosePlan({ provider: no, store, wallet, planId: 'reader', now: later });
  assert.equal(down.kind, 'later', 'a smaller plan never goes through the checkout');
  assert.equal(store.get().plan, 'collector');
  assert.equal(store.get().next, 'reader:month');
  assert.equal(changeKind(store.get(), 'collector', 'month'), 'resume');
  accruePlan({ store, wallet, now: addMonths(later, 1) + 1000 });
  assert.equal(store.get().plan, 'reader', 'switched at renewal');
  assert.equal(wallet.balance(), R + C + R);

  const c = await choosePlan({ provider: yes, store, wallet, planId: 'free', now: addMonths(later, 1) + 2000 });
  assert.equal(c.kind, 'cancel');
  assert.equal(store.get().plan, 'reader', 'still on the plan until the period ends');
  assert.ok(store.get().cancelAt > 0);
  await choosePlan({ provider: yes, store, wallet, planId: 'reader', now: addMonths(later, 1) + 3000 });
  assert.equal(store.get().cancelAt, 0, 'choosing it again keeps it');
  await choosePlan({ provider: yes, store, wallet, planId: 'free', now: addMonths(later, 1) + 4000 });
  const before = wallet.balance();
  accruePlan({ store, wallet, now: addMonths(later, 2) + 1000 });
  assert.equal(store.get().plan, 'free');
  assert.equal(wallet.balance(), before, 'no coins after the cancel took effect, and none taken away');
  assert.equal(changeKind(store.get(), 'free', 'month'), 'current');
});

test('top-ups get the plan bonus on top', async () => {
  const { store, wallet } = setup();
  await choosePlan({ provider: yes, store, wallet, planId: 'avid', now: T0 });
  const plan = store.get().plan;
  const r = await buyCoins({ provider: yes, wallet, coins: 200, price: 2.99, bonus: topUpBonus(plan, 200) });
  assert.equal(r.coins, 240);
  assert.equal(wallet.balance(), A + 240);
  assert.equal(wallet.history()[0].bonus, 40);
});

test('a broken plan record reads as free', () => {
  const storage = fakeStorage();
  storage.setItem('pagelark:plan', '{"plan":"gold","billing":"weekly"}');
  const st = createPlanStore(storage).get();
  assert.equal(st.plan, 'free');
  assert.equal(st.billing, 'month');
  storage.setItem('pagelark:plan', 'not json');
  assert.equal(createPlanStore(storage).get().plan, 'free');
});
