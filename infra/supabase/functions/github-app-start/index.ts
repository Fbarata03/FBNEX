import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);

    const appSlug = Deno.env.get('GITHUB_APP_SLUG');
    if (!appSlug) return json({ error: 'GitHub App is not configured' }, 503);

    const state = crypto.randomUUID().replaceAll('-', '') +
      crypto.randomUUID().replaceAll('-', '');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const sb = serviceClient();
    const { error } = await sb.from('github_oauth_states').insert({
      state,
      owner_id: user.id,
      purpose: 'install',
      expires_at: expiresAt,
    });
    if (error) throw error;

    const url = `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new?state=${encodeURIComponent(state)}`;
    return json({ url });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not start GitHub App installation' }, 500);
  }
});
