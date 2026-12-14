import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, installationAccessToken, serviceClient } from '../_shared/github.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);

    const sb = serviceClient();
    const { data: installations, error: installationsError } = await sb
      .from('github_installations')
      .select('installation_id, account_login, account_type, status')
      .eq('owner_id', user.id)
      .eq('status', 'active');
    if (installationsError) throw installationsError;

    const repositories = [];
    for (const installation of installations ?? []) {
      const token = await installationAccessToken(installation.installation_id);
      let page = 1;
      while (true) {
        const response = await fetch(
          `https://api.github.com/installation/repositories?per_page=100&page=${page}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28',
            },
          },
        );
        if (!response.ok) throw new Error(`GitHub repositories ${response.status}: ${await response.text()}`);
        const payload = await response.json();
        for (const repo of payload.repositories ?? []) {
          const row = {
            repo_id: repo.id,
            installation_id: installation.installation_id,
            owner_id: user.id,
            full_name: repo.full_name,
            default_branch: repo.default_branch ?? 'main',
            private: Boolean(repo.private),
          };
          const { error } = await sb
            .from('github_repositories')
            .upsert(row, { onConflict: 'repo_id' });
          if (error) throw error;
          repositories.push(row);
        }
        if (!payload.repositories || payload.repositories.length < 100) break;
        page++;
      }
    }

    const { data: saved, error: savedError } = await sb
      .from('github_repositories')
      .select('repo_id, installation_id, project_id, full_name, default_branch, private, selected')
      .eq('owner_id', user.id)
      .order('full_name');
    if (savedError) throw savedError;

    return json({ installations: installations ?? [], repositories: saved ?? repositories });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not load repositories' }, 500);
  }
});
