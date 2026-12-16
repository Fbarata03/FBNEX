// Starts the FBNEX Cloud Engine: npm run engine
// Configuration comes from the environment, or from services/engine/.env (never committed).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSupabase } from './supabase.mjs';
import { docker, dockerStream, followLogs, dockerAvailable } from './docker.mjs';
import { installationToken, resolveCommit, downloadTarball } from './github.mjs';
import { createProxy } from './proxy.mjs';
import { createEngine } from './engine.mjs';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;

const proxyPort = Number(env.ENGINE_PROXY_PORT || 8088);
const config = {
  memory: env.ENGINE_MEMORY || '512m',
  dbMemory: env.ENGINE_DB_MEMORY || '512m',
  publicIp: env.ENGINE_PUBLIC_IP || '',
  metricsRetentionMs: 24 * 60 * 60 * 1000,
  cpus: env.ENGINE_CPUS || '0.5',
  pollMs: Number(env.ENGINE_POLL_MS || 5000),
  healthTimeoutMs: Number(env.ENGINE_HEALTH_TIMEOUT_MS || 90000),
  healthIntervalMs: 2000,
  workerSettleMs: 10000,
  runtimeLogLimit: Number(env.ENGINE_RUNTIME_LOG_LIMIT || 5000),
  urlTemplate: env.ENGINE_URL_TEMPLATE || `http://{route}.localhost:${proxyPort}`,
};

if (!(await dockerAvailable())) {
  console.error('Docker is not running. Start Docker Desktop (or the Docker daemon), then run the engine again.');
  process.exit(1);
}

const sb = createSupabase(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
const appCredentials = { appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY };
const github = {
  installationToken: (installationId) => installationToken(installationId, appCredentials).catch((error) => {
    console.error(`[github] ${error.message}; continuing without a token (public repositories only).`);
    return null;
  }),
  resolveCommit,
  downloadTarball,
};
const proxy = createProxy();
const engine = createEngine({ sb, docker, dockerStream, followLogs, github, proxy, config });

await proxy.listen(proxyPort, env.ENGINE_PROXY_HOST || '127.0.0.1');
const state = await engine.reconcile();
console.log(`FBNEX Cloud Engine running. Proxy on port ${proxyPort}; ${state.live} live deployment(s) restored, ${state.interrupted} interrupted one(s) marked failed.`);

// Background work besides the queue: metrics every 30 s, domains and cleanup every minute.
function every(ms, name, task) {
  const run = async () => {
    try { await task(); } catch (error) { console.error(`[${name}] ${error.message}`); }
  };
  return setInterval(run, ms);
}
const timers = [
  every(30_000, 'metrics', () => engine.runtime.collectMetrics()),
  every(60 * 60_000, 'metrics-prune', () => engine.runtime.pruneMetrics()),
  every(60_000, 'cleanup', () => engine.runtime.cleanup()),
];
if (config.publicIp) timers.push(every(60_000, 'domains', () => engine.runtime.syncDomains()));
else console.log('ENGINE_PUBLIC_IP is not set; custom domains are not verified.');

let stopping = false;
async function loop() {
  while (!stopping) {
    try {
      if (await engine.tick()) continue;
    } catch (error) {
      console.error(`[engine] ${error.message}`);
    }
    await new Promise((r) => setTimeout(r, config.pollMs));
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log('Stopping. Live containers keep running and are picked up again on the next start.');
    engine.stop();
    timers.forEach(clearInterval);
    await proxy.close();
    process.exit(0);
  });
}

loop();
