// The billing page inside the dashboard: the plan being paid, the next payment, the card on file
// and the invoices with their PDFs, read from Stripe for the signed-in account only.
import Stripe from 'npm:stripe@17';
import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';
import { priceIds, staticIpPrice, stripeClient , stripeProblem } from '../_shared/billing.ts';

const iso = (seconds?: number | null) => (seconds ? new Date(seconds * 1000).toISOString() : null);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);
    const prices = priceIds();
    if (!prices) return json({ enabled: false });
    const { data: profile, error } = await serviceClient().from('profiles').select('stripe_customer_id').eq('id', user.id).single();
    if (error) throw error;
    if (!profile.stripe_customer_id) return json({ enabled: true, subscriptions: [], invoices: [], card: null });

    const stripe = stripeClient();
    const customer = profile.stripe_customer_id;
    const [subs, invoices, cust] = await Promise.all([
      stripe.subscriptions.list({ customer, status: 'all', limit: 20, expand: ['data.default_payment_method'] }),
      stripe.invoices.list({ customer, limit: 12 }),
      stripe.customers.retrieve(customer, { expand: ['invoice_settings.default_payment_method'] }),
    ]);
    const names: Record<string, string> = { [prices.starter]: 'Starter', [prices.pro]: 'Pro', [prices.business]: 'Business' };
    if (prices.site) names[prices.site] = 'Site';
    if (prices.site_year) names[prices.site_year] = 'Site (yearly)';
    const ip = staticIpPrice();
    if (ip) names[ip] = 'Fixed outbound IP';

    const running = subs.data.filter((s) => ['active', 'trialing', 'past_due'].includes(s.status));
    const subscriptions = running.map((s) => {
      const item = s.items.data[0] as Stripe.SubscriptionItem & { current_period_end?: number };
      return {
        name: names[item?.price.id] ?? item?.price.nickname ?? 'Subscription',
        status: s.status,
        amount: (item?.price.unit_amount ?? 0) / 100,
        currency: item?.price.currency ?? 'eur',
        renews_at: iso(item?.current_period_end ?? (s as unknown as { current_period_end?: number }).current_period_end),
        cancel_at_period_end: s.cancel_at_period_end,
        trial_end: s.status === 'trialing' ? iso(s.trial_end) : null,
      };
    });
    // The card: the subscription's own, else the customer's default.
    const pm = (running.find((s) => s.default_payment_method)?.default_payment_method
      ?? (cust as Stripe.Customer).invoice_settings?.default_payment_method) as Stripe.PaymentMethod | null;
    const card = pm && typeof pm === 'object' && pm.card ? { brand: pm.card.brand, last4: pm.card.last4, exp: `${String(pm.card.exp_month).padStart(2, '0')}/${String(pm.card.exp_year).slice(-2)}` } : null;

    return json({
      enabled: true,
      subscriptions,
      card,
      invoices: invoices.data.map((i) => ({
        number: i.number, date: iso(i.created), total: (i.total ?? 0) / 100, currency: i.currency,
        status: i.status, pdf: i.invoice_pdf, url: i.hosted_invoice_url,
      })),
    });
  } catch (error) {
    console.error('billing-summary', error);
    return json({ error: stripeProblem(error) ?? 'Could not read your payments. Try again in a moment.' }, 500);
  }
});
