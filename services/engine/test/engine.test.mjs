// The engine's deployment flow with Docker, GitHub and Supabase replaced by in-memory fakes.
// A real HTTP server stands in for the container, so the health check and proxy are exercised.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createEngine, containerFor, withBuildArgs, PUBLIC_BUILD_VAR } from '../src/engine.mjs';
import { createProxy, platformSuffix } from '../src/proxy.mjs';

const TAR = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
const work = mkdtempSync(join(tmpdir(), 'fbnex-engine-test-'));
after(() => rmSync(work, { recursive: true, force: true }));

// A repository tarball as GitHub serves it: everything inside one top-level folder.
function makeTarball(files) {
  const dir = mkdtempSync(join(work, 'repo-'));
  mkdirSync(join(dir, 'acme-shop-abc1234'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'acme-shop-abc1234', name), text);
  const file = join(dir, 'repo.tar.gz');
  execFileSync(TAR, ['-czf', file, '-C', dir, 'acme-shop-abc1234']);
  return file;
}
const goodRepo = makeTarball({ 'package.json': JSON.stringify({ scripts: { start: 'node server.js' } }), 'server.js': '' });

// The "container": a real HTTP server.
const app = createServer((req, res) => res.end('hello from the container'));
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const appPort = app.address().port;
after(() => app.close());

function fakeSupabase() {
  const tables = {
    services: [{ id: 'svc-1', name: 'web', kind: 'web', repository: 'acme/shop', project_id: '61df4bb3-aaaa', status: 'not_deployed' }],
    projects: [{ id: '61df4bb3-aaaa', owner_id: 'user-1' }],
    profiles: [{ id: 'user-1', memory_mb: 512 }],
    deployments: [],
    github_repositories: [],
    deployment_logs: [],
    service_variables: [{ service_id: 'svc-1', key: 'API_TOKEN', value: 'secret-value', managed: false }],
  };
  const match = (row, query) => query.split('&').filter((p) => !p.startsWith('select=')).every((p) => {
    const [col, cond] = p.split('=');
    const [op, ...rest] = cond.split('.');
    const value = rest.join('.');
    if (op === 'eq') return String(row[col]) === value;
    if (op === 'neq') return String(row[col]) !== value;
    if (op === 'in') return value.slice(1, -1).split(',').includes(String(row[col]));
    return true;
  });
  return {
    tables,
    select: async (t, q) => tables[t].filter((r) => match(r, q)).map((r) => ({ ...r })),
    insert: async (t, rows) => { tables[t].push(...rows); },
    upsert: async (t, rows) => { for (const r of rows) { tables[t] = tables[t].filter((x) => !(x.service_id === r.service_id && x.key === r.key)); tables[t].push(r); } },
    delete: async () => {},
    update: async (t, q, patch) => { tables[t].filter((r) => match(r, q)).forEach((r) => Object.assign(r, patch)); },
    rpc: async () => {
      const next = tables.deployments.find((d) => d.status === 'queued');
      if (!next) return [];
      next.status = 'building';
      return [{ ...next }];
    },
  };
}

function fakeDocker({ buildExit = 0, healthy = true } = {}) {
  const containers = new Map();
  const calls = [];
  const docker = async (args) => {
    calls.push(args);
    const [cmd] = args;
    if (cmd === 'run') { const name = args[args.indexOf('--name') + 1]; containers.set(name, true); return 'id'; }
    if (cmd === 'port') return `127.0.0.1:${healthy ? appPort : 1}`;
    if (cmd === 'inspect') return containers.get(args.at(-1)) ? 'true' : 'false';
    if (cmd === 'rm') { containers.delete(args.at(-1)); return ''; }
    return '';
  };
  const dockerStream = async (args, onLine) => { calls.push(args); onLine('#1 building'); return buildExit; };
  return { docker, dockerStream, followLogs: () => ({ stop() {} }), containers, calls };
}

