// Minimal Supabase REST client for the engine, using the service role (secret) key.
// The key never leaves this process: it is read from the environment and sent only to Supabase.

export function createSupabase(url, key) {
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (see services/engine/.env.example).');
  // New secret keys (sb_secret_...) are not JWTs and go in the apikey header only.
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_secret_')) headers.Authorization = `Bearer ${key}`;

  async function request(path, { method = 'GET', body, prefer } = {}) {
    const response = await fetch(`${url}/rest/v1/${path}`, {
      method,
      headers: prefer ? { ...headers, Prefer: prefer } : headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]}: ${response.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  }

  return {
    select: (table, query) => request(`${table}?${query}`),
    insert: (table, rows) => request(table, { method: 'POST', body: rows, prefer: 'return=minimal' }),
    update: (table, query, patch) => request(`${table}?${query}`, { method: 'PATCH', body: patch, prefer: 'return=minimal' }),
    upsert: (table, rows, onConflict) => request(`${table}?on_conflict=${onConflict}`, { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }),
    delete: (table, query) => request(`${table}?${query}`, { method: 'DELETE', prefer: 'return=minimal' }),
    rpc: (fn, args = {}) => request(`rpc/${fn}`, { method: 'POST', body: args }),
    /** Uploads (or replaces) a file in a private Storage bucket. */
    async storageUpload(bucket, path, body, contentType) {
      const response = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, {
        method: 'POST', headers: { ...headers, 'Content-Type': contentType, 'x-upsert': 'true' }, body,
      });
      if (!response.ok) throw new Error(`Storage upload ${bucket}/${path}: ${response.status} ${(await response.text()).slice(0, 200)}`);
    },
    async storageDownload(bucket, path) {
      const response = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, { headers });
      if (!response.ok) throw new Error(`Storage download ${bucket}/${path}: ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
    /** Names in a folder of a bucket (one level; folders come back without an id). */
    async storageList(bucket, prefix = '') {
      const response = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
        method: 'POST', headers, body: JSON.stringify({ prefix, limit: 1000, sortBy: { column: 'name', order: 'desc' } }),
      });
      if (!response.ok) throw new Error(`Storage list ${bucket}/${prefix}: ${response.status}`);
      return response.json();
    },
    async storageRemove(bucket, paths) {
      if (!paths.length) return;
      const response = await fetch(`${url}/storage/v1/object/${bucket}`, {
        method: 'DELETE', headers, body: JSON.stringify({ prefixes: paths }),
      });
      if (!response.ok) throw new Error(`Storage delete: ${response.status} ${(await response.text()).slice(0, 200)}`);
    },
  };
}
