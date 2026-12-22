// The FBNEX MCP endpoint: https://<project>.supabase.co/functions/v1/mcp
// Claude, ChatGPT and other MCP clients connect here; customers sign in with their FBNEX account
// through the Supabase OAuth 2.1 server (consent page: apps/dashboard/oauth.html). The tools are in
// ../_shared/mcp.ts and run with the customer's own token, under row level security.
// Deployed without the gateway's JWT check (--no-verify-jwt): this function answers 401 itself,
// with the WWW-Authenticate header MCP clients need to find the sign-in.
import { handleMessage, type Context } from '../_shared/mcp.ts';
import { userClient } from '../_shared/github.ts';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
// Reached directly, or as https://mcp.fbnex.com through the FBNEX server (infra/engine-server/
// Caddyfile), which says so in a header. The address advertised for sign-in must be the one the
// assistant connected to; only these two are ever used.
const PUBLIC_HOST = 'mcp.fbnex.com';
const resourceFor = (req: Request) =>
  req.headers.get('x-fbnex-public-host') === PUBLIC_HOST ? `https://${PUBLIC_HOST}` : `${SUPABASE_URL}/functions/v1/mcp`;
const SERVER_IP = Deno.env.get('FBNEX_SERVER_IP') ?? '51.170.51.10';
const SITE_SUFFIX = Deno.env.get('FBNEX_SITE_SUFFIX') ?? '.fbnex.com';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, accept',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', ...headers } });

/** RFC 9728: where MCP clients learn which server signs customers in. */
const resourceMetadata = (resource: string) => ({
  resource,
  authorization_servers: [`${SUPABASE_URL}/auth/v1`],
  bearer_methods_supported: ['header'],
  scopes_supported: ['openid', 'email', 'profile'],
  resource_name: 'FBNEX',
  resource_documentation: 'https://fbnex.com/docs/',
});

const challenge = (resource: string) => json(
  { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in to FBNEX to use these tools.' } },
  401,
  { 'WWW-Authenticate': `Bearer realm="fbnex", resource_metadata="${resource}/.well-known/oauth-protected-resource"` },
);

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const resource = resourceFor(req);
  if (path.endsWith('/.well-known/oauth-protected-resource')) return json(resourceMetadata(resource));
  // Streamable HTTP without server-sent events: no GET stream, no sessions to close.
  if (req.method === 'GET' || req.method === 'DELETE') return new Response(null, { status: 405, headers: { ...cors, Allow: 'POST' } });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('Authorization') ?? '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!token) return challenge(resource);
  const db = userClient(token);
  const { data, error } = await db.auth.getUser();
  if (error || !data.user) return challenge(resource);
  const ctx: Context = { db, serverIp: SERVER_IP, siteSuffix: SITE_SUFFIX };

  let body: unknown;
  try { body = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
  const messages = Array.isArray(body) ? body : [body];
  if (!messages.length || messages.length > 20) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }, 400);
  const answers = (await Promise.all(messages.map((m) => handleMessage(m, ctx)))).filter((a) => a !== null);
  // Only notifications: accepted, nothing to answer.
  if (!answers.length) return new Response(null, { status: 202, headers: cors });
  return json(Array.isArray(body) ? answers : answers[0]);
});
