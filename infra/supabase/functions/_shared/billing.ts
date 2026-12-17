// Stripe billing for the FBNEX plans. Secrets (Supabase Edge Function secrets, never in the repository):
//   STRIPE_SECRET_KEY        sk_live_..., rk_live_... (a restricted key with customers, subscriptions,
//                            Checkout, billing portal, invoices and payment methods) or sk_test_...
//   STRIPE_WEBHOOK_SECRET    whsec_... of the endpoint .../functions/v1/stripe-webhook
//   STRIPE_PRICE_STARTER, STRIPE_PRICE_PRO, STRIPE_PRICE_BUSINESS   price_... (monthly, EUR)
//   STRIPE_PRICE_STATIC_IP   price_... of the fixed outbound IP add-on (5 EUR monthly; optional)
//   STRIPE_PRICE_SITE, STRIPE_PRICE_SITE_YEAR   price_... of the Site plan (4 EUR monthly, 36 EUR
//                            yearly; optional: until they are set the Site plan is not on sale)
// Without them the dashboard says payments are not switched on yet.
import Stripe from 'npm:stripe@17';

export const PAID_PLANS = ['site', 'starter', 'pro', 'business'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** Each plan's Stripe price (the Site plan also has a yearly one; '' while it is not sold). */
export type Prices = Record<PaidPlan, string> & { site_year: string };

/** The Stripe price of each paid plan, from the secrets; null when billing is not configured. */
export function priceIds(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): Prices | null {
  const required = {
    starter: env('STRIPE_PRICE_STARTER') ?? '',
    pro: env('STRIPE_PRICE_PRO') ?? '',
    business: env('STRIPE_PRICE_BUSINESS') ?? '',
  };
  if (!env('STRIPE_SECRET_KEY') || !Object.values(required).every(Boolean)) return null;
  return { ...required, site: env('STRIPE_PRICE_SITE') ?? '', site_year: env('STRIPE_PRICE_SITE_YEAR') ?? '' };
}

/** Every price that pays for a plan (not the add-ons). */
export const planPriceList = (prices: Prices) => Object.values(prices).filter(Boolean);

/** The fixed outbound IP add-on's price, or null when it is not sold yet. */
export const staticIpPrice = (env: (name: string) => string | undefined = (n) => Deno.env.get(n)) => env('STRIPE_PRICE_STATIC_IP') || null;

/** Whether any subscription still running includes the given price (an add-on). */
export function hasActivePrice(subscriptions: SubscriptionLike[], priceId: string | null): boolean {
  if (!priceId) return false;
  return subscriptions.some((s) => KEEPS_PLAN.includes(s.status) && s.items.data.some((i) => i.price?.id === priceId));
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
  prices: Prices,
): PaidPlan | 'free' {
  if (!KEEPS_PLAN.includes(subscription.status)) return 'free';
  const item = subscription.items.data[0] as { price?: { id: string }; plan?: { id: string } } | undefined;
  const priceId = item?.price?.id ?? item?.plan?.id;
  if (!priceId) return 'free';
  if (priceId === prices.site_year) return 'site';
  return PAID_PLANS.find((p) => prices[p] === priceId) ?? 'free';
}

/** Plans from cheapest to dearest, to pick the best when a customer has more than one subscription. */
const RANK: Record<PaidPlan | 'free', number> = { free: 0, site: 1, starter: 2, pro: 3, business: 4 };

type SubscriptionLike = { id: string; status: string; current_period_end?: number; items: { data: { price: { id: string }; current_period_end?: number }[] } };

/**
 * The plan a customer has from all their subscriptions (read from the Stripe API, so the shape is
 * the SDK's pinned version whatever the webhook endpoint's version is): the best paid plan among
 * the ones still active, with that subscription and its renewal date.
 */
export function bestPlan(subscriptions: SubscriptionLike[], prices: Prices) {
  let best: { plan: PaidPlan | 'free'; subscription: SubscriptionLike | null } = { plan: 'free', subscription: null };
  for (const subscription of subscriptions) {
    const plan = planForSubscription(subscription, prices);
    if (RANK[plan] > RANK[best.plan]) best = { plan, subscription };
  }
  const end = best.subscription ? (best.subscription.items.data[0]?.current_period_end ?? best.subscription.current_period_end) : undefined;
  return { ...best, renewsAt: end ? new Date(end * 1000).toISOString() : null };
}

/** Reads the customer's subscriptions from Stripe and saves the resulting plan on the account. */
// deno-lint-ignore no-explicit-any
export async function syncCustomer(stripe: Stripe, sb: any, userId: string, customer: string) {
  const prices = priceIds()!;
  const { data } = await stripe.subscriptions.list({ customer, status: 'all', limit: 20 });
  const result = bestPlan(data as unknown as SubscriptionLike[], prices);
  // Administrators keep their own plan (they test payments with their account).
  const { data: profile } = await sb.from('profiles').select('is_admin').eq('id', userId).single();
  if (!profile?.is_admin) {
    const { error } = await sb.rpc('apply_plan', { p_user: userId, p_plan: result.plan });
    if (error) throw error;
  }
  const ipPrice = staticIpPrice();
  await sb.from('profiles').update({
    stripe_customer_id: customer,
    stripe_subscription_id: result.subscription?.id ?? null,
    plan_renews_at: result.renewsAt,
    ...(ipPrice ? { static_ip: hasActivePrice(data as unknown as SubscriptionLike[], ipPrice) } : {}),
  }).eq('id', userId);
  return result;
}

export const isPaidPlan = (value: unknown): value is PaidPlan => PAID_PLANS.includes(value as PaidPlan);

/** A Stripe key without a permission says so (no secret in the text), so the owner can fix the key. */
export function stripeProblem(error: unknown): string | null {
  const e = error as { type?: string; message?: string };
  if (e?.type === 'StripePermissionError') {
    const needs = (e.message ?? '').match(/rak_[a-z_]+/g)?.join(', ') ?? 'a permission';
    return `Payments are not fully set up yet: the Stripe key is missing ${needs}. Write to us on the Help page.`;
  }
  if (e?.type === 'StripeAuthenticationError') return 'Payments are not fully set up yet: Stripe did not accept the key. Write to us on the Help page.';
  return null;
}
