import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseSpec, passwordFromUrl, parseMemUsage, parseStats, envFile, domainState, createRuntime, volumeFor } from '../src/runtime.mjs';
import { createProxy } from '../src/proxy.mjs';

test('database specs: images, private URLs and health checks', () => {
  const pg = databaseSpec('postgres', 'db', 'pw1');
  assert.equal(pg.image, 'postgres:16-alpine');
  assert.deepEqual(pg.variable, ['DATABASE_URL', 'postgres://fbnex:pw1@db:5432/app']);
  assert.equal(pg.env.POSTGRES_PASSWORD, 'pw1');
  const redis = databaseSpec('redis', 'cache', 'pw2');
  assert.deepEqual(redis.variable, ['REDIS_URL', 'redis://default:pw2@cache:6379']);
  assert.ok(redis.command.includes('--requirepass'));
  assert.throws(() => databaseSpec('web', 'x', 'y'), /not a managed database/);
});

test('a redeploy reuses the password from the stored URL', () => {
  assert.equal(passwordFromUrl('postgres://fbnex:abc123@db:5432/app'), 'abc123');
  assert.equal(passwordFromUrl(undefined), null);
});

test('docker stats are parsed into numbers', () => {
  assert.deepEqual(parseMemUsage('12.5MiB / 512MiB'), [13107200, 536870912]);
  assert.deepEqual(parseMemUsage('1.2GiB / 1GiB'), [1288490189, 1073741824]);
  const stats = parseStats('fbnex-web-1|0.50%|20MiB / 512MiB\nfbnex-db-x|1.25%|30MiB / 512MiB\n');
  assert.deepEqual(stats.get('fbnex-web-1'), { cpu: 0.5, memory: 20971520, limit: 536870912 });
  assert.equal(stats.size, 2);
});

test('environment files keep each variable on one line', () => {
  assert.equal(envFile({ A: '1', B: 'two\nlines' }), 'A=1\nB=two\\nlines\n');
});

test('domain state follows DNS', () => {
  assert.deepEqual(domainState(['1.2.3.4'], '1.2.3.4', 'pending'), { status: 'active', lastError: null });
  assert.equal(domainState([], '1.2.3.4', 'pending').status, 'pending');
  assert.match(domainState(['9.9.9.9'], '1.2.3.4', 'active').lastError, /Points to 9.9.9.9/);
  assert.equal(domainState(['9.9.9.9'], '1.2.3.4', 'active').status, 'error');
  assert.equal(domainState(['1.2.3.4'], '1.2.3.4', 'pending', false).status, 'pending', 'pointing here is not enough without the TXT proof');
  assert.match(domainState(['1.2.3.4'], '1.2.3.4', 'pending', false).lastError, /Ownership TXT record/);
});

function fakes({ services = [], variables = [], domains = [], containers = '' } = {}) {
  const calls = [];
  const tables = { services, service_variables: variables, domains, service_metrics: [] };
  const sb = {
    tables,
    select: async (t, q) => {
      if (t === 'services' && q.includes('kind=in.')) return tables.services.filter((s) => ['postgres', 'redis'].includes(s.kind));
      if (t === 'service_variables') {
        const managed = q.includes('managed=eq.true');
        const id = q.match(/service_id=eq\.([^&]+)/)?.[1];
        return tables.service_variables.filter((v) => v.managed === managed && (!id || v.service_id === id));
      }
      return tables[t];
    },
    insert: async (t, rows) => { tables[t].push(...rows); },
    update: async (t, q, patch) => { const id = q.split('eq.')[1]; Object.assign(tables[t].find((r) => r.id === id), patch); },
    upsert: async (t, rows) => { tables[t].push(...rows); },
    delete: async () => {},
  };
  const docker = async (args) => {
    calls.push(args);
    if (args[0] === 'inspect' && args[2] === '{{.State.Running}}') throw new Error('No such object');
    if (args[0] === 'ps') return containers;
    return '';
  };
  return { sb, docker, calls };
}
const config = { dbMemory: '256m', cpus: '0.5', healthTimeoutMs: 1000, healthIntervalMs: 10, publicIp: '1.2.3.4', metricsRetentionMs: 1 };
const routeFor = (s) => `${s.name}-${s.project_id.slice(0, 8)}`;
const log = { system: () => {} };

