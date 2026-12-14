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
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return signature.slice(7).length === expected.length &&
    signature.slice(7).split('').every((char, index) => char === expected[index]);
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
      .select('repo_id, project_id, full_name, default_branch')
      .eq('repo_id', repositoryId)
      .eq('selected', true)
      .maybeSingle();
    if (repoError) throw repoError;
    if (!repo?.project_id) {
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

    const { data: services, error: servicesError } = await sb
      .from('services')
      .select('id, name, repository')
      .eq('project_id', repo.project_id);
    if (servicesError) throw servicesError;

    let queued = 0;
    for (const service of services ?? []) {
      if (service.repository && service.repository !== repoFullName) continue;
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
      .update({ status: 'processed', processed_at: new Date().toISOString() })
      .eq('delivery_id', deliveryId);
    return json({ processed: true, deployments: queued });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing failed';
    await sb.from('github_webhook_deliveries')
      .update({ status: 'failed', error: message.slice(0, 1000), processed_at: new Date().toISOString() })
      .eq('delivery_id', deliveryId);
    return json({ error: message }, 500);
  }
});