const github = {
  installationToken: async () => null,
  resolveCommit: async () => 'abc1234def5678abc1234def5678abc1234def56',
  downloadTarball: async (_repo, _sha, _token, file) => { writeFileSync(file, (await import('node:fs')).readFileSync(goodRepo)); },
};

const config = { memory: '256m', cpus: '0.5', healthTimeoutMs: 1500, healthIntervalMs: 100, workerSettleMs: 10, runtimeLogLimit: 100, urlTemplate: 'http://{route}.localhost:8088' };

function setup(dockerOptions) {
  const sb = fakeSupabase();
  const d = fakeDocker(dockerOptions);
  const proxy = createProxy();
  const engine = createEngine({ sb, ...d, github, proxy, config });
  return { sb, d, proxy, engine };
}

const queue = (sb, id, extra = {}) => sb.tables.deployments.push({ id, service_id: 'svc-1', status: 'queued', commit_sha: null, ...extra });

test('a deployment is built, health-checked, routed and goes live', async () => {
  const { sb, d, proxy, engine } = setup();
  queue(sb, 'dep-1111-aaaa');
  assert.equal(await engine.tick(), true);
  const dep = sb.tables.deployments[0];
  assert.equal(dep.status, 'live', dep.error);
  assert.equal(dep.commit_sha, 'abc1234def5678abc1234def5678abc1234def56');
  assert.equal(dep.url, 'http://web.localhost:8088', 'the public address uses the site name');
  assert.equal(sb.tables.services[0].slug, 'web');
  assert.equal(sb.tables.services[0].status, 'running');
  assert.equal(proxy.get('web-61df4bb3').port, appPort);
  const build = d.calls.find((c) => c[0] === 'build');
  assert.ok(build.includes('fbnex/web:abc1234def56'));
  const run = d.calls.find((c) => c[0] === 'run');
  assert.ok(run.includes('PORT=8080'));
  assert.equal(run[run.indexOf('--memory') + 1], '512m', 'the container gets the memory of its owner plan');
  assert.ok(run.includes('no-new-privileges') && run.includes('--pids-limit') && run.includes('max-size=10m'), 'containers are hardened');
  assert.ok(run.includes('--env-file') && run.includes('fbnex-net-61df4bb3'), 'variables through a file, on the project network');
  assert.ok(sb.tables.deployment_logs.some((l) => l.line === 'Environment variables: API_TOKEN'), 'variable names are logged, never values');
  assert.ok(!sb.tables.deployment_logs.some((l) => l.line.includes('secret-value')));
  assert.ok(sb.tables.deployment_logs.some((l) => l.stream === 'build' && l.line === '#1 building'));
  assert.ok(sb.tables.deployment_logs.some((l) => l.line.startsWith('Live at')));
  assert.equal(await engine.tick(), false);
});

test('a new deployment replaces the previous one only after it is healthy', async () => {
  const { sb, d, engine } = setup();
  queue(sb, 'dep-1111-aaaa');
  await engine.tick();
  queue(sb, 'dep-2222-bbbb');
  await engine.tick();
  const [first, second] = sb.tables.deployments;
  assert.equal(second.status, 'live');
  assert.equal(first.status, 'superseded');
  const service = sb.tables.services[0];
  assert.equal(d.containers.has(containerFor(service, 'dep-1111-aaaa')), false);
  assert.equal(d.containers.has(containerFor(service, 'dep-2222-bbbb')), true);
});

test('a failed build leaves the previous deployment serving', async () => {
  const { sb, d, proxy, engine } = setup();
  queue(sb, 'dep-1111-aaaa');
  await engine.tick();
  d.calls.length = 0;
  const failing = setup({ buildExit: 1 });
  // Same state, failing docker: reuse the first engine's tables and proxy.
  const engine2 = createEngine({ sb, ...failing.d, github, proxy, config });
  queue(sb, 'dep-3333-cccc');
  await engine2.tick();
  const [live, failed] = sb.tables.deployments;
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /build failed/);
  assert.equal(live.status, 'live');
  assert.equal(sb.tables.services[0].status, 'running');
  assert.equal(proxy.get('web-61df4bb3').port, appPort);
  assert.ok(sb.tables.deployment_logs.some((l) => l.line === 'The previous deployment keeps serving traffic.'));
});

