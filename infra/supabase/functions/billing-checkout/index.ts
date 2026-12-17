// Starts a Stripe Checkout for a paid plan and returns its address. The dashboard sends the person there.
import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';
import { isPaidPlan, priceIds, stripeClient } from '../_shared/billing.ts';

const DASHBOARD = 'https://fbnex.com/apps/dashboard/';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);
    const prices = priceIds();
    if (!prices) return json({ error: 'Payments are not switched on yet. Write to us on the Help page to choose a plan.' }, 503);
    const { plan } = await req.json();
    if (!isPaidPlan(plan)) return json({ error: 'Choose Starter, Pro or Business.' }, 400);

    const sb = serviceClient();
    const { data: profile, error } = await sb.from('profiles').select('stripe_customer_id, stripe_subscription_id').eq('id', user.id).single();
    if (error) throw error;
    const stripe = stripeClient();
    // Someone who already pays changes plan in the Stripe customer portal, not with a second
    // subscription. Stripe is asked directly, in case a webhook has not arrived yet.
    const active = profile.stripe_customer_id
      ? (await stripe.subscriptions.list({ customer: profile.stripe_customer_id, status: 'active', limit: 1 })).data.length > 0
      : false;
    if (profile.stripe_customer_id && (active || profile.stripe_subscription_id)) {
      const portal = await stripe.billingPortal.sessions.create({ customer: profile.stripe_customer_id, return_url: `${DASHBOARD}#/plans` });
      return json({ url: portal.url });
    }
    let customer = profile.stripe_customer_id;
    if (!customer) {
      customer = (await stripe.customers.create({ email: user.email, metadata: { user_id: user.id } })).id;
      await sb.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: prices[plan], quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id } },
      allow_promotion_codes: true,
      success_url: `${DASHBOARD}#/plans?paid=1`,
      cancel_url: `${DASHBOARD}#/plans`,
    });
    return json({ url: session.url });
  } catch (error) {
    console.error('billing-checkout', error);
    return json({ error: 'Could not open the payment page. Try again in a moment.' }, 500);
  }
});
