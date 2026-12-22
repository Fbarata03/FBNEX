// Starts the FBNEX Cloud Engine: npm run engine
// Configuration comes from the environment, or from services/engine/.env (never committed).
import { existsSync, statfsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSupabase } from './supabase.mjs';
import { docker, dockerStream, followLogs, dockerAvailable } from './docker.mjs';
import { installationToken, resolveCommit, downloadTarball } from './github.mjs';
import { createProxy, platformSuffix } from './proxy.mjs';
import { createEngine } from './engine.mjs';
import { createMailer } from './email.mjs';
import { createAssistant } from './assistant.mjs';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;

const proxyPort = Number(env.ENGINE_PROXY_PORT || 8088);
const config = {
  memory: env.ENGINE_MEMORY || '512m',
  dbMemory: env.ENGINE_DB_MEMORY || '512m',
  publicIp: env.ENGINE_PUBLIC_IP || '',
  metricsRetentionMs: 24 * 60 * 60 * 1000,
  backupRetentionMs: Number(env.ENGINE_BACKUP_DAYS || 7) * 24 * 60 * 60 * 1000,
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
// Health report for the uptime check: the queue loop ran recently, Docker answers, disk has room.
let lastLoop = Date.now();
async function health() {
  const disk = statfsSync('/');
  const diskFreePercent = Math.round((disk.bavail / disk.blocks) * 100);
  const loopAgeSeconds = Math.round((Date.now() - lastLoop) / 1000);
  const dockerUp = await dockerAvailable();
  return { ok: dockerUp && loopAgeSeconds < 120 && diskFreePercent >= 10, dockerUp, loopAgeSeconds, diskFreePercent, uptimeSeconds: Math.round(process.uptime()) };
}
const proxy = createProxy({ health, suffix: platformSuffix(config.urlTemplate) });
// Emails to customers (site live, publish failed) through Resend, once RESEND_API_KEY is set.
const mailer = createMailer({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM || undefined });
if (!mailer.enabled) console.log('Emails to customers are off: RESEND_API_KEY is not set.');
const engine = createEngine({ sb, docker, dockerStream, followLogs, github, proxy, config, mailer });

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
  // Checked hourly; each database is backed up once per UTC day.
  every(60 * 60_000, 'backups', () => engine.runtime.backupDatabases()),
  every(60 * 60_000, 'uploads', () => engine.runtime.pruneUploads()),
  // Seven days after moving to a smaller plan, the newest extra sites and databases stop.
  every(60 * 60_000, 'plan-limits', async () => {
    const ids = (await sb.rpc('enforce_plan_limits')).map((r) => r.service_id);
    if (ids.length) console.log(`[plan-limits] stopped ${await engine.runtime.stopServices(ids)} part(s) over their plan.`);
  }),
  // Trials that ended without a subscription move to the Free plan.
  every(60 * 60_000, 'trials', async () => {
    const moved = await sb.rpc('expire_trials');
    if (moved) console.log(`[trials] ${moved} ended trial(s) moved to the Free plan.`);
  }),
  // Recent activity keeps the last 90 days, like Railway, Render, Vercel and Netlify.
  every(60 * 60_000, 'activity', async () => {
    const removed = await sb.rpc('prune_activity');
    if (removed) console.log(`[activity] ${removed} event(s) older than 90 days removed.`);
  }),
  // Free disk: build cache older than 3 days and images no container uses.
  every(6 * 60 * 60_000, 'disk', async () => {
    await docker(['builder', 'prune', '-f', '--filter', 'until=72h'], { timeout: 10 * 60_000 });
    await docker(['image', 'prune', '-f'], { timeout: 10 * 60_000 });
  }),
];
setTimeout(() => engine.runtime.backupDatabases().catch((error) => console.error(`[backups] ${error.message}`)), 120_000);
// FBNEX assistant: first answers to help requests from the open-source model on this server.
if (env.ASSISTANT_URL) {
  const assistant = createAssistant({ sb, url: env.ASSISTANT_URL, model: env.ASSISTANT_MODEL || 'qwen2.5:7b' });
  let answering = false; // one answer at a time; a slow answer must not overlap the next tick
  timers.push(every(20_000, 'assistant', async () => {
    if (answering) return;
    answering = true;
    try { while (await assistant.answerNext()); } finally { answering = false; }
  }));
} else console.log('ASSISTANT_URL is not set; help requests wait for an administrator.');
if (config.publicIp) {
  // Once at start too, so custom domains answer right after a restart, not a minute later.
  engine.runtime.syncDomains().catch((error) => console.error(`[domains] ${error.message}`));
  timers.push(every(60_000, 'domains', () => engine.runtime.syncDomains()));
}
else console.log('ENGINE_PUBLIC_IP is not set; custom domains are not verified.');

let stopping = false;
async function loop() {
  while (!stopping) {
    lastLoop = Date.now();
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
