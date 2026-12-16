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
    { id: 'd1', hostname: 'shop.example.com', status: 'pending', last_error: null, service: { id: 's', name: 'web', project_id: 'proj1234-x' } },
    { id: 'd2', hostname: 'other.example.com', status: 'pending', last_error: null, service: { id: 's', name: 'web', project_id: 'proj1234-x' } },
  ];
  const { sb, docker } = fakes({ domains });
  const proxy = createProxy();
  proxy.set('web-proj1234', 4321);
  const resolve = async (host) => (host === 'shop.example.com' ? ['1.2.3.4'] : ['5.6.7.8']);
  const runtime = createRuntime({ sb, docker, config, proxy, routeFor, resolve });
  assert.equal(await runtime.syncDomains(), 1);
  assert.equal(domains[0].status, 'active');
  assert.ok(domains[0].verified_at);
  assert.equal(domains[1].status, 'pending');
  assert.match(domains[1].last_error, /instead of 1.2.3.4/);
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const ask = (d) => fetch(`http://127.0.0.1:${port}/__fbnex/tls-allowed?domain=${d}`).then((r) => r.status);
  assert.equal(await ask('shop.example.com'), 200);
  assert.equal(await ask('other.example.com'), 404);
  await proxy.close();
});

test('cleanup removes containers and volumes of deleted services only', async () => {
  const { sb, docker, calls } = fakes({ services: [{ id: 'keep' }], containers: 'fbnex-web-a|keep\nfbnex-db-old|gone\n' });
  const runtime = createRuntime({ sb, docker, config, proxy: createProxy(), routeFor });
  assert.equal(await runtime.cleanup(), 1);
  assert.ok(calls.some((c) => c[0] === 'rm' && c.includes('fbnex-db-old')));
  assert.ok(calls.some((c) => c[0] === 'volume' && c.includes(volumeFor('gone'))));
  assert.ok(!calls.some((c) => c[0] === 'rm' && c.includes('fbnex-web-a')));
});
