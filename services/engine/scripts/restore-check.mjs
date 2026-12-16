// End-to-end backup check on the engine server: fills a PostgreSQL and a Redis with data, backs
// them up the way the engine does (dump, gzip, upload to the private Storage bucket), downloads the
// files again, restores them into brand-new databases and compares the data. Removes everything.
//
//   sudo bash -c 'set -a; . /etc/fbnex/engine.env; set +a; node services/engine/scripts/restore-check.mjs'
import { gzipSync, gunzipSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { writeFileSync, rmSync } from 'node:fs';
import { docker } from '../src/docker.mjs';
import { createSupabase } from '../src/supabase.mjs';
import { containerLimits, databaseSpec, newPassword } from '../src/runtime.mjs';

const sb = createSupabase(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const limits = containerLimits({ memory: '512m', cpus: '1' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const folder = randomUUID();
const cleanup = [];
const uploaded = [];
const results = [];

async function start(kind, name, password, volume, command) {
  const spec = databaseSpec(kind, 'db', password);
  const env = Object.entries(spec.env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  await docker(['run', '-d', '--name', name, '--label', 'fbnex.smoke=1', '-v', `${volume}:${spec.mount}`, ...limits, ...env, spec.image, ...(command ?? spec.command)], { timeout: 300000 });
  cleanup.push(['rm', '-f', name], ['volume', 'rm', volume]);
  for (let i = 0; i < 60; i += 1) {
    if (await docker(['exec', name, ...spec.health]).then(() => true, () => false)) return;
    await sleep(1000);
  }
  throw new Error(`${kind} not ready`);
}

/** Copies a local buffer into a container as a file (what `docker cp` does with a host file). */
async function copyIn(buffer, container, target) {
  const tmp = `/tmp/fbnex-restore-${randomUUID()}`;
  writeFileSync(tmp, buffer, { mode: 0o644 }); // readable by the database user inside the container
  try { await docker(['cp', tmp, `${container}:${target}`]); } finally { rmSync(tmp, { force: true }); }
}

async function check(name, fn) {
  try { results.push(`PASS  ${name}: ${await fn()}`); } catch (error) { results.push(`FAIL  ${name}: ${error.message}`); }
}

await check('PostgreSQL backup and restore', async () => {
  await start('postgres', 'fbnex-restore-pg-a', newPassword(), 'fbnex-restore-pg-a');
  const psql = (name, sql) => docker(['exec', name, 'psql', '-U', 'fbnex', '-d', 'app', '-tAc', sql]);
  await psql('fbnex-restore-pg-a', "create table orders (id int primary key, item text); insert into orders select g, 'item ' || g from generate_series(1, 5000) g");
  const fingerprint = "select count(*) || ':' || md5(string_agg(id || item, ',' order by id)) from orders";
  const before = await psql('fbnex-restore-pg-a', fingerprint);

  // Exactly what the engine's daily backup does.
  const dump = await docker(['exec', 'fbnex-restore-pg-a', 'pg_dump', '-U', 'fbnex', '-d', 'app', '--no-owner', '--clean', '--if-exists'], { binary: true, maxBuffer: 1024 ** 3 });
  const path = `${folder}/check.sql.gz`;
  await sb.storageUpload('backups', path, gzipSync(dump), 'application/gzip');
  uploaded.push(path);

  // Restore into a brand-new database from the downloaded file.
  const sql = gunzipSync(await sb.storageDownload('backups', path));
  await start('postgres', 'fbnex-restore-pg-b', newPassword(), 'fbnex-restore-pg-b');
  await copyIn(sql, 'fbnex-restore-pg-b', '/tmp/restore.sql');
  await docker(['exec', 'fbnex-restore-pg-b', 'psql', '-U', 'fbnex', '-d', 'app', '-v', 'ON_ERROR_STOP=1', '-q', '-f', '/tmp/restore.sql']);
  const after = await psql('fbnex-restore-pg-b', fingerprint);
  if (before !== after) throw new Error(`data differs: ${before} vs ${after}`);
  return `5000 rows identical after upload, download and restore into a new database (${dump.length} bytes dumped)`;
});

await check('Redis backup and restore', async () => {
  const password = newPassword();
  await start('redis', 'fbnex-restore-redis-a', password, 'fbnex-restore-redis-a');
  const cli = (name, pw, ...args) => docker(['exec', name, 'redis-cli', '-a', pw, '--no-auth-warning', ...args]);
  await cli('fbnex-restore-redis-a', password, 'SET', 'greeting', 'restored-ok');
  await cli('fbnex-restore-redis-a', password, 'SAVE');
  const rdb = await docker(['exec', 'fbnex-restore-redis-a', 'cat', '/data/dump.rdb'], { binary: true });
  const path = `${folder}/check.rdb.gz`;
  await sb.storageUpload('backups', path, gzipSync(rdb), 'application/gzip');
  uploaded.push(path);

  // Restore: a new Redis started on an empty volume, then stopped, the RDB file copied in, started again.
  const file = gunzipSync(await sb.storageDownload('backups', path));
  const newPw = newPassword();
  await start('redis', 'fbnex-restore-redis-b', newPw, 'fbnex-restore-redis-b', ['redis-server', '--requirepass', newPw]);
  await docker(['stop', 'fbnex-restore-redis-b']);
  await copyIn(file, 'fbnex-restore-redis-b', '/data/dump.rdb');
  await docker(['start', 'fbnex-restore-redis-b']);
  let value = '';
  for (let i = 0; i < 30 && value !== 'restored-ok'; i += 1) {
    await sleep(1000);
    value = await cli('fbnex-restore-redis-b', newPw, 'GET', 'greeting').catch(() => '');
  }
  if (value !== 'restored-ok') throw new Error(`value after restore: ${value || '(none)'}`);
  return 'key restored into a new Redis from the downloaded file';
});

await sb.storageRemove('backups', uploaded).catch(() => {});
for (const args of cleanup.reverse()) await docker(args).catch(() => {});
results.forEach((r) => console.log(r));
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
