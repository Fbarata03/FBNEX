// Stripe tells FBNEX when a subscription starts, changes or ends; the account's plan follows it.
// Every request is verified with the endpoint's signing secret before anything changes.
import Stripe from 'npm:stripe@17';
import { json } from '../_shared/cors.ts';
import { serviceClient } from '../_shared/github.ts';
import { priceIds, stripeClient, syncCustomer } from '../_shared/billing.ts';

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

  // The event only says "something changed": the plan comes from all the customer's subscriptions,
  // read from the Stripe API, so the payload's API version and the events' order do not matter.
  try {
    const result = await syncCustomer(stripeClient(), sb, userId, customer);
    return json({ received: true, plan: result.plan });
  } catch (error) {
    console.error('stripe-webhook', error);
    return json({ error: 'Could not update the plan' }, 500);
  }
});
