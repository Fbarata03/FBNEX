// The FBNEX MCP server: lets Claude, ChatGPT or any MCP client manage a customer's sites by
// conversation. It speaks MCP over Streamable HTTP (JSON responses, no sessions) and acts as the
// signed-in customer: every query runs with the customer's own token, under row level security.
// Nothing here deletes: removing sites, variables or domains stays in the dashboard, and the
// database refuses deletes from connected apps anyway (migration 20261222140000).

// deno-lint-ignore no-explicit-any
type Db = any;

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'fbnex', title: 'FBNEX', version: '1.0.0' };
const DASHBOARD = 'https://fbnex.com/apps/dashboard/';
const INSTRUCTIONS = `FBNEX hosts websites and apps (https://fbnex.com). With these tools you manage the signed-in customer's sites: list them, publish a GitHub repository, publish again, read the logs and explain errors, set environment variables (also a database address from Neon, Supabase, MongoDB...), and connect the customer's own domain with the exact DNS records to create.
Rules: deleting anything and paying are done by the customer in the dashboard (${DASHBOARD}). Never ask the customer to paste passwords or keys into the chat unless they want them saved as variables of their site; never repeat a variable value back. Explain things in plain words: many customers do not program.`;

export class ToolError extends Error {}

// ----------------------------------------------------------------- helpers (pure, tested)

const REPO_LINK = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:\/tree\/[^/]+(?:\/(.+))?)?\/?$/;

/** "acme/shop", a GitHub link, or a link to a folder (…/tree/main/backend). */
export function parseRepository(input: string): { repository: string; folder: string } | null {
  const m = String(input ?? '').trim().match(REPO_LINK);
  if (!m) return null;
  return { repository: `${m[1]}/${m[2]}`, folder: m[3] ? cleanFolder(decodeURIComponent(m[3])) ?? '' : '' };
}

/** A folder the database accepts ("backend", "apps/api"), '' for none, null when not allowed. */
export function cleanFolder(value: unknown): string | null {
  const folder = String(value ?? '').trim().replace(/^\.?\/+|\/+$/g, '');
  if (!folder) return '';
  if (folder.length > 200 || !/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(folder) || /(^|\/)\.{1,2}(\/|$)/.test(folder)) return null;
  return folder;
}

/** A site name usable in its address: lowercase letters, digits and dashes, starting with a letter. */
export function siteName(value: string): string {
  const base = String(value ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').replace(/(.)-(main|master)$/, '$1');
  const name = /^[a-z]/.test(base) ? base : `site-${base}`;
  return (name || 'site').slice(0, 40).replace(/-+$/, '');
}

/** KEY=value lines of a .env file; also accepts an object. Quotes and "export " are removed. */
export function parseVariables(input: unknown): Record<string, string> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return Object.fromEntries(Object.entries(input as Record<string, unknown>).map(([k, v]) => [k.trim(), String(v ?? '')]));
  }
  const out: Record<string, string> = {};
  for (const line of String(input ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^"(.*)"$/s.test(v)) v = v.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"');
    else if (/^'(.*)'$/s.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'gv', 'it', 'nom']);
/** loja.com or loja.co.ao (no www, api…): the "root" of a domain, which takes an A record. */
export function isApexDomain(hostname: string): boolean {
  const labels = hostname.toLowerCase().split('.');
  return labels.length === 2 || (labels.length === 3 && SECOND_LEVEL.has(labels[1]) && labels[2].length === 2);
}

/** The DNS records the customer creates at their registrar for a domain of one site. */
export function dnsRecords(hostname: string, siteAddress: string, serverIp: string, token: string) {
  const host = hostname.toLowerCase();
  const records = isApexDomain(host)
    ? [{ type: 'A', name: '@ (the domain itself)', value: serverIp }]
    : [{ type: 'CNAME', name: host.split('.')[0], value: siteAddress }];
  records.push({ type: 'TXT', name: `_fbnex.${host}`, value: `fbnex-verify=${token}` });
  return records;
}

export const HOSTNAME = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// ----------------------------------------------------------------- tools

