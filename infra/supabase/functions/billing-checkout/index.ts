// Starts a Stripe Checkout for a paid plan and returns its address. The dashboard sends the person there.
import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';
import { isPaidPlan, planPriceList, priceIds, staticIpPrice, stripeClient, stripeProblem } from '../_shared/billing.ts';

const DASHBOARD = 'https://fbnex.com/apps/dashboard/';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);
    const prices = priceIds();
    if (!prices) return json({ error: 'Payments are not switched on yet. Write to us on the Help page to choose a plan.' }, 503);
    const { plan, interval } = await req.json();
    const addOn = plan === 'static_ip';
    if (!isPaidPlan(plan) && !addOn) return json({ error: 'Choose Site, Starter, Pro or Business.' }, 400);
    // The Site plan is paid monthly (4 EUR) or yearly (36 EUR); the others monthly.
    const yearly = plan === 'site' && interval === 'year';
    const planPrice = addOn ? null : yearly ? prices.site_year : prices[plan as keyof typeof prices];
    if (!addOn && !planPrice) return json({ error: 'The Site plan is not on sale yet. Choose Starter, or write to us on the Help page.' }, 503);
    const ipPrice = staticIpPrice();
    if (addOn && !ipPrice) return json({ error: 'The fixed IP is not on sale yet. Write to us on the Help page.' }, 503);

    const sb = serviceClient();
    const { data: profile, error } = await sb.from('profiles').select('plan, static_ip, display_name, is_admin, trial_ends_at, stripe_customer_id, stripe_subscription_id').eq('id', user.id).single();
    if (error) throw error;
    // Administrators never pay: they see the customer's view with "View as customer" instead.
    if (profile.is_admin) return json({ error: 'Administrator accounts do not pay. Use "View as customer" on the Plans page to see what customers see.' }, 403);
    if (addOn && ((!isPaidPlan(profile.plan) && profile.plan !== 'trial') || profile.plan === 'site')) return json({ error: 'The fixed IP is added to Starter, Pro or Business. Choose one of them first.' }, 400);
    if (addOn && profile.static_ip) return json({ error: 'Your fixed IP is already active.' }, 400);
    const stripe = stripeClient();
    // Someone who already pays for a plan changes it in the Stripe customer portal, not with a
    // second subscription. Stripe is asked directly, in case a webhook has not arrived yet.
    const planPrices = planPriceList(prices);
    const activePlan = !addOn && profile.stripe_customer_id
      ? (await stripe.subscriptions.list({ customer: profile.stripe_customer_id, status: 'active', limit: 20 })).data
        .some((s) => s.items.data.some((i) => planPrices.includes(i.price.id)))
      : false;
    if (!addOn && profile.stripe_customer_id && (activePlan || profile.stripe_subscription_id)) {
      const portal = await stripe.billingPortal.sessions.create({ customer: profile.stripe_customer_id, return_url: `${DASHBOARD}#/plans` });
      return json({ url: portal.url });
    }
    let customer = profile.stripe_customer_id;
    if (!customer) {
      customer = (await stripe.customers.create({ email: user.email, name: profile.display_name ?? undefined, preferred_locales: ['pt-PT'], metadata: { user_id: user.id } })).id;
      await sb.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
    }
    // Site and Starter come with 7 free days, once per account and only with a card: Stripe charges on
    // day 8 unless the customer cancels. Pro and Business are paid at once. Accounts that had the old
    // card-less trial pay at once.
    const hadSubscription = (await stripe.subscriptions.list({ customer, status: 'all', limit: 1 })).data.length > 0;
    const trial = (plan === 'site' || plan === 'starter') && !hadSubscription && !profile.trial_ends_at;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: addOn ? ipPrice! : planPrice!, quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id }, ...(trial ? { trial_period_days: 7 } : {}) },
      payment_method_collection: 'always',
      allow_promotion_codes: true,
      locale: 'pt',
      success_url: `${DASHBOARD}#/plans/paid`,
      cancel_url: `${DASHBOARD}#/plans`,
    });
    return json({ url: session.url });
  } catch (error) {
    console.error('billing-checkout', error);
    return json({ error: stripeProblem(error) ?? 'Could not open the payment page. Try again in a moment.' }, 500);
  }
});