test('a container that never answers fails its health check and is removed', async () => {
  const { sb, d, engine } = setup({ healthy: false });
  queue(sb, 'dep-4444-dddd');
  await engine.tick();
  const [dep] = sb.tables.deployments;
  assert.equal(dep.status, 'failed');
  assert.match(dep.error, /did not answer on port 8080/);
  assert.equal(d.containers.size, 0);
  assert.equal(sb.tables.services[0].status, 'failed');
});

test('public front-end variables (VITE_, NEXT_PUBLIC_…) reach the build; secrets never do', async () => {
  const { sb, d, engine } = setup();
  sb.tables.service_variables.push({ service_id: 'svc-1', key: 'VITE_API_URL', value: 'https://api.example.com', managed: false });
  queue(sb, 'dep-bvar-aaaa');
  await engine.tick();
  assert.equal(sb.tables.deployments[0].status, 'live', sb.tables.deployments[0].error);
  const build = d.calls.find((c) => c[0] === 'build');
  assert.ok(build.includes('VITE_API_URL=https://api.example.com'));
  assert.ok(!build.some((a) => a.includes('API_TOKEN') || a.includes('secret-value')), 'a secret stays out of the build');
  assert.ok(sb.tables.deployment_logs.some((l) => l.line === 'Variables given to the build: VITE_API_URL'));
  // The generated Dockerfile declares them, so "npm run build" sees them.
  assert.equal(withBuildArgs('FROM node:22-alpine\nWORKDIR /app\nCOPY . .', ['VITE_API_URL', 'NEXT_PUBLIC_X']), 'FROM node:22-alpine\nWORKDIR /app\nARG VITE_API_URL\nARG NEXT_PUBLIC_X\nCOPY . .');
  assert.ok(PUBLIC_BUILD_VAR.test('NEXT_PUBLIC_API_URL') && !PUBLIC_BUILD_VAR.test('DATABASE_URL') && !PUBLIC_BUILD_VAR.test('STRIPE_SECRET_KEY'));
});

test('the proxy forwards requests to the live container', async () => {
  const proxy = createProxy();
  proxy.set('web-61df4bb3', appPort);
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const fetchHost = (host) => new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: '/', headers: { host } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
  assert.deepEqual(await fetchHost(`web-61df4bb3.localhost:${port}`), { status: 200, body: 'hello from the container' });
  assert.equal((await fetchHost(`other.localhost:${port}`)).status, 404);
  await proxy.close();
});

test('the proxy allows on-demand certificates only for live routes', async () => {
  const proxy = createProxy();
  proxy.set('web-61df4bb3', appPort);
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const ask = (domain) => fetch(`http://127.0.0.1:${port}/__fbnex/tls-allowed?domain=${domain}`).then((r) => r.status);
  assert.equal(await ask('web-61df4bb3.1-2-3-4.sslip.io'), 200);
  assert.equal(await ask('evil.1-2-3-4.sslip.io'), 404);
  await proxy.close();
});

test('on fbnex.com, only <site>.fbnex.com and active custom domains reach a site or get a certificate', async () => {
  const proxy = createProxy({ suffix: platformSuffix('https://{route}.fbnex.com') });
  proxy.set('bafly', appPort);
  proxy.set('bafly-site', appPort);
  proxy.setDomains([['api.bafly.online', 'bafly']]);
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const ask = (domain) => fetch(`http://127.0.0.1:${port}/__fbnex/tls-allowed?domain=${domain}`).then((r) => r.status);
  assert.equal(await ask('bafly.fbnex.com'), 200);
  assert.equal(await ask('api.bafly.online'), 200, 'an active custom domain');
  // A domain still waiting for its DNS check must not land on the site that shares its first word.
  assert.equal(await ask('bafly.online'), 404);
  assert.equal(await ask('bafly.attacker.example'), 404, 'a stranger pointing a name at the server');
  assert.equal(await ask('x.bafly.fbnex.com'), 404);
  proxy.setDomains([['api.bafly.online', 'bafly'], ['bafly.online', 'bafly-site']]);
  assert.equal(await ask('bafly.online'), 200, 'routed once the domain is active');
  await proxy.close();
});

