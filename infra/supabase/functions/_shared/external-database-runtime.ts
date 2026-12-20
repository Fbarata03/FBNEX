export async function canReadExternalDatabaseConnections(
  key: string,
  supabaseUrl: string,
  request: typeof fetch = fetch,
): Promise<boolean> {
  if (!key || !supabaseUrl) return false;
  const headers = new Headers({ apikey: key });
  if (!key.startsWith('sb_secret_')) headers.set('Authorization', `Bearer ${key}`);
  const response = await request(
    `${supabaseUrl.replace(/\/$/, '')}/rest/v1/external_database_connections?select=id&limit=0`,
    { headers, signal: AbortSignal.timeout(5000) },
  );
  if (response.status === 401 || response.status === 403) return false;
  if (!response.ok) throw new Error('Could not verify the engine service-role key.');
  return true;
}
