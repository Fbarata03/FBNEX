import { corsHeaders } from '../_shared/cors.ts';
import { githubAppFetch, serviceClient } from '../_shared/github.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const sb = serviceClient();
  const dashboardUrl = Deno.env.get('GITHUB_APP_DASHBOARD_URL') ??
    'https://fbarata03.github.io/FBNEX/apps/dashboard/';

  try {
    const url = new URL(req.url);
    const state = url.searchParams.get('state');
    const installationId = Number(url.searchParams.get('installation_id'));
    if (!state || !Number.isInteger(installationId) || installationId <= 0) {
      throw new Error('Invalid GitHub App callback');
    }

    const now = new Date().toISOString();
    const { data: oauthState, error: stateError } = await sb
      .from('github_oauth_states')
      .select('owner_id, expires_at, used_at')
      .eq('state', state)
      .maybeSingle();
    if (stateError) throw stateError;
    if (!oauthState || oauthState.used_at || oauthState.expires_at < now) {
      throw new Error('GitHub installation state is invalid or expired');
    }

    const installation = await githubAppFetch(`/app/installations/${installationId}`);
    const account = installation.account;
    const accountType = account?.type === 'Organization' ? 'Organization' : 'User';
    const accountLogin = account?.login;
    if (!accountLogin) throw new Error('GitHub did not return the installation account');

    const { error: installationError } = await sb.from('github_installations').upsert({
      installation_id: installationId,
      owner_id: oauthState.owner_id,
      account_login: accountLogin,
      account_type: accountType,
      status: 'active',
    }, { onConflict: 'installation_id' });
    if (installationError) throw installationError;

    const { error: stateUpdateError } = await sb
      .from('github_oauth_states')
      .update({ used_at: now })
      .eq('state', state);
    if (stateUpdateError) throw stateUpdateError;

    return Response.redirect(`${dashboardUrl}#/settings?github=connected`, 302);
  } catch (error) {
    const message = encodeURIComponent(error instanceof Error ? error.message : 'GitHub connection failed');
    return Response.redirect(`${dashboardUrl}#/settings?github=error&message=${message}`, 302);
  }
});