test('the status address reports health as JSON and is allowed a certificate', async () => {
  let healthy = true;
  const proxy = createProxy({ health: async () => ({ ok: healthy, diskFreePercent: 80 }) });
  await proxy.listen(0, '127.0.0.1');
  const port = proxy.server.address().port;
  const status = () => new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path: '/', headers: { host: 'fbnex-status.1-2-3-4.sslip.io' } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ code: res.statusCode, body: JSON.parse(body) }));
    }).on('error', reject);
  });
  assert.deepEqual(await status(), { code: 200, body: { ok: true, diskFreePercent: 80 } });
  healthy = false;
  assert.equal((await status()).code, 503);
  assert.equal((await fetch(`http://127.0.0.1:${port}/__fbnex/tls-allowed?domain=fbnex-status.1-2-3-4.sslip.io`)).status, 200);
  await proxy.close();
});

test('a build is refused early when the disk is almost full, and the live deployment stays', async () => {
  const { sb, d, engine } = setup();
  queue(sb, 'dep-1111-aaaa');
  await engine.tick();
  const lowDisk = createEngine({ sb, ...d, github, proxy: createProxy(), config: { ...config, diskStat: () => ({ bavail: 5, blocks: 100 }) } });
  queue(sb, 'dep-5555-eeee');
  await lowDisk.tick();
  const [live, refused] = sb.tables.deployments;
  assert.equal(refused.status, 'failed');
  assert.match(refused.error, /low on disk space/);
  assert.equal(live.status, 'live');
  assert.equal(sb.tables.services[0].status, 'running');
});

test('a site is built from uploaded files (a ZIP of a folder)', async () => {
  const dir = mkdtempSync(join(work, 'upload-'));
  mkdirSync(join(dir, 'my-site'));
  writeFileSync(join(dir, 'my-site', 'index.html'), '<h1>uploaded</h1>');
  const zipFile = join(dir, 'site.zip');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  execFileSync(python, ['-c', 'import sys, zipfile, os; z = zipfile.ZipFile(sys.argv[1], "w"); z.write(os.path.join(sys.argv[2], "my-site", "index.html"), "my-site/index.html"); z.close()', zipFile, dir]);
  const { sb, d, engine } = setup();
  sb.storageDownload = async (bucket, path) => { assert.equal(bucket, 'uploads'); assert.equal(path, 'svc-1/site.zip'); return readFileSync(zipFile); };
  queue(sb, 'dep-7777-gggg', { source_path: 'svc-1/site.zip' });
  await engine.tick();
  const [dep] = sb.tables.deployments;
  assert.equal(dep.status, 'live', dep.error);
  const build = d.calls.find((c) => c[0] === 'build');
  assert.ok(build.at(-1).endsWith('my-site'), 'built from inside the uploaded folder');
  assert.ok(sb.tables.deployment_logs.some((l) => l.line === 'Source: uploaded files'));
});

test('site names: the service name first, then numbered, then the project-specific one', async () => {
  const { slugCandidates, legacyRoute } = await import('../src/engine.mjs');
  const service = { name: 'Baramoney', project_id: '6b29614f-aaaa' };
  const names = slugCandidates(service);
  assert.equal(names[0], 'baramoney');
  assert.equal(names[1], 'baramoney-2');
  assert.equal(names.at(-1), legacyRoute(service));
  assert.equal(slugCandidates({ name: '9lives', project_id: 'abcdefgh-1' })[0], 'site-9lives');
});

test('the Site plan publishes simple sites only; an app asks for Starter', async () => {
  const { sb, d, engine } = setup();
  sb.tables.profiles[0].plan = 'site';
  queue(sb, 'dep-site-aaaa');
  await engine.tick();
  const dep = sb.tables.deployments[0];
  assert.equal(dep.status, 'failed');
  assert.match(dep.error, /Site plan publishes simple sites.*Starter/);
  assert.ok(!d.calls.some((c) => c[0] === 'build'), 'nothing is built');
});

