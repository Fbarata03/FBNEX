// What keeps services running after their deployment: managed databases, environment variables,
// the private network of each project, resource metrics, custom domains and cleanup.
// The parsing helpers are pure and tested on their own.
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { Resolver } from 'node:dns/promises';

// Domains are checked against public resolvers, not the server's own: a cloud resolver can keep an
// old answer for hours after the owner changed the DNS, which flipped a working domain to "error".
const publicDns = new Resolver({ timeout: 5000, tries: 2 });
publicDns.setServers(['1.1.1.1', '8.8.8.8']);
const resolve4 = (host) => publicDns.resolve4(host);
const resolveTxt = (name) => publicDns.resolveTxt(name);

export const DATABASE_KINDS = ['postgres', 'redis'];
export const networkFor = (projectId) => `fbnex-net-${projectId.slice(0, 8)}`;
export const volumeFor = (serviceId) => `fbnex-data-${serviceId}`;

/** How each managed database runs: image, arguments, the variable apps receive, its health check. */
export function databaseSpec(kind, alias, password) {
  if (kind === 'postgres') {
    return {
      image: 'postgres:16-alpine',
      env: { POSTGRES_USER: 'fbnex', POSTGRES_PASSWORD: password, POSTGRES_DB: 'app' },
      mount: '/var/lib/postgresql/data',
      command: [],
      variable: ['DATABASE_URL', `postgres://fbnex:${password}@${alias}:5432/app`],
      health: ['pg_isready', '-U', 'fbnex', '-d', 'app'],
    };
  }
  if (kind === 'redis') {
    return {
      image: 'redis:7-alpine',
      env: {},
      mount: '/data',
      command: ['redis-server', '--requirepass', password, '--appendonly', 'yes'],
      variable: ['REDIS_URL', `redis://default:${password}@${alias}:6379`],
      health: ['redis-cli', '-a', password, '--no-auth-warning', 'ping'],
    };
  }
  throw new Error(`${kind} is not a managed database.`);
}

/**
 * Limits and hardening every FBNEX container runs with: memory, CPU and process caps, no privilege
 * escalation, no raw sockets or device nodes, and bounded log files so one service cannot fill the disk.
 */
export function containerLimits({ memory, cpus, pids = 256 }) {
  return [
    '--memory', memory, '--memory-swap', memory, '--cpus', cpus, '--pids-limit', String(pids),
    '--security-opt', 'no-new-privileges',
    ...['NET_RAW', 'MKNOD', 'SYS_CHROOT', 'AUDIT_WRITE', 'SETFCAP'].flatMap((cap) => ['--cap-drop', cap]),
    '--log-opt', 'max-size=10m', '--log-opt', 'max-file=3',
    '--restart', 'unless-stopped',
  ];
}

/** The password inside a connection URL generated earlier, so a redeploy keeps the same data. */
export function passwordFromUrl(url) {
  try { return decodeURIComponent(new URL(url).password) || null; } catch { return null; }
}

export const newPassword = () => randomBytes(24).toString('hex');

/** "12.5MiB / 512MiB" -> [13107200, 536870912] */
export function parseMemUsage(text) {
  const units = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 };
  return String(text).split('/').map((part) => {
    const m = part.trim().match(/^([\d.]+)\s*([A-Za-z]+)$/);
    return m ? Math.round(Number(m[1]) * (units[m[2].toUpperCase()] ?? 1)) : 0;
  });
}

/** Lines of `docker stats --format "{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}"` -> Map name -> numbers. */
export function parseStats(output) {
  const stats = new Map();
  for (const line of output.split('\n').filter(Boolean)) {
    const [name, cpu, mem] = line.split('|');
    const [memory, limit] = parseMemUsage(mem);
    stats.set(name, { cpu: Number.parseFloat(cpu) || 0, memory, limit: limit || null });
  }
  return stats;
}

/** Environment file contents: KEY=value lines, values on one line (newlines are escaped). */
export function envFile(vars) {
  return Object.entries(vars).map(([k, v]) => `${k}=${String(v).replace(/\r?\n/g, '\\n')}`).join('\n') + '\n';
}

/** The TXT record that proves control of a domain: _fbnex.<domain> = fbnex-verify=<token>. */
export const ownershipRecord = (hostname, token) => ({ name: `_fbnex.${hostname}`, value: `fbnex-verify=${token}` });

/**
 * Status and message of a custom domain: it must point at this server and carry the ownership
 * TXT record, so an account cannot take over a domain that belongs to someone else.
 */
export function domainState(addresses, publicIp, previous, owned = true) {
  const points = addresses.includes(publicIp);
  if (points && owned) return { status: 'active', lastError: null };
  const problems = [];
  if (!points) problems.push(addresses.length ? `Points to ${addresses.join(', ')} instead of ${publicIp}.` : `No A or CNAME record found yet. Point it to ${publicIp}.`);
  if (!owned) problems.push('Ownership TXT record not found yet.');
  return { status: previous === 'active' ? 'error' : 'pending', lastError: problems.join(' ') };
}

