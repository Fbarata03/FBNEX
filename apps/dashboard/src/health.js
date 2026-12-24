// Problems a customer would otherwise find out about days later, spotted from data the dashboard
// already has. Pure functions: pages.js renders what they return, tests/dashboard/health.test.mjs
// checks them. Texts are English; i18n.js translates them.

const IN_PROGRESS = ['queued', 'building', 'deploying'];

/**
 * Warnings for one service.
 * @param {object} p
 * @param {object} p.service       { id, kind, repository }
 * @param {object[]} p.deployments this service's deployments, newest first
 * @param {object[]} p.variables   { updated_at, created_at, managed } of this service
 * @param {'on'|'off'|'connectable'|'unknown'} p.autoUpdates whether a GitHub push publishes it
 * @param {string|null} p.githubHead newest commit on GitHub's default branch, when known
 */
export function serviceAlerts({ service, deployments = [], variables = [], autoUpdates = 'unknown', githubHead = null }) {
  if (!['web', 'worker'].includes(service.kind)) return [];
  const alerts = [];
  const latest = deployments[0];
  const busy = latest && IN_PROGRESS.includes(latest.status);
  const live = deployments.find((d) => d.status === 'live');

  const changed = variables.filter((v) => !v.managed).map((v) => v.updated_at || v.created_at).filter(Boolean).sort().pop();
  if (latest && !busy && changed && changed > latest.created_at) {
    alerts.push({ id: 'variables', text: 'Variables changed after the last publish. The site still runs with the old ones until you publish.', action: 'deploy' });
  }

  if (githubHead && live?.commit_sha && !busy && !sameCommit(githubHead, live.commit_sha)) {
    alerts.push({ id: 'code', text: 'GitHub has newer code than the version online.', action: 'deploy' });
  }

  if (service.repository && autoUpdates === 'connectable') {
    alerts.push({ id: 'auto', text: 'Automatic updates are off: a push to GitHub does not publish this site.', action: 'auto-updates' });
  } else if (service.repository && autoUpdates === 'off') {
    alerts.push({ id: 'auto', text: 'Automatic updates are off: a push to GitHub does not publish this site. Connect GitHub in Settings to turn them on.', action: 'settings' });
  }
  return alerts;
}

function sameCommit(a, b) {
  const x = a.toLowerCase(); const y = b.toLowerCase();
  return x.startsWith(y) || y.startsWith(x);
}

/**
 * Whether a GitHub push publishes a service: 'on', 'connectable' (the GitHub App sees the
 * repository, one click turns it on), 'off' (the app does not see it), or 'unknown' when the
 * repositories could not be read.
 */
export function autoUpdateState(service, repositories) {
  if (!service.repository || !Array.isArray(repositories)) return 'unknown';
  const name = service.repository.toLowerCase();
  const repo = repositories.find((r) => r.full_name.toLowerCase() === name);
  return repo?.selected ? 'on' : repo ? 'connectable' : 'off';
}

/**
 * Known errors in a service's logs, in plain words, with the fix. Each pattern was a real problem
 * on FBNEX: an Express rate limiter behind the proxy, a Stripe secret under the wrong name, a
 * database that was never connected.
 */
