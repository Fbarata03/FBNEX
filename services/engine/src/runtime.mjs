// What keeps services running after their deployment: managed databases, environment variables,
// the private network of each project, resource metrics, custom domains and cleanup.
// The parsing helpers are pure and tested on their own.
import { randomBytes } from 'node:crypto';
import { resolve4 } from 'node:dns/promises';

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

/** Status and message of a custom domain from the addresses its name resolves to. */
export function domainState(addresses, publicIp, previous) {
  if (addresses.includes(publicIp)) return { status: 'active', lastError: null };
  return {
    status: previous === 'active' ? 'error' : 'pending',
    lastError: addresses.length
      ? `Points to ${addresses.join(', ')} instead of ${publicIp}.`
      : `No A or CNAME record found yet. Point it to ${publicIp}.`,
  };
}

export function createRuntime({ sb, docker, config, proxy, routeFor, resolve = resolve4 }) {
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
        '--memory', config.dbMemory, '--cpus', config.cpus, '--restart', 'unless-stopped',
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
    const domains = await sb.select('domains', 'select=id,hostname,status,last_error,service:services(id,name,project_id,kind)');
    const active = new Map();
    for (const d of domains) {
      if (!d.service) continue;
      const addresses = await resolve(d.hostname).catch(() => []);
      const { status, lastError } = domainState(addresses, config.publicIp, d.status);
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

  /** Removes containers and volumes of services that were deleted in the dashboard. */
  async function cleanup() {
    const services = new Set((await sb.select('services', 'select=id')).map((s) => s.id));
    const list = await docker(['ps', '-a', '--filter', 'label=fbnex.service', '--format', '{{.Names}}|{{.Label "fbnex.service"}}']).catch(() => '');
    let removed = 0;
    for (const [name, owner] of list.split('\n').filter(Boolean).map((l) => l.split('|'))) {
      if (services.has(owner)) continue;
      await docker(['rm', '-f', name]).catch(() => {});
      await docker(['volume', 'rm', volumeFor(owner)]).catch(() => {});
      removed += 1;
    }
    return removed;
  }

  return { ensureNetwork, variablesFor, provisionDatabase, collectMetrics, pruneMetrics, syncDomains, cleanup };
}