test('an external database URL reaches the container through a private file and never the logs', async () => {
  const { sb, d, engine } = setup();
  const secret = 'postgres://user:S3cr3t-pw@ep-x.eu-central-1.aws.neon.tech/app?sslmode=require';
  sb.tables.service_variables.push({ service_id: 'svc-1', key: 'DATABASE_URL', value: secret, managed: false });
  queue(sb, 'dep-ext-aaaa');
  await engine.tick();
  assert.equal(sb.tables.deployments[0].status, 'live', sb.tables.deployments[0].error);
  const logs = JSON.stringify(sb.tables.deployment_logs);
  assert.ok(logs.includes('DATABASE_URL'), 'the variable name is logged');
  assert.ok(!logs.includes('S3cr3t-pw'), 'its value is not');
  assert.ok(!d.calls.flat().some((a) => String(a).includes('S3cr3t-pw')), 'the value is never on a docker command line');
  assert.ok(!d.calls.find((c) => c[0] === 'build').some((a) => String(a).includes('DATABASE_URL')), 'builds do not receive it');
});

test('publishing an uploaded site again (no repository) reuses its last upload', async () => {
  const dir = mkdtempSync(join(work, 'again-'));
  mkdirSync(join(dir, 'my-site'));
  writeFileSync(join(dir, 'my-site', 'index.html'), '<h1>again</h1>');
  const zipFile = join(dir, 'site.zip');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  execFileSync(python, ['-c', 'import sys, zipfile, os; z = zipfile.ZipFile(sys.argv[1], "w"); z.write(os.path.join(sys.argv[2], "my-site", "index.html"), "my-site/index.html"); z.close()', zipFile, dir]);
  const { sb, engine } = setup();
  sb.tables.services[0].repository = null;
  sb.tables.deployments.push({ id: 'dep-old-aaaa', service_id: 'svc-1', status: 'superseded', source_path: 'svc-1/site.zip', created_at: '2026-12-01T00:00:00Z' });
  sb.storageDownload = async (_bucket, path) => { assert.equal(path, 'svc-1/site.zip'); return readFileSync(zipFile); };
  queue(sb, 'dep-new-bbbb'); // a manual deployment, as after connecting a database
  await engine.tick();
  const dep = sb.tables.deployments.find((x) => x.id === 'dep-new-bbbb');
  assert.equal(dep.status, 'live', dep.error);
  assert.equal(dep.source_path, 'svc-1/site.zip');
});

// The owner gets an email the first time a site goes live and whenever a publish fails.
function setupWithMail(dockerOptions) {
  const sb = fakeSupabase();
  const claim = sb.rpc;
  sb.rpc = async (fn, args) => (fn === 'owner_contact' ? [{ email: 'ana@test.dev', display_name: 'Ana' }] : claim(fn, args));
  const d = fakeDocker(dockerOptions);
  const sent = [];
  const mailer = { enabled: true, send: async (m) => { sent.push(m); return true; } };
  const engine = createEngine({ sb, ...d, github, proxy: createProxy(), config, mailer });
  return { sb, engine, sent };
}

test('the first time a site goes live its owner gets one email; later versions send none', async () => {
  const { sb, engine, sent } = setupWithMail();
  queue(sb, 'dep-mail-1111');
  await engine.tick();
  assert.equal(sb.tables.deployments[0].status, 'live', sb.tables.deployments[0].error);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'ana@test.dev');
  assert.match(sent[0].subject, /web está no ar/);
  queue(sb, 'dep-mail-2222');
  await engine.tick();
  assert.equal(sent.length, 1, 'no email for a second version');
});

test('a failed publish emails the owner with a link to the logs', async () => {
  const { sb, engine, sent } = setupWithMail({ buildExit: 1 });
  queue(sb, 'dep-mail-fail');
  await engine.tick();
  assert.equal(sb.tables.deployments[0].status, 'failed');
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /falhou/);
  assert.ok(sent[0].html.includes('#/logs/dep-mail-fail'));
});

