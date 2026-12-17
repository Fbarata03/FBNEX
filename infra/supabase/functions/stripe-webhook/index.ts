// Stripe tells FBNEX when a subscription starts, changes or ends; the account's plan follows it.
// Every request is verified with the endpoint's signing secret before anything changes.
import Stripe from 'npm:stripe@17';
import { json } from '../_shared/cors.ts';
import { serviceClient } from '../_shared/github.ts';
import { planForSubscription, priceIds, stripeClient } from '../_shared/billing.ts';

const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  const prices = priceIds();
  if (!secret || !prices) return json({ error: 'Billing is not configured' }, 503);

  let event: Stripe.Event;
  try {
    event = await stripeClient().webhooks.constructEventAsync(
      await req.text(), req.headers.get('Stripe-Signature') ?? '', secret, undefined, cryptoProvider,
    );
  } catch {
    return json({ error: 'Invalid signature' }, 400);
  }

  if (!['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type)) {
    return json({ received: true });
  }
  const subscription = event.data.object as Stripe.Subscription;
  const customer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  const sb = serviceClient();
  // The account: the id saved on the subscription, or the one that owns the Stripe customer.
  let userId = subscription.metadata?.user_id ?? null;
  if (!userId) {
    const { data } = await sb.from('profiles').select('id').eq('stripe_customer_id', customer).maybeSingle();
    userId = data?.id ?? null;
  }
  if (!userId) return json({ error: 'Unknown customer' }, 404);

  const plan = event.type === 'customer.subscription.deleted' ? 'free' : planForSubscription(subscription, prices);
  const { error: planError } = await sb.rpc('apply_plan', { p_user: userId, p_plan: plan });
  if (planError) return json({ error: planError.message }, 500);
  const periodEnd = subscription.current_period_end; // stripe@17 pins an API version that keeps it on the subscription
  await sb.from('profiles').update({
    stripe_customer_id: customer,
    stripe_subscription_id: plan === 'free' ? null : subscription.id,
    plan_renews_at: plan === 'free' || !periodEnd ? null : new Date(periodEnd * 1000).toISOString(),
  }).eq('id', userId);
  return json({ received: true, plan });
});
