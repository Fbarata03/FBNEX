import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, userClient } from '../_shared/github.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required' }, 401);
    const body = await req.json();
    const repoId = Number(body.repo_id);
    const selected = Boolean(body.selected);
    const projectId = body.project_id ? String(body.project_id) : null;
    if (!Number.isInteger(repoId) || repoId <= 0) {
      return json({ error: 'Invalid repository' }, 400);
    }

    const authorization = req.headers.get('Authorization') ?? '';
    const sb = userClient(authorization.slice(7));
    const { error } = await sb
      .from('github_repositories')
      .update({ selected, project_id: selected ? projectId : null })
      .eq('repo_id', repoId);
    if (error) throw error;
    return json({ repository_id: repoId, selected, project_id: projectId });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not save repository selection' }, 500);
  }
});
