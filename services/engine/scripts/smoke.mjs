// Real-Docker check of the engine on the machine it runs on: builds every example app with the
// same detection and container limits as a deployment, checks it answers, restarts it after a crash,
// provisions PostgreSQL and Redis on a private network, then removes everything it created.
//
//   sudo node services/engine/scripts/smoke.mjs      (root is needed only to simulate the crash)
import { readFileSync, statSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docker, dockerStream } from '../src/docker.mjs';
import { detectBuild, APP_PORT } from '../src/detect.mjs';
import { containerLimits, databaseSpec, newPassword } from '../src/runtime.mjs';

const examples = fileURLToPath(new URL('../examples/', import.meta.url));
const limits = containerLimits({ memory: '512m', cpus: '1' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const cleanup = [];

const read = (dir) => (path) => { try { return statSync(join(dir, path)).isFile() ? readFileSync(join(dir, path), 'utf8') : null; } catch { return null; } };
const portOf = async (name) => Number((await docker(['port', name, String(APP_PORT)])).split('\n')[0].split(':').pop());

async function answers(port, marker, seconds = 120) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    try {
      const body = await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) })).text();
      if (body.includes(marker)) return true;
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  return false;
}

async function check(name, fn) {
  const started = Date.now();
  try {
    results.push({ name, ok: true, detail: await fn() });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message.slice(0, 300) });
  }
  results.at(-1).s = Math.round((Date.now() - started) / 1000);
}

for (const example of readdirSync(examples)) {
  await check(`build and run: ${example}`, async () => {
    const dir = join(examples, example);
    const plan = detectBuild(read(dir));
    const work = mkdtempSync(join(tmpdir(), 'fbnex-smoke-'));
    const dockerfile = plan.dockerfile ? join(work, 'Dockerfile') : join(dir, 'Dockerfile');
    if (plan.dockerfile) writeFileSync(dockerfile, plan.dockerfile);
    const image = `fbnex-smoke/${example}:latest`;
    const tail = [];
    const code = await dockerStream(['build', '--progress=plain', '-t', image, '-f', dockerfile, dir], (l) => { tail.push(l); if (tail.length > 12) tail.shift(); });
    rmSync(work, { recursive: true, force: true });
    if (code !== 0) throw new Error(`build exit ${code}: ${tail.join(' | ')}`);
    const name = `fbnex-smoke-${example}`;
    await docker(['rm', '-f', name]).catch(() => {});
    await docker(['run', '-d', '--name', name, '--label', 'fbnex.smoke=1', '-e', `PORT=${APP_PORT}`, ...limits, '-p', `127.0.0.1::${APP_PORT}`, image]);
    cleanup.push(['rm', '-f', name], ['rmi', image]);
    if (!(await answers(await portOf(name), `fbnex-example-${example}`))) throw new Error('did not answer with its marker');
    return `${plan.runtime}, answered`;
  });
}

await check('restart after a crash', async () => {
  const name = 'fbnex-smoke-node';
  const before = Number(await docker(['inspect', '-f', '{{.RestartCount}}', name]));
  process.kill(Number(await docker(['inspect', '-f', '{{.State.Pid}}', name])), 'SIGKILL'); // a crash, not a stop
  for (let i = 0; i < 30; i += 1) {
    await sleep(1000);
    const count = Number(await docker(['inspect', '-f', '{{.RestartCount}}', name]));
    if (count > before && await answers(await portOf(name), 'fbnex-example-node', 30)) return `restarted (${before} -> ${count}) and answering again`;
  }
  throw new Error('not restarted within 30 s');
});

await check('hardening is applied', async () => {
  const out = await docker(['inspect', '-f', '{{.HostConfig.SecurityOpt}} pids={{.HostConfig.PidsLimit}} mem={{.HostConfig.Memory}} drop={{.HostConfig.CapDrop}} log={{.HostConfig.LogConfig.Config}}', 'fbnex-smoke-node']);
  if (!/no-new-privileges/.test(out) || !/pids=256/.test(out) || !/NET_RAW/.test(out) || !/max-size:10m/.test(out)) throw new Error(out);
  return out;
});

for (const kind of ['postgres', 'redis']) {
  await check(`managed ${kind} on a private network`, async () => {
    const network = `fbnex-net-smoke-${kind}`;
    const name = `fbnex-smoke-${kind}`;
    const spec = databaseSpec(kind, 'db', newPassword());
    await docker(['network', 'create', network]).catch(() => {});
    await docker(['rm', '-f', name]).catch(() => {});
    const env = Object.entries(spec.env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
    await docker(['run', '-d', '--name', name, '--label', 'fbnex.smoke=1', '--network', network, '--network-alias', 'db',
      '-v', `${name}-data:${spec.mount}`, ...limits, ...env, spec.image, ...spec.command], { timeout: 300000 });
    cleanup.push(['rm', '-f', name], ['volume', 'rm', `${name}-data`], ['network', 'rm', network]);
    let ready = false;
    for (let i = 0; i < 60 && !ready; i += 1) {
      ready = await docker(['exec', name, ...spec.health]).then(() => true, () => false);
      if (!ready) await sleep(1000);
    }
    if (!ready) throw new Error('not ready in 60 s');
    // Another container on the project network reaches it by name, with the URL apps receive.
    const url = spec.variable[1];
    const probe = kind === 'postgres'
      ? ['run', '--rm', '--network', network, spec.image, 'psql', url, '-tAc', 'select 40 + 2']
      : ['run', '--rm', '--network', network, spec.image, 'redis-cli', '-u', url, '--no-auth-warning', 'ping'];
    const out = (await docker(probe, { timeout: 120000 })).trim();
    if (!['42', 'PONG'].includes(out)) throw new Error(`probe answered ${out}`);
    // Not reachable from outside its network.
    const outside = await docker(['run', '--rm', spec.image, 'sh', '-c', kind === 'postgres' ? 'pg_isready -h db -t 3' : 'timeout 5 redis-cli -h db ping'], { timeout: 60000 }).then(() => 'reachable', () => 'unreachable');
    if (outside !== 'unreachable') throw new Error('reachable from outside the project network');
    return `${spec.variable[0]} works inside the project network (${out}), unreachable outside`;
  });
}

for (const args of cleanup.reverse()) await docker(args).catch(() => {});
const left = await docker(['ps', '-aq', '--filter', 'label=fbnex.smoke=1']);
results.push({ name: 'everything removed afterwards', ok: !left, detail: left ? `left: ${left}` : 'no smoke containers left', s: 0 });

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  (${r.s}s)  ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