export function createRuntime({ sb, docker, config, proxy, routeFor, resolve = resolve4, resolveText = resolveTxt }) {
  async function ensureNetwork(projectId) {
    const name = networkFor(projectId);
    await docker(['network', 'create', name]).catch((error) => {
      if (!/already exists/.test(error.message)) throw error;
    });
    return name;
  }

  /** Variables a service runs with: database URLs of its project, then its own (which win). */
  async function variablesFor(service) {
    const dbs = await sb.select('services', `project_id=eq.${service.project_id}&kind=in.(postgres,redis)&select=id`);
    const managed = dbs.length
      ? await sb.select('service_variables', `service_id=in.(${dbs.map((d) => d.id).join(',')})&managed=eq.true&select=key,value`)
      : [];
    const own = await sb.select('service_variables', `service_id=eq.${service.id}&managed=eq.false&select=key,value`);
    return Object.fromEntries([...managed, ...own].map((v) => [v.key, v.value]));
  }

  /** Starts (or keeps) the database container of a service, then publishes its connection URL. */
  async function provisionDatabase(service, container, log) {
    const network = await ensureNetwork(service.project_id);
    const existing = await sb.select('service_variables', `service_id=eq.${service.id}&managed=eq.true&select=key,value`);
    const password = passwordFromUrl(existing[0]?.value) ?? newPassword();
    const spec = databaseSpec(service.kind, service.name, password);

    const state = await docker(['inspect', '-f', '{{.State.Running}}', container]).catch(() => 'missing');
    if (state === 'false') await docker(['start', container]);
    if (state === 'missing') {
      log.system(`Creating ${service.kind} with its own volume on the project network...`);
      const env = Object.entries(spec.env).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
      await docker(['run', '-d', '--name', container,
        '--label', `fbnex.service=${service.id}`, '--label', 'fbnex.kind=database',
        '--network', network, '--network-alias', service.name,
        '-v', `${volumeFor(service.id)}:${spec.mount}`,
        ...containerLimits({ memory: config.dbMemory, cpus: config.cpus }),
        ...env, spec.image, ...spec.command]);
    } else {
      log.system('The database is already running; keeping its data.');
    }

    const deadline = Date.now() + config.healthTimeoutMs;
    let ready = false;
    while (!ready && Date.now() < deadline) {
      ready = await docker(['exec', container, ...spec.health], { timeout: 10000 }).then(() => true, () => false);
      if (!ready) await new Promise((r) => setTimeout(r, config.healthIntervalMs));
    }
    if (!ready) throw new Error(`${service.kind} did not become ready.`);

    const [key, value] = spec.variable;
    await sb.upsert('service_variables', [{ service_id: service.id, key, value, managed: true }], 'service_id,key');
    log.system(`Ready. Services in this project receive ${key} (private network only, never public).`);
  }

  /** CPU, memory and restarts of every FBNEX container, stored for the dashboard. */
  async function collectMetrics() {
    const list = await docker(['ps', '--filter', 'label=fbnex.service', '--format', '{{.Names}}|{{.Label "fbnex.service"}}']).catch(() => '');
    const owners = new Map(list.split('\n').filter(Boolean).map((l) => l.split('|')));
    if (!owners.size) return 0;
    const names = [...owners.keys()];
    const stats = parseStats(await docker(['stats', '--no-stream', '--format', '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}', ...names]));
    const restarts = new Map((await docker(['inspect', '-f', '{{.Name}}|{{.RestartCount}}', ...names]))
      .split('\n').filter(Boolean).map((l) => { const [n, c] = l.split('|'); return [n.replace(/^\//, ''), Number(c) || 0]; }));
    const rows = names.filter((n) => stats.has(n)).map((n) => ({
      service_id: owners.get(n),
      cpu_percent: Math.min(stats.get(n).cpu, 99999),
      memory_bytes: stats.get(n).memory,
      memory_limit_bytes: stats.get(n).limit,
      restarts: restarts.get(n) ?? 0,
    }));
    if (rows.length) await sb.insert('service_metrics', rows);
    return rows.length;
  }

  async function pruneMetrics() {
    const cutoff = new Date(Date.now() - config.metricsRetentionMs).toISOString();
    await sb.delete('service_metrics', `created_at=lt.${cutoff}`);
  }

  /** Activates custom domains whose DNS points at this server and routes them through the proxy. */
  async function syncDomains() {
    const domains = await sb.select('domains', 'select=id,hostname,status,last_error,verification_token,service:services(id,name,project_id,kind)');
    const active = new Map();
    for (const d of domains) {
      if (!d.service) continue;
      const addresses = await resolve(d.hostname).catch(() => []);
      const record = ownershipRecord(d.hostname, d.verification_token);
      const texts = await resolveText(record.name).catch(() => []);
      const owned = texts.some((chunks) => chunks.join('') === record.value);
      const { status, lastError } = domainState(addresses, config.publicIp, d.status, owned);
      if (status === 'active') active.set(d.hostname, routeFor(d.service));
      if (status !== d.status || lastError !== d.last_error) {
        const patch = { status, last_error: lastError };
        if (status === 'active') patch.verified_at = new Date().toISOString();
        await sb.update('domains', `id=eq.${d.id}`, patch);
      }
    }
    proxy.setDomains(active);
    return active.size;
  }

  /** Stops parts a smaller plan no longer allows: removes their containers, keeps data volumes and images. */
  async function stopServices(ids) {
    for (const id of ids) {
      const list = await docker(['ps', '-aq', '--filter', `label=fbnex.service=${id}`]).catch(() => '');
      for (const container of list.split('\n').filter(Boolean)) await docker(['rm', '-f', container]).catch(() => {});
      proxy.removeService(id);
    }
    return ids.length;
  }

  /** Removes containers and volumes of services that were deleted in the dashboard. */
  async function cleanup() {
    const services = new Set((await sb.select('services', 'select=id')).map((s) => s.id));
    const list = await docker(['ps', '-a', '--filter', 'label=fbnex.service', '--format', '{{.Names}}|{{.Label "fbnex.service"}}']).catch(() => '');
    let removed = 0;
    for (const [name, owner] of list.split('\n').filter(Boolean).map((l) => l.split('|'))) {
      if (services.has(owner)) continue;
      await docker(['rm', '-f', name]).catch(() => {});
      await docker(['volume', 'rm', volumeFor(owner)]).catch(() => {});
      proxy.removeService(owner);
      removed += 1;
    }
    return removed;
  }

  /**
   * Once a day per running database: dump it, gzip it and upload it to the private "backups" bucket,
   * outside this server. Backups older than the retention period are deleted.
   */
  async function backupDatabases(now = new Date()) {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const dbs = await sb.select('services', 'kind=in.(postgres,redis)&status=eq.running&select=id,name,kind,project_id');
    let done = 0;
    for (const service of dbs) {
      const [recent] = await sb.select('database_backups', `service_id=eq.${service.id}&created_at=gte.${today}&select=id&limit=1`);
      if (recent) continue;
      const container = `fbnex-db-${routeFor(service)}`;
      let dump;
      let ext;
      if (service.kind === 'postgres') {
        dump = await docker(['exec', container, 'pg_dump', '-U', 'fbnex', '-d', 'app', '--no-owner', '--clean', '--if-exists'], { binary: true, maxBuffer: 1024 ** 3, timeout: 15 * 60_000 });
        ext = 'sql.gz';
      } else {
        const [variable] = await sb.select('service_variables', `service_id=eq.${service.id}&managed=eq.true&select=value`);
        const password = passwordFromUrl(variable?.value);
        if (!password) continue;
        await docker(['exec', container, 'redis-cli', '-a', password, '--no-auth-warning', 'SAVE'], { timeout: 5 * 60_000 });
        dump = await docker(['exec', container, 'cat', '/data/dump.rdb'], { binary: true, maxBuffer: 1024 ** 3, timeout: 5 * 60_000 });
        ext = 'rdb.gz';
      }
      const body = gzipSync(dump);
      const path = `${service.id}/${now.toISOString().replace(/[:.]/g, '-')}.${ext}`;
      await sb.storageUpload('backups', path, body, 'application/gzip');
      await sb.insert('database_backups', [{ service_id: service.id, path, size_bytes: body.length }]);
      done += 1;
    }
    const cutoff = new Date(now.getTime() - config.backupRetentionMs).toISOString();
    const old = await sb.select('database_backups', `created_at=lt.${cutoff}&select=id,path`);
    if (old.length) {
      await sb.storageRemove('backups', old.map((b) => b.path));
      await sb.delete('database_backups', `id=in.(${old.map((b) => b.id).join(',')})`);
    }
    return done;
  }

  /**
   * Uploaded sites keep their newest uploads (config.keepUploads, default 3) and whatever their live
   * deployment runs; everything else, and every upload of a deleted service, is removed.
   */
  async function pruneUploads() {
    const keep = config.keepUploads ?? 3;
    const services = new Set((await sb.select('services', 'select=id')).map((s) => s.id));
    const live = new Set((await sb.select('deployments', 'status=eq.live&source_path=not.is.null&select=source_path')).map((d) => d.source_path));
    const folders = (await sb.storageList('uploads', '')).filter((entry) => entry.id === null || entry.id === undefined).map((entry) => entry.name);
    const doomed = [];
    for (const folder of folders) {
      const files = (await sb.storageList('uploads', `${folder}/`)).filter((f) => f.id).map((f) => `${folder}/${f.name}`).sort().reverse();
      if (!services.has(folder)) { doomed.push(...files); continue; }
      doomed.push(...files.slice(keep).filter((path) => !live.has(path)));
    }
    for (let i = 0; i < doomed.length; i += 100) await sb.storageRemove('uploads', doomed.slice(i, i + 100));
    return doomed.length;
  }

  return { ensureNetwork, variablesFor, provisionDatabase, collectMetrics, pruneMetrics, syncDomains, stopServices, cleanup, backupDatabases, pruneUploads };
}