const LOG_HINTS = [
  { id: 'trust-proxy', test: /ERR_ERL_UNEXPECTED_X_FORWARDED_FOR|ERR_ERL_PERMISSIVE_TRUST_PROXY/,
    title: 'Your app does not trust the FBNEX proxy',
    fix: "Every visit reaches your app through the FBNEX proxy. In Express, add app.set('trust proxy', 1) before the rate limiter, then publish again." },
  { id: 'localhost-db', test: /ECONNREFUSED (127\.0\.0\.1|::1|localhost):(5432|3306|27017|6379)\b/,
    title: 'The app looks for a database on its own machine',
    fix: 'There is no database inside the site. Add the address of your database in Variables (DATABASE_URL, MONGODB_URI or REDIS_URL), or create one in the project, then publish again.' },
  { id: 'db-password', test: /password authentication failed|Access denied for user|bad auth/i,
    title: 'The database refuses the password',
    fix: 'Copy the connection address again from your database provider, save it in Variables and publish again.' },
  { id: 'db-ssl', test: /SSL (connection )?is required|requires SSL|no pg_hba\.conf entry|self[- ]signed certificate/i,
    title: 'The database wants an encrypted connection',
    fix: 'Add sslmode=require at the end of the PostgreSQL address (or turn on SSL in your app), then publish again.' },
  { id: 'mongo-network', test: /MongoServerSelectionError|not whitelisted/i,
    title: 'MongoDB Atlas does not let the site in',
    fix: 'In MongoDB Atlas, Network Access, allow 0.0.0.0/0 or your fixed IP, then publish again.' },
  { id: 'db-unreachable', test: /Can't reach database server|\bP1001\b|ETIMEDOUT [\d.]+:(5432|3306|27017)\b/i,
    title: 'The database does not answer',
    fix: 'Check the address in Variables, and that your database accepts connections from anywhere (0.0.0.0/0) or from your fixed IP.' },
  { id: 'stripe-webhook', test: /No signatures found matching|StripeSignatureVerificationError|Webhook signature verification failed/i,
    title: 'The Stripe webhook secret does not match',
    fix: 'In Stripe, open the webhook endpoint of this site and copy its Signing secret (it starts with whsec_). Save it in Variables under the exact name your code reads, then publish again.' },
  { id: 'cors', test: /Not allowed by CORS|CORS[: ].*(not allowed|blocked|origem)|origem não permitida/i,
    title: 'The API refuses requests from your site',
    fix: "Add your site's address, with https://, to the variable your API uses for allowed addresses (for example CLIENT_URL or CORS_ORIGIN), then publish again." },
  { id: 'localhost-listen', test: /(listening|running|started|server) (on|at) (http:\/\/)?(127\.0\.0\.1|localhost)\b/i,
    title: 'The app only listens inside its container',
    fix: 'Listen on 0.0.0.0 and on the port in the PORT variable, for example app.listen(process.env.PORT, "0.0.0.0").' },
  { id: 'port-in-use', test: /EADDRINUSE/,
    title: 'The app starts its server twice',
    fix: 'Start the server only once, on the port in the PORT variable.' },
  { id: 'memory', test: /JavaScript heap out of memory|OOMKilled|exit code 137/i,
    title: 'The app ran out of memory',
    fix: 'The app used all the memory of the plan. Lower its memory use, or move to a plan with more memory in Plans.' },
  { id: 'missing-module', test: /Cannot find module '[^'./][^']*'|ModuleNotFoundError: No module named/,
    title: 'A package is missing',
    fix: 'Add the package to the dependencies of the project (package.json dependencies, not devDependencies, or requirements.txt), then publish again.' },
  { id: 'start-script', test: /Missing script: "?start"?/i,
    title: 'package.json has no start command',
    fix: 'Add a start script to package.json, for example "start": "node server.js", then publish again.' },
  { id: 'jwt-secret', test: /secretOrPrivateKey must have a value/,
    title: 'A secret the app needs is empty',
    fix: 'Add JWT_SECRET (or the name your code uses) in Variables with a long random value, then publish again.' },
  { id: 'dns', test: /getaddrinfo ENOTFOUND [\w.-]+/,
    title: 'The app cannot find an address',
    fix: 'An address in your variables does not exist. Check its spelling in Variables, then publish again.' },
];

/** At most four hints, each with the first log line that showed it. */
export function explainLogs(lines) {
  const found = new Map();
  for (const l of lines) {
    const text = typeof l === 'string' ? l : String(l?.line ?? '');
    for (const h of LOG_HINTS) {
      if (!found.has(h.id) && h.test.test(text)) found.set(h.id, { id: h.id, title: h.title, fix: h.fix, line: text.slice(0, 300) });
    }
    if (found.size >= 4) break;
  }
  return [...found.values()];
}
