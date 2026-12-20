import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupabase } from '../src/supabase.mjs';

test('the engine requests an external URL using server credentials and returns only the response value', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ connection_string: 'postgresql://user:secret@db.example/app' }), { status: 200 });
  };
  try {
    const sb = createSupabase('https://project.example/', 'server-only-key');
    assert.equal(await sb.externalDatabaseUrl('project-id'), 'postgresql://user:secret@db.example/app');
    assert.equal(request.url, 'https://project.example/functions/v1/external-database-runtime');
    assert.equal(request.options.headers.Authorization, 'Bearer server-only-key');
    assert.deepEqual(JSON.parse(request.options.body), { project_id: 'project-id' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('runtime function errors never include their response body', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('postgresql://user:very-secret@db.example/app', { status: 500 });
  try {
    const sb = createSupabase('https://project.example', 'server-only-key');
    await assert.rejects(sb.externalDatabaseUrl('project-id'), (error) => {
      assert.equal(error.message, 'Could not load external database settings.');
      assert.ok(!error.message.includes('very-secret'));
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