test('a database is provisioned on the project network with a volume and publishes its URL', async () => {
  const service = { id: 'svc-db', name: 'db', kind: 'postgres', project_id: 'proj1234-x' };
  const { sb, docker, calls } = fakes({ services: [service] });
  const runtime = createRuntime({ sb, docker, config, proxy: createProxy(), routeFor });
  await runtime.provisionDatabase(service, 'fbnex-db-db-proj1234', log);
  const run = calls.find((c) => c[0] === 'run');
  assert.ok(run.includes('fbnex-net-proj1234'));
  assert.ok(run.includes(`${volumeFor('svc-db')}:/var/lib/postgresql/data`));
  assert.ok(run.includes('postgres:16-alpine'));
  assert.ok(!run.includes('-p'), 'a database is never published');
  const [variable] = sb.tables.service_variables;
  assert.equal(variable.key, 'DATABASE_URL');
  assert.equal(variable.managed, true);
  assert.match(variable.value, /^postgres:\/\/fbnex:[0-9a-f]{48}@db:5432\/app$/);
});

test('apps receive the database URLs of their project, and their own variables win', async () => {
  const services = [{ id: 'svc-db', kind: 'postgres' }];
  const variables = [
    { service_id: 'svc-db', key: 'DATABASE_URL', value: 'postgres://db', managed: true },
    { service_id: 'svc-web', key: 'API_TOKEN', value: 't', managed: false },
  ];
  const { sb, docker } = fakes({ services, variables });
  const runtime = createRuntime({ sb, docker, config, proxy: createProxy(), routeFor });
  assert.deepEqual(await runtime.variablesFor({ id: 'svc-web', project_id: 'p' }), { DATABASE_URL: 'postgres://db', API_TOKEN: 't' });
});

test('custom domains become active when DNS points here, and the proxy routes them', async () => {
  const domains = [
    { id: 'd1', hostname: 'shop.example.com', status: 'pending', last_error: null, verification_token: 'a'.repeat(32), service: { id: 's', name: 'web', project_id: 'proj1234-x' } },
    { id: 'd2', hostname: 'other.example.com', status: 'pending', last_error: null, verification_token: 'b'.repeat(32), service: { id: 's', name: 'web', project_id: 'proj1234-x' } },
    { id: 'd3', hostname: 'stolen.example.com', status: 'pending', last_error: null, verification_token: 'c'.repeat(32), service: { id: 's', name: 'web', project_id: 'proj1234-x' } },
  ];
  const { sb, docker } = fakes({ domains });
  const proxy = createProxy();
  proxy.set('web-proj1234', 4321);
  const resolve = async (host) => (['shop.example.com', 'stolen.example.com'].includes(host) ? ['1.2.3.4'] : ['5.6.7.8']);
  const resolveText = async (name) => (name === '_fbnex.shop.example.com' ? [[`fbnex-verify=${'a'.repeat(32)}`]] : []);
  const runtime = createRuntime({ sb, docker, config, proxy, routeFor, resolve, resolveText });
  assert.equal(await runtime.syncDomains(), 1);
  assert.equal(domains[0].status, 'active');
  assert.ok(domains[0].verified_at);
  assert.equal(domains[1].status, 'pending');
  assert.match(domains[1].last_error, /instead of 1.2.3.4/);
  assert.equal(domains[2].status, 'pending', 'a domain that points here but lacks the TXT proof is not activated');
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const ask = (d) => fetch(`http://127.0.0.1:${port}/__fbnex/tls-allowed?domain=${d}`).then((r) => r.status);
  assert.equal(await ask('shop.example.com'), 200);
  assert.equal(await ask('other.example.com'), 404);
  await proxy.close();
});

test('cleanup removes containers and volumes of deleted services only', async () => {
  const { sb, docker, calls } = fakes({ services: [{ id: 'keep' }], containers: 'fbnex-web-a|keep\nfbnex-db-old|gone\n' });
  const proxy = createProxy();
  proxy.set('web-keep', 1111, 'keep');
  proxy.set('old-gone', 2222, 'gone');
  const runtime = createRuntime({ sb, docker, config, proxy, routeFor });
  assert.equal(await runtime.cleanup(), 1);
  assert.equal(proxy.get('old-gone'), undefined, 'the route of a deleted service is forgotten');
  assert.equal(proxy.get('web-keep').port, 1111);
  assert.ok(calls.some((c) => c[0] === 'rm' && c.includes('fbnex-db-old')));
  assert.ok(calls.some((c) => c[0] === 'volume' && c.includes(volumeFor('gone'))));
  assert.ok(!calls.some((c) => c[0] === 'rm' && c.includes('fbnex-web-a')));
});

