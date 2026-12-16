// Looks at a public GitHub repository from the browser and explains, in plain words, what FBNEX
// will do with it: the kind of app (same rules as the engine's services/engine/src/detect.mjs),
// what might stop it from running, and whether it needs a database.

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

/** "https://github.com/acme/shop", "github.com/acme/shop.git" or "acme/shop" -> "acme/shop". */
export function parseRepository(input) {
  const value = String(input ?? '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = value.match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** A name usable in an address: lowercase letters, digits and dashes, starting with a letter. */
export function siteName(fullName) {
  const base = fullName.split('/').pop().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const name = /^[a-z]/.test(base) ? base : `site-${base}`;
  return (name || 'site').slice(0, 40).replace(/-+$/, '');
}

const POSTGRES = /\b(pg|postgres|postgresql|prisma|@prisma\/client|sequelize|typeorm|knex|drizzle-orm|psycopg2?|psycopg2-binary|asyncpg|django|sqlalchemy|flask-sqlalchemy|github\.com\/lib\/pq|github\.com\/jackc\/pgx)\b/i;
const REDIS = /\b(redis|ioredis|bull|bullmq|celery|rq|github\.com\/redis\/go-redis)\b/i;

/** What FBNEX will run, from the names of the files at the root and the text of a few of them. */
export function describe(files, read) {
  const notes = [];
  const has = (name) => files.includes(name);
  let kind = null;
  let deps = '';
  if (has('Dockerfile')) kind = 'An app with its own Dockerfile';
  if (has('package.json')) {
    let pkg = {};
    try { pkg = JSON.parse(read('package.json') ?? '{}'); } catch { /* reported below */ }
    deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(' ');
    const scripts = pkg.scripts ?? {};
    if (!kind) {
      if (!scripts.start && !scripts.build && !pkg.main && has('index.html')) kind = 'A static site (HTML)';
      else if (!scripts.start && scripts.build) kind = 'A Node.js site that is built first (React, Vue, Vite…)';
      else {
        kind = 'A Node.js app';
        if (!scripts.start && !pkg.main && !['server.js', 'index.js', 'app.js'].some(has)) notes.push('Add a "start" script to package.json, or FBNEX will not know how to start the app.');
        else notes.push('The app must start on the port given in the PORT variable. Most frameworks do this already.');
      }
    }
  }
  if (!kind && (has('requirements.txt') || has('pyproject.toml'))) {
    kind = 'A Python app';
    deps = `${read('requirements.txt') ?? ''} ${read('pyproject.toml') ?? ''}`;
    if (!has('Procfile') && !['main.py', 'app.py', 'server.py'].some(has)) notes.push('Add a Procfile with a "web:" line, or a main.py or app.py file.');
    else notes.push('The app must start on the port given in the PORT variable. Most frameworks do this already.');
  }
  if (!kind && has('go.mod')) { kind = 'A Go app'; deps = read('go.mod') ?? ''; notes.push('The app must start on the port given in the PORT variable. Most frameworks do this already.'); }
  if (!kind && has('index.html')) kind = 'A static site (HTML)';
  if (!kind) return { ok: false, kind: null, notes: ['FBNEX could not recognise this repository.', 'It needs one of these files at the top of the repository: index.html, package.json, requirements.txt, go.mod or Dockerfile.'], postgres: false, redis: false };
  return { ok: true, kind, notes, postgres: POSTGRES.test(deps), redis: REDIS.test(deps) };
}

/** Reads the repository on GitHub and describes it. Throws a plain-language error if it cannot. */
export async function inspectRepository(input, fetchImpl = fetch) {
  const fullName = parseRepository(input);
  if (!fullName) throw new Error('That does not look like a GitHub repository link.');
  const repoResponse = await fetchImpl(`${API}/repos/${fullName}`, { headers: { Accept: 'application/vnd.github+json' } });
  if (!repoResponse.ok) throw new Error('FBNEX could not open this repository. Check the link; if it is private, connect GitHub in Settings first.');
  const repo = await repoResponse.json();
  const branch = repo.default_branch || 'main';
  const listResponse = await fetchImpl(`${API}/repos/${repo.full_name}/contents?ref=${encodeURIComponent(branch)}`, { headers: { Accept: 'application/vnd.github+json' } });
  const list = listResponse.ok ? await listResponse.json() : [];
  const files = Array.isArray(list) ? list.filter((f) => f.type === 'file').map((f) => f.name) : [];
  const texts = {};
  for (const name of ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod'].filter((n) => files.includes(n))) {
    const r = await fetchImpl(`${RAW}/${repo.full_name}/${encodeURIComponent(branch)}/${name}`);
    if (r.ok) texts[name] = await r.text();
  }
  const description = describe(files, (name) => texts[name] ?? null);
  return { fullName: repo.full_name, branch, private: Boolean(repo.private), suggestedName: siteName(repo.full_name), ...description };
}
