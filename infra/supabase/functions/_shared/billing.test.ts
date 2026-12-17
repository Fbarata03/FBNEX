// Which FBNEX plan a Stripe subscription gives, and when billing counts as switched on.
// Run: deno test --node-modules-dir=auto infra/supabase/functions/_shared/billing.test.ts
import { planForSubscription, priceIds } from './billing.ts';

const prices = { starter: 'price_s', pro: 'price_p', business: 'price_b' };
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

Deno.test('an unknown price never grants a paid plan', () => {
  assertEquals(planForSubscription(sub('active', 'price_other'), prices), 'free');
});

Deno.test('billing is on only with the secret key and all three prices', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name];
  assertEquals(priceIds(env({ STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b', STRIPE_PRICE_BUSINESS: 'c' })), null);
  assertEquals(priceIds(env({ STRIPE_SECRET_KEY: 'sk', STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b' })), null);
  assertEquals(priceIds(env({ STRIPE_SECRET_KEY: 'sk', STRIPE_PRICE_STARTER: 'a', STRIPE_PRICE_PRO: 'b', STRIPE_PRICE_BUSINESS: 'c' }))?.pro, 'b');
});
