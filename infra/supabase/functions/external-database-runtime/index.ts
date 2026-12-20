import { corsHeaders, json } from '../_shared/cors.ts';
import { serviceClient } from '../_shared/github.ts';
import {
  decryptConnectionString,
  encryptionKeyFromBase64,
  parsePostgresUrl,
  resolvePublicAddresses,
} from '../_shared/external-database.ts';
import { canReadExternalDatabaseConnections } from '../_shared/external-database-runtime.ts';

const encoder = new TextEncoder();

function sameSecret(actual: string, expected: string): boolean {
  const left = encoder.encode(actual);
  const right = encoder.encode(expected);
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) difference |= left[i] ^ right[i];
  return difference === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const suppliedKey = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const authorized = serviceKey && sameSecret(suppliedKey, serviceKey)
      ? true
      : await canReadExternalDatabaseConnections(suppliedKey, Deno.env.get('SUPABASE_URL') ?? '');
    if (!authorized) return json({ error: 'Authentication required.' }, 401);

    const body = await req.json();
    const projectId = body && typeof body.project_id === 'string' ? body.project_id : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
      return json({ error: 'Project id is invalid.' }, 400);
    }

    const { data, error } = await serviceClient().from('external_database_connections')
      .select('encrypted_connection_string')
      .eq('project_id', projectId)
      .maybeSingle();
    if (error) throw new Error('External database lookup failed.');
    if (!data) return json({ connection_string: null });
    const connectionString = await decryptConnectionString(
      data.encrypted_connection_string,
      encryptionKeyFromBase64(Deno.env.get('EXTERNAL_DATABASE_ENCRYPTION_KEY')),
    );
    const parsedUrl = parsePostgresUrl(connectionString);
    await resolvePublicAddresses(parsedUrl.hostname);
    return json({ connection_string: connectionString });
  } catch (error) {
    console.error('external-database-runtime request failed', error instanceof Error ? error.name : 'unknown error');
    return json({ error: 'Could not load external database settings.' }, 500);
  }
});
