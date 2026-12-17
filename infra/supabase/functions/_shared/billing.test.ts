// Which FBNEX plan a Stripe subscription gives, and when billing counts as switched on.
// Run: deno test --node-modules-dir=auto infra/supabase/functions/_shared/billing.test.ts
import { bestPlan, hasActivePrice, planForSubscription, priceIds } from './billing.ts';

const prices = { site: 'price_w', site_year: 'price_wy', starter: 'price_s', pro: 'price_p', business: 'price_b' };
const sub = (status: string, price: string) => ({ status, items: { data: [{ price: { id: price } }] } });

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`expected ${expected}, got ${actual}`);
}

Deno.test('an active subscription gives the plan of its price', () => {
  assertEquals(planForSubscription(sub('active', 'price_p'), prices), 'pro');
  assertEquals(planForSubscription(sub('trialing', 'price_b'), prices), 'business');
});

Deno.test('a card being retried keeps the plan; cancelled or unpaid goes to Free', () => {
  assertEquals(planForSubscription(sub('past_due', 'price_s'), prices), 'starter');
  for (const status of ['canceled', 'unpaid', 'incomplete_expired', 'incomplete']) {
    assertEquals(planForSubscription(sub(status, 'price_s'), prices), 'free');
  }
});

Deno.test('the Site plan comes from its monthly or its yearly price, and ranks below Starter', () => {
  assertEquals(planForSubscription(sub('trialing', 'price_w'), prices), 'site');
  assertEquals(planForSubscription(sub('active', 'price_wy'), prices), 'site');
  const s = (id: string, price: string) => ({ id, status: 'active', items: { data: [{ price: { id: price } }] } });
  assertEquals(bestPlan([s('a', 'price_wy'), s('b', 'price_s')], prices).plan, 'starter');
  // Not on sale yet: no price set, and an empty id never matches a subscription.
  assertEquals(planForSubscription(sub('active', ''), { ...prices, site: '', site_year: '' }), 'free');
});

Deno.test('an unknown price never grants a paid plan', () => {
  assertEquals(planForSubscription(sub('active', 'price_other'), prices), 'free');
});

Deno.test('billing is on only with the secret key and all three prices', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  assertEquals(priceIds(env({ STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b', STRIPE_PRICE_BUSINESS: 'c' })), null);
  assertEquals(priceIds(env({ STRIPE_SECRET_KEY: 'sk', STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b' })), null);
  assertEquals(priceIds(env({ STRIPE_SECRET_KEY: 'sk', STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b', STRIPE_PRICE_BUSINESS: 'c' }))?.pro, 'b');
  // The Site plan is optional: billing stays on without it, and it is simply not sold.
  assertEquals(priceIds(env({ STRIPE_SECRET_KEY: 'sk', STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b', STRIPE_PRICE_BUSINESS: 'c' }))?.site, '');
});

Deno.test('with several subscriptions the best active plan wins, with its renewal date', () => {
  const s = (id: string, status: string, price: string, end?: number) => ({ id, status, items: { data: [{ price: { id: price }, current_period_end: end }] } });
  const best = bestPlan([s('sub_1', 'active', 'price_s', 100), s('sub_2', 'active', 'price_p', 1_900_000_000), s('sub_3', 'canceled', 'price_b')], prices);
  assertEquals(best.plan, 'pro');
  assertEquals(best.subscription?.id, 'sub_2');
  assertEquals(best.renewsAt, new Date(1_900_000_000 * 1000).toISOString());
  assertEquals(bestPlan([s('sub_4', 'canceled', 'price_b')], prices).plan, 'free');
  assertEquals(bestPlan([], prices).renewsAt, null);
});

Deno.test('the fixed IP add-on counts only while its subscription runs', () => {
  const s = (status: string, price: string) => ({ id: 'x', status, items: { data: [{ price: { id: price } }] } });
  assertEquals(hasActivePrice([s('active', 'price_ip')], 'price_ip'), true);
  assertEquals(hasActivePrice([s('canceled', 'price_ip'), s('active', 'price_p')], 'price_ip'), false);
  assertEquals(hasActivePrice([s('active', 'price_ip')], null), false);
  assertEquals(bestPlan([s('active', 'price_ip')], prices).plan, 'free'); // the add-on alone is not a plan
});
