import { corsHeaders, json } from '../_shared/cors.ts';
import { authenticatedUser, serviceClient } from '../_shared/github.ts';
import {
  decryptConnectionString,
  encryptConnectionString,
  encryptionKeyFromBase64,
  ExternalDatabaseError,
  testPostgresConnection,
} from '../_shared/external-database.ts';

type JsonObject = Record<string, unknown>;

function requireObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ExternalDatabaseError('The request body is invalid.', 400);
  }
  return value as JsonObject;
}

function requiredString(value: unknown, message: string, maxLength: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw new ExternalDatabaseError(message, 400);
  }
  return value.trim();
}

function databaseFailure(error: { code?: string } | null) {
  if (!error) return;
  if (error.code === '23505') {
    throw new ExternalDatabaseError('Each project can have one external PostgreSQL connection.', 409);
  }
  if (error.code === '23514') {
    throw new ExternalDatabaseError('Check the connection name and try again.', 400);
  }
  if (error.code === '23503') {
    throw new ExternalDatabaseError('Project not found or you do not have access to it.', 404);
  }
  throw new Error('External database storage operation failed.');
}

async function ownedProject(sb: ReturnType<typeof serviceClient>, ownerId: string, projectId: string) {
  const { data, error } = await sb.from('projects').select('id').eq('id', projectId).eq('owner_id', ownerId).maybeSingle();
  databaseFailure(error);
  if (!data) throw new ExternalDatabaseError('Project not found or you do not have access to it.', 404);
}

async function ownedConnection(sb: ReturnType<typeof serviceClient>, ownerId: string, id: string) {
  const { data, error } = await sb.from('external_database_connections')
    .select('id, owner_id, project_id, encrypted_connection_string')
    .eq('id', id)
    .eq('owner_id', ownerId)
    .maybeSingle();
  databaseFailure(error);
  if (!data) throw new ExternalDatabaseError('Connection not found or you do not have access to it.', 404);
  return data;
}

async function consumeTestLimit(sb: ReturnType<typeof serviceClient>, ownerId: string) {
  const { data, error } = await sb.rpc('consume_external_database_test', { p_owner: ownerId });
  databaseFailure(error);
  if (data !== true) throw new ExternalDatabaseError('Too many connection tests. Try again in a minute.', 429);
}

async function publicConnections(sb: ReturnType<typeof serviceClient>, ownerId: string) {
  const [{ data: connections, error }, { data: projects, error: projectError }] = await Promise.all([
    sb.from('external_database_connections')
      .select('id, name, project_id, last_tested_at, last_test_status, created_at, updated_at')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false }),
    sb.from('projects').select('id, name').eq('owner_id', ownerId),
  ]);
  databaseFailure(error);
  databaseFailure(projectError);
  const projectNames = new Map<string, string>((projects ?? []).map((project: { id: string; name: string }) => [project.id, project.name]));
  return (connections ?? []).map((connection: {
    id: string;
    name: string;
    project_id: string;
    last_tested_at: string | null;
    last_test_status: string | null;
    created_at: string;
    updated_at: string;
  }) => ({
    ...connection,
    project_name: projectNames.get(connection.project_id) ?? '',
  }));
}

