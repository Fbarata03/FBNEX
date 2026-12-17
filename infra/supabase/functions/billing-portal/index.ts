// Opens the Stripe customer portal: change plan, update the card, see invoices or cancel.
import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';
import { priceIds, stripeClient, syncCustomer , stripeProblem } from '../_shared/billing.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);
    if (!priceIds()) return json({ error: 'Payments are not switched on yet.' }, 503);
    const { data: profile, error } = await serviceClient().from('profiles').select('stripe_customer_id, display_name').eq('id', user.id).single();
    if (error) throw error;
    if (!profile.stripe_customer_id) return json({ error: 'You have no payments yet. Choose a plan first.' }, 400);
    // Opening the portal also re-reads the subscriptions, so the plan shown is always Stripe's.
    await syncCustomer(stripeClient(), serviceClient(), user.id, profile.stripe_customer_id);
    // The portal greets the customer by name ("Olá, Ana"); older customers were created without one.
    // Invoices, receipts and the portal in Portuguese, greeting the customer by name.
    await stripeClient().customers.update(profile.stripe_customer_id, { preferred_locales: ['pt-PT'], ...(profile.display_name ? { name: profile.display_name } : {}) });
    const portal = await stripeClient().billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      return_url: 'https://fbnex.com/apps/dashboard/#/plans',
      locale: 'pt',
    });
    return json({ url: portal.url });
  } catch (error) {
    console.error('billing-portal', error);
    return json({ error: stripeProblem(error) ?? 'Could not open the billing page. Try again in a moment.' }, 500);
  }
});
