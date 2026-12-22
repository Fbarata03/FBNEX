// The FBNEX MCP server: protocol answers, tool list and the rules its tools rely on.
// Run: deno test --allow-env infra/supabase/functions/_shared/mcp.test.ts
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { callTool, cleanFolder, dnsRecords, handleMessage, isApexDomain, parseRepository, parseVariables, siteName, TOOLS } from './mcp.ts';

Deno.test('initialize answers with the tools capability and a supported protocol version', async () => {
  const r = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, null) as { result: Record<string, unknown> };
  assertEquals(r.result.protocolVersion, '2025-03-26');
  assertEquals((r.result.serverInfo as { name: string }).name, 'fbnex');
  assert((r.result.capabilities as Record<string, unknown>).tools);
  const unknown = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, null) as { result: { protocolVersion: string } };
  assertEquals(unknown.result.protocolVersion, '2025-06-18');
});

Deno.test('notifications get no answer; unknown methods and tools are errors', async () => {
  assertEquals(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, null), null);
  const r = await handleMessage({ jsonrpc: '2.0', id: 3, method: 'resources/list' }, null) as { error: { code: number } };
  assertEquals(r.error.code, -32601);
  const t = await handleMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'delete_site' } }, null) as { error: { code: number } };
  assertEquals(t.error.code, -32602);
});

Deno.test('the tools never delete and say which ones only read (ChatGPT uses this)', () => {
  const names = TOOLS.map((t) => t.name);
  assert(!names.some((n) => /delete|remove|destroy/.test(n)));
  for (const t of TOOLS) assertEquals(t.annotations.destructiveHint, false, t.name);
  for (const n of ['get_account', 'list_sites', 'get_site', 'get_logs', 'list_plans']) assertEquals(TOOLS.find((t) => t.name === n)!.annotations.readOnlyHint, true, n);
  for (const n of ['publish_github', 'redeploy', 'set_variables', 'add_domain']) assertEquals(TOOLS.find((t) => t.name === n)!.annotations.readOnlyHint, false, n);
});

Deno.test('repositories: owner/repo, links and folder links; folders never leave the repository', () => {
  assertEquals(parseRepository('acme/shop'), { repository: 'acme/shop', folder: '' });
  assertEquals(parseRepository('https://github.com/acme/shop.git'), { repository: 'acme/shop', folder: '' });
  assertEquals(parseRepository('https://github.com/acme/shop/tree/main/backend'), { repository: 'acme/shop', folder: 'backend' });
  assertEquals(parseRepository('not a repo'), null);
  assertEquals(cleanFolder('apps/api/'), 'apps/api');
  assertEquals(cleanFolder('../etc'), null);
  assertEquals(cleanFolder('a/../../b'), null);
  assertEquals(siteName('Shop_Front-main'), 'shop-front');
});

Deno.test('variables: a .env text or an object; quotes removed', () => {
  assertEquals(parseVariables('# comment\nexport API_KEY="a b"\nDATABASE_URL=postgres://u:p@h/db\r\nEMPTY='), { API_KEY: 'a b', DATABASE_URL: 'postgres://u:p@h/db', EMPTY: '' });
  assertEquals(parseVariables({ A: 1 }), { A: '1' });
});

Deno.test('DNS records: the domain itself takes an A record, a subdomain a CNAME, both a TXT', () => {
  assert(isApexDomain('shop.com') && isApexDomain('loja.co.ao') && !isApexDomain('www.shop.com') && !isApexDomain('api.shop.com'));
  assertEquals(dnsRecords('shop.com', 'shop.fbnex.com', '1.2.3.4', 'abc'), [
    { type: 'A', name: '@ (the domain itself)', value: '1.2.3.4' },
    { type: 'TXT', name: '_fbnex.shop.com', value: 'fbnex-verify=abc' },
  ]);
  assertEquals(dnsRecords('www.shop.com', 'shop.fbnex.com', '1.2.3.4', 'abc')[0], { type: 'CNAME', name: 'www', value: 'shop.fbnex.com' });
});

/** A tiny stand-in for the Supabase client, enough for the variables tool. */
function fakeDb() {
  const vars: { id: string; service_id: string; key: string; value: string; managed: boolean }[] = [{ id: 'v1', service_id: 's1', key: 'OLD', value: 'x', managed: false }];
  const services = [{ id: 's1', name: 'shop', slug: 'shop', kind: 'web', status: 'running', repository: 'acme/shop', root_dir: null, project_id: 'p1' }];
  const query = (table: string) => {
    const filters: [string, unknown][] = [];
    let patch: Record<string, unknown> | null = null;
    const rows = () => (table === 'services' ? services : vars).filter((r) => filters.every(([k, v]) => (Array.isArray(v) ? v.includes((r as Record<string, unknown>)[k]) : (r as Record<string, unknown>)[k] === v)));
    const q = {
      select: () => q, order: () => q,
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      in: (k: string, v: unknown[]) => { filters.push([k, v]); return q; },
      update: (p: Record<string, unknown>) => { patch = p; return q; },
      insert: (row: Record<string, string>) => { vars.push({ id: `v${vars.length + 1}`, managed: false, ...row } as never); return Promise.resolve({ error: null }); },
      then: (resolve: (r: unknown) => void) => {
        if (patch) { rows().forEach((r) => Object.assign(r, patch)); resolve({ error: null }); } else resolve({ data: rows(), error: null });
      },
    };
    return q;
  };
  return { db: { from: query }, vars };
}

Deno.test('set_variables saves new and changed variables, never PORT, and never echoes values', async () => {
  const { db, vars } = fakeDb();
  const result = await callTool('set_variables', { site: 'shop', variables: 'OLD=new\nAPI_KEY=secret-123\nPORT=9999' }, { db, serverIp: '1.2.3.4', siteSuffix: '.fbnex.com' }) as { saved: string[] };
  assertEquals(result.saved, ['API_KEY', 'OLD']);
  assertEquals(vars.find((v) => v.key === 'OLD')!.value, 'new');
  assertEquals(vars.find((v) => v.key === 'API_KEY')!.value, 'secret-123');
  assert(!vars.some((v) => v.key === 'PORT'));
  assert(!JSON.stringify(result).includes('secret-123'));
});

Deno.test('a tool error is reported to the assistant as text, not as a crash', async () => {
  const { db } = fakeDb();
  const r = await handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_site', arguments: { site: 'nope' } } }, { db, serverIp: '', siteSuffix: '.fbnex.com' }) as { result: { isError: boolean; content: { text: string }[] } };
  assertEquals(r.result.isError, true);
  assert(r.result.content[0].text.includes('No site called "nope"'));
});