const site = { type: 'string', description: 'The name of the site, as shown by list_sites (for example "shop").' };
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const changes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export const TOOLS = [
  { name: 'get_account', title: 'Account and plan', description: 'The customer\'s plan, what it allows (sites, memory, own domains) and the trial end date.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: readOnly },
  { name: 'list_sites', title: 'List sites', description: 'All the customer\'s sites with their state, address, repository and domains.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: readOnly },
  { name: 'get_site', title: 'Site details', description: 'One site: its state, its last publications (with the error of a failed one), its domains with the DNS records to create, and the NAMES of its variables (never their values).', inputSchema: { type: 'object', properties: { site }, required: ['site'], additionalProperties: false }, annotations: readOnly },
  { name: 'get_logs', title: 'Publication logs', description: 'The last lines of the newest publication of a site (build and start). Use it to explain why a publication failed.', inputSchema: { type: 'object', properties: { site, lines: { type: 'integer', minimum: 10, maximum: 400, description: 'How many lines, newest last (default 120).' } }, required: ['site'], additionalProperties: false }, annotations: readOnly },
  { name: 'publish_github', title: 'Publish a GitHub repository', description: 'Creates a new site from a GitHub repository and publishes it. FBNEX recognises the language (Node.js, Python, PHP, Go, Ruby, Java, Rust, Deno, .NET, static sites or a Dockerfile). For a repository with a frontend and a backend, give the folder (for example "backend"), or pass the link of that folder. A private repository must first be connected in the dashboard (Settings, GitHub).', inputSchema: { type: 'object', properties: { repository: { type: 'string', description: 'owner/repository or its GitHub link (a link to a folder also works).' }, folder: { type: 'string', description: 'Optional folder of the app inside the repository, such as "backend" or "frontend".' }, name: { type: 'string', description: 'Optional name of the site, used in its address <name>.fbnex.com.' } }, required: ['repository'], additionalProperties: false }, annotations: { ...changes, openWorldHint: true } },
  { name: 'redeploy', title: 'Publish again', description: 'Publishes a site again from the newest code of its repository (or its last upload). Needed after changing variables.', inputSchema: { type: 'object', properties: { site }, required: ['site'], additionalProperties: false }, annotations: changes },
  { name: 'set_variables', title: 'Set variables', description: 'Saves environment variables of a site (adds new ones, replaces those with the same name). Accepts a whole .env text or an object. Use it for API keys, a DATABASE_URL from Neon or Supabase, MONGODB_URI, REDIS_URL... PORT is set by FBNEX and cannot be changed. Publish again afterwards (redeploy) so the site uses them.', inputSchema: { type: 'object', properties: { site, variables: { description: 'Either an object {"NAME": "value"} or the text of a .env file (NAME=value per line).', anyOf: [{ type: 'object', additionalProperties: { type: 'string' } }, { type: 'string' }] } }, required: ['site', 'variables'], additionalProperties: false }, annotations: changes },
  { name: 'add_domain', title: 'Connect a domain', description: 'Connects the customer\'s own domain (for example shop.com, www.shop.com or api.shop.com) to a site and returns the exact DNS records to create where the domain was bought. HTTPS is set up on its own once the records are in place. Needs a plan that allows own domains.', inputSchema: { type: 'object', properties: { site, hostname: { type: 'string', description: 'The domain, without https:// (for example shop.com).' } }, required: ['site', 'hostname'], additionalProperties: false }, annotations: changes },
  { name: 'list_plans', title: 'Plans and prices', description: 'The FBNEX plans with their monthly price and what each allows. Paying happens in the dashboard, never here.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: readOnly },
];

// ----------------------------------------------------------------- tool implementations

const fail = (error: { message?: string } | null) => { if (error) throw new ToolError(error.message ?? 'The request failed.'); };
const liveUrl = (deployments: { status: string; url: string | null; created_at: string }[] = []) =>
  [...deployments].sort((a, b) => b.created_at.localeCompare(a.created_at)).find((d) => d.status === 'live')?.url ?? null;

async function findSite(db: Db, name: unknown) {
  const wanted = String(name ?? '').trim().toLowerCase();
  if (!wanted) throw new ToolError('Say which site (its name, from list_sites).');
  const { data, error } = await db.from('services').select('id, name, slug, kind, status, repository, root_dir, project_id').order('created_at', { ascending: true });
  fail(error);
  const found = (data ?? []).filter((s: { name: string; slug: string | null }) => s.name.toLowerCase() === wanted || s.slug === wanted);
  if (!found.length) throw new ToolError(`No site called "${name}". Use list_sites to see the names.`);
  return found.find((s: { kind: string }) => s.kind === 'web') ?? found[0];
}

export interface Context { db: Db; serverIp: string; siteSuffix: string }

export async function callTool(name: string, args: Record<string, unknown>, ctx: Context): Promise<unknown> {
  const { db } = ctx;
  switch (name) {
    case 'get_account': {
      const { data, error } = await db.from('profiles').select('display_name, plan, trial_ends_at, plan_renews_at, service_limit, memory_mb, database_limit, custom_domains, storage_limit_mb, can_deploy, static_ip').single();
      fail(error);
      return { ...data, dashboard: DASHBOARD };
    }
    case 'list_sites': {
      const { data, error } = await db.from('services')
        .select('name, slug, kind, status, repository, root_dir, created_at, project:projects(name), deployments(status, url, created_at), domains(hostname, status)')
        .order('created_at', { ascending: true });
      fail(error);
      return (data ?? []).map((s: Record<string, unknown> & { deployments?: never[] }) => ({
        name: s.name, kind: s.kind, state: s.status, address: liveUrl(s.deployments), project: (s.project as { name?: string })?.name,
        repository: s.repository, folder: s.root_dir || null, domains: s.domains,
      }));
    }
    case 'get_site': {
      const s = await findSite(db, args.site);
      const [deps, doms, vars] = await Promise.all([
        db.from('deployments').select('status, url, error, commit_message, created_at, finished_at').eq('service_id', s.id).order('created_at', { ascending: false }).limit(5),
        db.from('domains').select('hostname, status, last_error, verification_token').eq('service_id', s.id),
        db.from('service_variables').select('key, managed').eq('service_id', s.id).order('key'),
      ]);
      fail(deps.error); fail(doms.error); fail(vars.error);
      const address = s.slug ? `${s.slug}${ctx.siteSuffix}` : null;
      return {
        name: s.name, kind: s.kind, state: s.status, repository: s.repository, folder: s.root_dir || null,
        address: liveUrl(deps.data) ?? (address ? `https://${address}` : null),
        publications: deps.data,
        domains: (doms.data ?? []).map((d: { hostname: string; status: string; last_error: string | null; verification_token: string }) => ({
          hostname: d.hostname, state: d.status, problem: d.last_error,
          dns_records: address ? dnsRecords(d.hostname, address, ctx.serverIp, d.verification_token) : undefined,
        })),
        variables: (vars.data ?? []).map((v: { key: string; managed: boolean }) => (v.managed ? `${v.key} (set by FBNEX)` : v.key)),
      };
    }
    case 'get_logs': {
      const s = await findSite(db, args.site);
      const lines = Math.min(400, Math.max(10, Number(args.lines) || 120));
      const { data: dep, error } = await db.from('deployments').select('id, status, error, created_at').eq('service_id', s.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
      fail(error);
      if (!dep) return { site: s.name, note: 'This site was never published yet.' };
      const { data: logs, error: logError } = await db.from('deployment_logs').select('stream, line').eq('deployment_id', dep.id).order('id', { ascending: false }).limit(lines);
      fail(logError);
      return { site: s.name, publication: { state: dep.status, error: dep.error, started: dep.created_at }, lines: (logs ?? []).reverse().map((l: { stream: string; line: string }) => `[${l.stream}] ${l.line}`) };
    }
    case 'publish_github': {
      const parsed = parseRepository(String(args.repository ?? ''));
      if (!parsed) throw new ToolError('That does not look like a GitHub repository. Use owner/repository or its github.com link.');
      const folder = args.folder != null && String(args.folder).trim() !== '' ? cleanFolder(args.folder) : parsed.folder;
      if (folder === null) throw new ToolError('Write the folder like backend or apps/api: letters, numbers, dots and dashes, no "..".');
      const name = siteName(String(args.name ?? '') || (folder ? `${parsed.repository.split('/')[1]}-${folder.split('/').pop()}` : parsed.repository.split('/')[1]));
      let project: { id: string; name: string } | null = null;
      for (let i = 1; i <= 20 && !project; i += 1) {
        const candidate = i === 1 ? name : `${name}-${i}`;
        const { data, error } = await db.from('projects').insert({ name: candidate, description: `Published from ${parsed.repository} (through the FBNEX MCP)` }).select('id, name').single();
        if (!error) project = data;
        else if (error.code !== '23505') fail(error);
      }
      if (!project) throw new ToolError('Choose another name for the site.');
      const row: Record<string, unknown> = { project_id: project.id, name: project.name, kind: 'web', repository: parsed.repository };
      if (folder) row.root_dir = folder;
      const { data: svc, error: svcError } = await db.from('services').insert(row).select('id, name').single();
      fail(svcError);
      const { error: depError } = await db.rpc('request_deploy', { p_service: svc.id });
      fail(depError);
      return { site: svc.name, repository: parsed.repository, folder: folder || null, state: 'queued', next: `Publishing has started. In 1 to 5 minutes call get_site with "${svc.name}" to see its address, or get_logs if it failed. If the app needs variables (keys, DATABASE_URL), set them with set_variables and then redeploy.` };
    }
    case 'redeploy': {
      const s = await findSite(db, args.site);
      const { error } = await db.rpc('request_deploy', { p_service: s.id });
      fail(error);
      return { site: s.name, state: 'queued', next: 'Publishing again. Check get_site in a minute or two.' };
    }
    case 'set_variables': {
      const s = await findSite(db, args.site);
      const entries = parseVariables(args.variables);
      delete entries.PORT;
      const keys = Object.keys(entries);
      if (!keys.length) throw new ToolError('No variables found. Send NAME=value lines or an object.');
      const bad = keys.filter((k) => !/^[A-Z_][A-Z0-9_]{0,63}$/.test(k));
      if (bad.length) throw new ToolError(`These names are not accepted (only capital letters, digits and _): ${bad.join(', ')}`);
      const tooLong = keys.filter((k) => entries[k].length > 4000);
      if (tooLong.length) throw new ToolError(`These values are longer than 4000 characters: ${tooLong.join(', ')}`);
      const { data: existing, error } = await db.from('service_variables').select('id, key').eq('service_id', s.id).in('key', keys).eq('managed', false);
      fail(error);
      for (const key of keys) {
        const found = (existing ?? []).find((v: { key: string }) => v.key === key);
        const result = found
          ? await db.from('service_variables').update({ value: entries[key] }).eq('id', found.id)
          : await db.from('service_variables').insert({ service_id: s.id, key, value: entries[key] });
        fail(result.error);
      }
      return { site: s.name, saved: keys.sort(), next: 'Saved. Call redeploy so the site starts with them.' };
    }
    case 'add_domain': {
      const s = await findSite(db, args.site);
      const hostname = String(args.hostname ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!HOSTNAME.test(hostname)) throw new ToolError('Write the domain like shop.com or www.shop.com, without https://.');
      if (hostname.endsWith(ctx.siteSuffix)) throw new ToolError(`Addresses ending in ${ctx.siteSuffix} are given by FBNEX already.`);
      const { error } = await db.from('domains').insert({ service_id: s.id, hostname });
      if (error?.code === '23505') throw new ToolError(`${hostname} is already connected to a site.`);
      fail(error);
      const { data: d, error: readError } = await db.from('domains').select('hostname, status, verification_token').eq('hostname', hostname).single();
      fail(readError);
      const address = `${s.slug ?? siteName(s.name)}${ctx.siteSuffix}`;
      return {
        site: s.name, hostname, state: d.status, dns_records: dnsRecords(hostname, address, ctx.serverIp, d.verification_token),
        next: 'Create these records where the domain was bought (keep any email records: MX, SPF). FBNEX checks every minute; HTTPS starts on its own. Check with get_site.',
      };
    }
    case 'list_plans': {
      const { data, error } = await db.from('plans').select('id, name, price_cents, service_limit, memory_mb, database_limit, custom_domains, storage_limit_mb').order('sort');
      fail(error);
      return { plans: (data ?? []).filter((p: { id: string }) => !['free', 'trial'].includes(p.id)).map((p: Record<string, unknown> & { price_cents: number }) => ({ ...p, price: `${(p.price_cents / 100).toFixed(0)} € per month` })), pay_in: `${DASHBOARD}#/plans` };
    }
    default:
      throw new ToolError(`Unknown tool: ${name}`);
  }
}

// ----------------------------------------------------------------- JSON-RPC

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Answers one JSON-RPC message; null for a notification (no answer). */
export async function handleMessage(msg: Rpc, ctx: Context | null): Promise<unknown | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid request');
  const isNotification = msg.id === undefined;
  if (isNotification) return null;
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '');
      return reply(msg.id, { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case 'ping':
      return reply(msg.id, {});
    case 'tools/list':
      return reply(msg.id, { tools: TOOLS });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!TOOLS.some((t) => t.name === name)) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
      if (!ctx) return rpcError(msg.id, -32001, 'Sign in to FBNEX first.');
      try {
        const result = await callTool(name, (msg.params?.arguments ?? {}) as Record<string, unknown>, ctx);
        return reply(msg.id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: Array.isArray(result) ? { items: result } : result });
      } catch (error) {
        const text = error instanceof ToolError ? error.message : 'Something went wrong on FBNEX. Try again in a moment.';
        if (!(error instanceof ToolError)) console.error(`[mcp] ${name}: ${(error as Error).message}`);
        return reply(msg.id, { content: [{ type: 'text', text }], isError: true });
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