/** A ZIP of a repository with a frontend/ and a backend/ folder, as many Render projects have. */
function twoFolderZip() {
  const dir = mkdtempSync(join(work, 'two-'));
  mkdirSync(join(dir, 'my-repo', 'frontend'), { recursive: true });
  mkdirSync(join(dir, 'my-repo', 'backend'), { recursive: true });
  writeFileSync(join(dir, 'my-repo', 'frontend', 'index.html'), '<h1>front</h1>');
  writeFileSync(join(dir, 'my-repo', 'backend', 'index.html'), '<h1>back</h1>');
  const zipFile = join(dir, 'repo.zip');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  execFileSync(python, ['-c', 'import sys, zipfile, os; z = zipfile.ZipFile(sys.argv[1], "w"); [z.write(os.path.join(sys.argv[2], p), p) for p in ["my-repo/frontend/index.html", "my-repo/backend/index.html"]]; z.close()', zipFile, dir]);
  return zipFile;
}

test('the app folder set on the site (backend/) wins over the folder FBNEX would pick', async () => {
  const zipFile = twoFolderZip();
  const { sb, d, engine } = setup();
  sb.tables.services[0].root_dir = 'backend';
  sb.storageDownload = async () => readFileSync(zipFile);
  queue(sb, 'dep-root-aaaa', { source_path: 'svc-1/repo.zip' });
  await engine.tick();
  const [dep] = sb.tables.deployments;
  assert.equal(dep.status, 'live', dep.error);
  assert.ok(d.calls.find((c) => c[0] === 'build').at(-1).endsWith('backend'), 'built from backend/');
  assert.ok(sb.tables.deployment_logs.some((l) => /Building from the folder backend\/, as set on the site/.test(l.line)));
});

test('an app folder that is not in the repository fails with a clear reason, and never leaves it', async () => {
  const zipFile = twoFolderZip();
  for (const root of ['api', '../../etc']) {
    const { sb, d, engine } = setup();
    sb.tables.services[0].root_dir = root;
    sb.storageDownload = async () => readFileSync(zipFile);
    queue(sb, `dep-miss-${root.length}aaa`, { source_path: 'svc-1/repo.zip' });
    await engine.tick();
    const [dep] = sb.tables.deployments;
    assert.equal(dep.status, 'failed');
    assert.match(dep.error, /is not in the repository/);
    assert.equal(d.calls.find((c) => c[0] === 'build'), undefined, 'nothing was built');
  }
});

test('an app inside a folder of the repository (site/) is built from that folder', async () => {
  const dir = mkdtempSync(join(work, 'nested-'));
  mkdirSync(join(dir, 'my-repo', 'site'), { recursive: true });
  writeFileSync(join(dir, 'my-repo', 'README.md'), '# repo');
  writeFileSync(join(dir, 'my-repo', 'site', 'index.html'), '<h1>nested</h1>');
  const zipFile = join(dir, 'site.zip');
  const python = process.platform === 'win32' ? 'python' : 'python3';
  execFileSync(python, ['-c', 'import sys, zipfile, os; z = zipfile.ZipFile(sys.argv[1], "w"); [z.write(os.path.join(sys.argv[2], p), p) for p in ["my-repo/README.md", "my-repo/site/index.html"]]; z.close()', zipFile, dir]);
  const { sb, d, engine } = setup();
  sb.storageDownload = async () => readFileSync(zipFile);
  queue(sb, 'dep-nest-aaaa', { source_path: 'svc-1/site.zip' });
  await engine.tick();
  const [dep] = sb.tables.deployments;
  assert.equal(dep.status, 'live', dep.error);
  assert.ok(d.calls.find((c) => c[0] === 'build').at(-1).endsWith('site'), 'built from site/');
  assert.ok(sb.tables.deployment_logs.some((l) => /Building from the folder site\//.test(l.line)));
});
