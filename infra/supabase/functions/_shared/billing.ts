// Stripe billing for the FBNEX plans. Secrets (Supabase Edge Function secrets, never in the repository):
//   STRIPE_SECRET_KEY        sk_live_... or sk_test_...
//   STRIPE_WEBHOOK_SECRET    whsec_... of the endpoint .../functions/v1/stripe-webhook
//   STRIPE_PRICE_STARTER, STRIPE_PRICE_PRO, STRIPE_PRICE_BUSINESS   price_... (monthly, EUR)
// Without them the dashboard says payments are not switched on yet.
import Stripe from 'npm:stripe@17';

export const PAID_PLANS = ['starter', 'pro', 'business'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** The Stripe price of each paid plan, from the secrets; null when billing is not configured. */
export function priceIds(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): Record<PaidPlan, string> | null {
  const prices = {
    starter: env('STRIPE_PRICE_STARTER') ?? '',
    pro: env('STRIPE_PRICE_PRO') ?? '',
    business: env('STRIPE_PRICE_BUSINESS') ?? '',
  };
  return env('STRIPE_SECRET_KEY') && Object.values(prices).every(Boolean) ? prices : null;
}

export function stripeClient(): Stripe {
  return new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { httpClient: Stripe.createFetchHttpClient() });
}

/** Statuses in which the customer keeps the plan they pay for. */
const KEEPS_PLAN = ['active', 'trialing', 'past_due'];

/**
 * The FBNEX plan a subscription gives: the paid plan of its price while it is active (or briefly
 * past due, while Stripe retries the card), and Free once it is cancelled or unpaid.
 */
export function planForSubscription(
  subscription: { status: string; items: { data: { price: { id: string } }[] } },
  prices: Record<PaidPlan, string>,
): PaidPlan | 'free' {
  if (!KEEPS_PLAN.includes(subscription.status)) return 'free';
  const priceId = subscription.items.data[0]?.price.id;
  const plan = PAID_PLANS.find((p) => prices[p] === priceId);
  return plan ?? 'free';
}

export const isPaidPlan = (value: unknown): value is PaidPlan => PAID_PLANS.includes(value as PaidPlan);