async function testSavedConnection(sb: ReturnType<typeof serviceClient>, ownerId: string, id: string) {
  await consumeTestLimit(sb, ownerId);
  const record = await ownedConnection(sb, ownerId, id);
  const connectionString = await decryptConnectionString(
    record.encrypted_connection_string,
    encryptionKeyFromBase64(Deno.env.get('EXTERNAL_DATABASE_ENCRYPTION_KEY')),
  );
  const testedAt = new Date().toISOString();
  try {
    await testPostgresConnection(connectionString);
  } catch (error) {
    const { error: updateError } = await sb.from('external_database_connections')
      .update({ last_tested_at: testedAt, last_test_status: 'failed' })
      .eq('id', record.id)
      .eq('owner_id', ownerId);
    databaseFailure(updateError);
    throw error;
  }
  const { error } = await sb.from('external_database_connections')
    .update({ last_tested_at: testedAt, last_test_status: 'passed' })
    .eq('id', record.id)
    .eq('owner_id', ownerId);
  databaseFailure(error);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  try {
    const user = await authenticatedUser(req);
    if (!user) return json({ error: 'Authentication required.' }, 401);
    let body: JsonObject;
    try {
      body = requireObject(await req.json());
    } catch (error) {
      if (error instanceof ExternalDatabaseError) throw error;
      throw new ExternalDatabaseError('The request body is invalid.', 400);
    }
    const sb = serviceClient();

    if (body.action === 'list') return json({ connections: await publicConnections(sb, user.id) });

    if (body.action === 'test') {
      if (typeof body.id === 'string' && !body.connection_string) {
        await testSavedConnection(sb, user.id, body.id);
      } else {
        await consumeTestLimit(sb, user.id);
        const projectId = requiredString(body.project_id, 'Choose a project for this database connection.', 64);
        await ownedProject(sb, user.id, projectId);
        await testPostgresConnection(body.connection_string);
      }
      return json({ ok: true });
    }

    if (body.action === 'create') {
      const name = requiredString(body.name, 'Enter a connection name.', 80);
      const projectId = requiredString(body.project_id, 'Choose a project for this database connection.', 64);
      const connectionString = requiredString(body.connection_string, 'Enter a PostgreSQL connection URL.', 4096);
      await ownedProject(sb, user.id, projectId);
      await consumeTestLimit(sb, user.id);
      await testPostgresConnection(connectionString);
      const encrypted = await encryptConnectionString(
        connectionString,
        encryptionKeyFromBase64(Deno.env.get('EXTERNAL_DATABASE_ENCRYPTION_KEY')),
      );
      const testedAt = new Date().toISOString();
      const { error } = await sb.from('external_database_connections').insert({
        owner_id: user.id,
        project_id: projectId,
        name,
        encrypted_connection_string: encrypted,
        last_tested_at: testedAt,
        last_test_status: 'passed',
      });
      databaseFailure(error);
      return json({ ok: true });
    }

    if (body.action === 'update') {
      const id = requiredString(body.id, 'Connection not found or you do not have access to it.', 64);
      const name = requiredString(body.name, 'Enter a connection name.', 80);
      const projectId = requiredString(body.project_id, 'Choose a project for this database connection.', 64);
      const record = await ownedConnection(sb, user.id, id);
      await ownedProject(sb, user.id, projectId);
      const { data: existing, error: existingError } = await sb.from('external_database_connections')
        .select('id')
        .eq('project_id', projectId)
        .neq('id', id)
        .maybeSingle();
      databaseFailure(existingError);
      if (existing) throw new ExternalDatabaseError('Each project can have one external PostgreSQL connection.', 409);

      if ('connection_string' in body && typeof body.connection_string !== 'string') {
        throw new ExternalDatabaseError('Use a valid PostgreSQL connection URL.', 400);
      }
      const connectionString = typeof body.connection_string === 'string' ? body.connection_string.trim() : '';
      const patch: Record<string, unknown> = { name, project_id: projectId };
      if (connectionString) {
        await consumeTestLimit(sb, user.id);
        await testPostgresConnection(connectionString);
        patch.encrypted_connection_string = await encryptConnectionString(
          connectionString,
          encryptionKeyFromBase64(Deno.env.get('EXTERNAL_DATABASE_ENCRYPTION_KEY')),
        );
        patch.last_tested_at = new Date().toISOString();
        patch.last_test_status = 'passed';
      } else {
        await testSavedConnection(sb, user.id, record.id);
      }
      const { error } = await sb.from('external_database_connections')
        .update(patch)
        .eq('id', record.id)
        .eq('owner_id', user.id);
      databaseFailure(error);
      return json({ ok: true });
    }

    if (body.action === 'delete') {
      const id = requiredString(body.id, 'Connection not found or you do not have access to it.', 64);
      await ownedConnection(sb, user.id, id);
      const { error } = await sb.from('external_database_connections')
        .delete()
        .eq('id', id)
        .eq('owner_id', user.id);
      databaseFailure(error);
      return json({ ok: true });
    }

    throw new ExternalDatabaseError('Choose a valid database action.', 400);
  } catch (error) {
    if (error instanceof ExternalDatabaseError) return json({ error: error.message }, error.status);
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
      return json({ error: 'Each project can have one external PostgreSQL connection.' }, 409);
    }
    console.error('external-databases request failed', error instanceof Error ? error.name : 'unknown error');
    return json({ error: 'Could not complete the request. Try again.' }, 500);
  }
});