test('each running database is backed up once a day to private storage; old backups are deleted', async () => {
  const services = [
    { id: '11111111-1111-4111-8111-111111111111', name: 'db', kind: 'postgres', project_id: 'proj1234-x', status: 'running' },
  ];
  const uploads = [];
  const removed = [];
  const tables = { database_backups: [{ id: 'old', service_id: services[0].id, path: 'x/old.sql.gz', created_at: '2026-01-01T00:00:00Z' }] };
  const sb = {
    select: async (t, q) => {
      if (t === 'services') return services;
      if (q.startsWith('created_at=lt.')) return tables.database_backups.filter((b) => b.created_at < q.slice(14, 38));
      return tables.database_backups.filter((b) => b.service_id === services[0].id && b.created_at >= '2026-12-16');
    },
    insert: async (t, rows) => { tables[t].push(...rows.map((r) => ({ ...r, created_at: '2026-12-16T03:00:00Z' }))); },
    delete: async (t, q) => { removed.push(q); tables[t] = tables[t].filter((b) => !q.includes(b.id)); },
    storageUpload: async (bucket, path, body) => uploads.push({ bucket, path, size: body.length }),
    storageRemove: async (bucket, paths) => removed.push(...paths),
  };
  const docker = async (args) => (args.includes('pg_dump') ? Buffer.from('-- dump; create table t();') : '');
  const runtime = createRuntime({ sb, docker, config: { ...config, backupRetentionMs: 7 * 86400000 }, proxy: createProxy(), routeFor });
  const now = new Date('2026-12-16T03:00:00Z');
  assert.equal(await runtime.backupDatabases(now), 1);
  assert.equal(uploads[0].bucket, 'backups');
  assert.match(uploads[0].path, /^11111111-1111-4111-8111-111111111111\/2026-12-16T03-00-00-000Z\.sql\.gz$/);
  assert.ok(removed.includes('x/old.sql.gz'), 'backups past the retention are deleted');
  assert.equal(await runtime.backupDatabases(now), 0, 'only once per day');
});

test('old uploads are pruned: the newest three and the live one stay, deleted services lose all', async () => {
  const removed = [];
  const store = {
    '': [{ name: 'svc-a', id: null }, { name: 'svc-gone', id: null }],
    'svc-a/': ['site-1.zip', 'site-2.zip', 'site-3.zip', 'site-4.zip', 'site-5.zip'].map((name) => ({ name, id: name })),
    'svc-gone/': [{ name: 'site-9.zip', id: 'x' }],
  };
  const sb = {
    select: async (t) => (t === 'services' ? [{ id: 'svc-a' }] : [{ source_path: 'svc-a/site-1.zip' }]),
    storageList: async (bucket, prefix) => store[prefix],
    storageRemove: async (bucket, paths) => { assert.equal(bucket, 'uploads'); removed.push(...paths); },
  };
  const runtime = createRuntime({ sb, docker: async () => '', config: { keepUploads: 3 }, proxy: createProxy(), routeFor });
  assert.equal(await runtime.pruneUploads(), 2);
  assert.deepEqual(removed.sort(), ['svc-a/site-2.zip', 'svc-gone/site-9.zip']);
});

test('parts over a smaller plan lose their containers and route, but keep their data volume', async () => {
  const { sb, docker, calls } = fakes({ containers: 'c1\nc2\n' });
  const proxy = createProxy();
  proxy.set('shop-12345678', 4000, 'svc-1');
  const runtime = createRuntime({ sb, docker, config, proxy, routeFor });
  assert.equal(await runtime.stopServices(['svc-1']), 1);
  assert.ok(calls.some((c) => c.join(' ') === 'ps -aq --filter label=fbnex.service=svc-1'));
  assert.deepEqual(calls.filter((c) => c[0] === 'rm').map((c) => c[2]), ['c1', 'c2']);
  assert.ok(!calls.some((c) => c[0] === 'volume'), 'the data volume stays');
});

test('an external database: the own DATABASE_URL of the customer (Neon, Supabase...) wins over a managed one', async () => {
  const services = [{ id: 'svc-db', kind: 'postgres' }];
  const variables = [
    { service_id: 'svc-db', key: 'DATABASE_URL', value: 'postgres://managed', managed: true },
    { service_id: 'svc-web', key: 'DATABASE_URL', value: 'postgres://user:pw@ep-x.eu-central-1.aws.neon.tech/app?sslmode=require', managed: false },
  ];
  const { sb, docker } = fakes({ services, variables });
  const runtime = createRuntime({ sb, docker, config, proxy: createProxy(), routeFor });
  const vars = await runtime.variablesFor({ id: 'svc-web', project_id: 'p' });
  assert.equal(vars.DATABASE_URL, 'postgres://user:pw@ep-x.eu-central-1.aws.neon.tech/app?sslmode=require');
});
