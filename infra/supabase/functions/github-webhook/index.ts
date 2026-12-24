import { corsHeaders, json } from '../_shared/cors.ts';
import { serviceClient, sha256Hex } from '../_shared/github.ts';

async function verifySignature(payload: string, signature: string | null): Promise<boolean> {
  const secret = Deno.env.get('GITHUB_WEBHOOK_SECRET');
  if (!secret || !signature?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const hex = signature.slice(7);
  if (!/^[0-9a-f]{64}$/.test(hex)) return false;
  const given = new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16)));
  // WebCrypto verify compares in constant time, so the signature cannot be guessed byte by byte.
  return crypto.subtle.verify('HMAC', key, given, new TextEncoder().encode(payload));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const payload = await req.text();
  if (!await verifySignature(payload, req.headers.get('x-hub-signature-256'))) {
    return json({ error: 'Invalid webhook signature' }, 401);
  }

  const event = req.headers.get('x-github-event') ?? 'unknown';
  const deliveryId = req.headers.get('x-github-delivery');
  if (!deliveryId) return json({ error: 'Missing delivery id' }, 400);

  const sb = serviceClient();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(payload);
  } catch {
    return json({ error: 'Invalid JSON payload' }, 400);
  }
  const payloadHash = await sha256Hex(payload);

  const installation = body.installation as Record<string, unknown> | undefined;
  const webhookRepository = body.repository as Record<string, unknown> | undefined;
  const installationId = Number(installation?.id);
  const repositoryId = Number(webhookRepository?.id);
  const { data: existing } = await sb
    .from('github_webhook_deliveries')
    .select('delivery_id')
    .eq('delivery_id', deliveryId)
    .maybeSingle();
  if (existing) return json({ ignored: true, reason: 'duplicate delivery' });

  await sb.from('github_webhook_deliveries').insert({
    delivery_id: deliveryId,
    installation_id: Number.isInteger(installationId) ? installationId : null,
    repository_id: Number.isInteger(repositoryId) ? repositoryId : null,
    event,
    payload_sha256: payloadHash,
    status: 'received',
  });

  if (event !== 'push') {
    await sb.from('github_webhook_deliveries')
      .update({ status: 'ignored', processed_at: new Date().toISOString() })
      .eq('delivery_id', deliveryId);
    return json({ ignored: true });
  }

  try {
    if (body.deleted === true) throw new Error('Deleted branch push');
    const ref = String(body.ref ?? '');
    const repository = body.repository as Record<string, unknown>;
    const repoFullName = String(repository.full_name ?? '');
    const headCommit = body.head_commit as Record<string, unknown> | null;
    const commitSha = String(headCommit?.id ?? '');
    const commitMessage = String(headCommit?.message ?? 'GitHub push');

    const { data: repo, error: repoError } = await sb
      .from('github_repositories')
      .select('repo_id, owner_id, project_id, full_name, default_branch')
      .eq('repo_id', repositoryId)
      .eq('selected', true)
      .maybeSingle();
    if (repoError) throw repoError;
    if (!repo) {
      await sb.from('github_webhook_deliveries')
        .update({ status: 'ignored', processed_at: new Date().toISOString() })
        .eq('delivery_id', deliveryId);
      return json({ ignored: true, reason: 'repository not selected' });
    }

    if (ref !== `refs/heads/${repo.default_branch}`) {
      await sb.from('github_webhook_deliveries')
        .update({ status: 'ignored', processed_at: new Date().toISOString() })
        .eq('delivery_id', deliveryId);
      return json({ ignored: true, reason: 'not the default branch' });
    }

    // Every site of this owner built from the pushed repository is published, in any project: a
    // repository often holds a site and its API, published as two projects. Services of the linked
    // project without a repository of their own follow it too.
    const { data: ownerProjects, error: projectsError } = await sb
      .from('projects').select('id').eq('owner_id', repo.owner_id);
    if (projectsError) throw projectsError;
    const projectIds = (ownerProjects ?? []).map((p) => p.id);
    const { data: candidates, error: servicesError } = projectIds.length
      ? await sb.from('services').select('id, name, kind, repository, project_id').in('project_id', projectIds)
      : { data: [], error: null };
    if (servicesError) throw servicesError;
    const pushed = repoFullName.toLowerCase();
    const services = (candidates ?? []).filter((s) => ['web', 'worker'].includes(s.kind) && (s.repository
      ? s.repository.toLowerCase() === pushed
      : s.project_id === repo.project_id));

    let queued = 0;
    const refused: string[] = [];
    for (const service of services) {
      // Same rules as a deploy from the dashboard: approved account, within its service limit.
      const { error: allowedError } = await sb.rpc('check_deploy_allowed', { p_owner: repo.owner_id, p_service: service.id });
      if (allowedError) { refused.push(`${service.name}: ${allowedError.message}`); continue; }
      const normalizedSha = /^[0-9a-f]{7,40}$/i.test(commitSha)
        ? commitSha.toLowerCase()
        : null;
      const { error: deploymentError } = await sb.from('deployments').insert({
        service_id: service.id,
        status: 'queued',
        commit_sha: normalizedSha,
        commit_message: commitMessage.slice(0, 500),
      });
      if (deploymentError) throw deploymentError;
      await sb.from('services').update({ status: 'queued' }).eq('id', service.id);
      queued++;
    }

    await sb.from('github_webhook_deliveries')
      .update({ status: 'processed', processed_at: new Date().toISOString(), error: refused.length ? refused.join('; ').slice(0, 1000) : null })
      .eq('delivery_id', deliveryId);
    return json({ processed: true, deployments: queued, refused: refused.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing failed';
    await sb.from('github_webhook_deliveries')
      .update({ status: 'failed', error: message.slice(0, 1000), processed_at: new Date().toISOString() })
      .eq('delivery_id', deliveryId);
    return json({ error: message }, 500);
  }
});
