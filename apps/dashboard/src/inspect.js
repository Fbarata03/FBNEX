// Looks at a public GitHub repository from the browser and explains, in plain words, what FBNEX
// will do with it: the kind of app (same rules as the engine's services/engine/src/detect.mjs),
// what might stop it from running, and whether it needs a database.

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

const REPO_LINK = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?(?:\/tree\/[^/]+(?:\/(.+))?)?$/;

/** "https://github.com/acme/shop", "github.com/acme/shop.git", "acme/shop" or a folder link -> "acme/shop". */
export function parseRepository(input) {
  const m = String(input ?? '').trim().replace(/\/+$/, '').match(REPO_LINK);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** A folder name FBNEX accepts (same rule as the database): "backend", "apps/api"; never "..". */
export function cleanFolder(value) {
  const folder = String(value ?? '').trim().replace(/^\.?\/+|\/+$/g, '');
  if (!folder) return '';
  if (folder.length > 200 || !/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(folder) || /(^|\/)\.{1,2}(\/|$)/.test(folder)) return null;
  return folder;
}

/** The folder in a link such as github.com/acme/shop/tree/main/backend ("backend"), or ''. */
export function repositoryFolder(input) {
  const m = String(input ?? '').trim().replace(/\/+$/, '').match(REPO_LINK);
  return m?.[3] ? cleanFolder(decodeURIComponent(m[3])) ?? '' : '';
}

/** A name usable in an address: lowercase letters, digits and dashes, starting with a letter. */
export function siteName(fullName) {
  // A ZIP downloaded from GitHub holds "<repo>-main" (or "-master"): the address keeps the repository name.
  const base = fullName.split('/').pop().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').replace(/(.)-(main|master)$/, '$1');
  const name = /^[a-z]/.test(base) ? base : `site-${base}`;
  return (name || 'site').slice(0, 40).replace(/-+$/, '');
}

const POSTGRES = /\b(pg|postgres|postgresql|prisma|@prisma\/client|sequelize|typeorm|knex|drizzle-orm|psycopg2?|psycopg2-binary|asyncpg|django|sqlalchemy|flask-sqlalchemy|github\.com\/lib\/pq|github\.com\/jackc\/pgx|sqlx|diesel|tokio-postgres|npgsql)\b/i;
const REDIS = /\b(redis|ioredis|bull|bullmq|celery|rq|github\.com\/redis\/go-redis)\b/i;

/** Files that show where an app is and what it is written in (same list as the engine's detect.mjs). */
const APP_FILES = ['Dockerfile', 'package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'index.html', 'composer.json', 'index.php',
  'Gemfile', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Cargo.toml', 'deno.json', 'deno.jsonc'];
export const hasAppFile = (names) => names.some((n) => APP_FILES.includes(n) || /\.csproj$/i.test(n));
const APP_FOLDERS = ['site', 'web', 'app', 'frontend', 'client', 'public', 'www', 'src', 'server', 'backend', 'api', 'dist', 'build'];

/** The folder to build from: '' for the root, a folder holding the app, or null (same rule as the engine). */
export function pickAppFolder(rootNames, dirs) {
  if (hasAppFile(rootNames)) return '';
  const candidates = dirs.filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules' && hasAppFile(d.names));
  if (candidates.length === 1) return candidates[0].name;
  return APP_FOLDERS.find((name) => candidates.some((d) => d.name === name)) ?? candidates[0]?.name ?? null;
}

/** Files whose text helps describe the app (dependencies, Deno tasks). */
export const TEXT_FILES = ['package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'composer.json', 'Gemfile', 'Cargo.toml', 'pom.xml', 'deno.json'];

const PORT_NOTE = 'The app must start on the port given in the PORT variable. Most frameworks do this already.';

/** What FBNEX will run, from the names of the files at the root and the text of a few of them. */
export function describe(files, read) {
  const notes = [];
  const has = (name) => files.includes(name);
  let kind = null;
  let deps = '';
  if (has('Dockerfile')) kind = 'An app with its own Dockerfile';
  // PHP and Ruby apps often carry a package.json for their assets; their own files decide first.
  if (!kind && has('composer.json')) { kind = 'A PHP app'; deps = read('composer.json') ?? ''; }
  if (!kind && has('Gemfile') && has('config.ru')) { kind = 'A Ruby app'; deps = read('Gemfile') ?? ''; notes.push(PORT_NOTE); }
  if (!kind && has('package.json')) {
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
  if (!kind && has('go.mod')) { kind = 'A Go app'; deps = read('go.mod') ?? ''; notes.push(PORT_NOTE); }
  if (!kind && has('index.php')) kind = 'A PHP app';
  if (!kind && has('Gemfile')) {
    kind = 'A Ruby app';
    deps = read('Gemfile') ?? '';
    if (!has('Procfile') && !['app.rb', 'main.rb', 'server.rb'].some(has)) notes.push('Add a Procfile with a "web:" line, a config.ru or an app.rb file.');
    else notes.push(PORT_NOTE);
  }
  if (!kind && (has('pom.xml') || has('build.gradle') || has('build.gradle.kts'))) { kind = 'A Java app'; deps = read('pom.xml') ?? ''; notes.push(PORT_NOTE); }
  if (!kind && has('Cargo.toml')) { kind = 'A Rust app'; deps = read('Cargo.toml') ?? ''; notes.push(PORT_NOTE); }
  if (!kind && (has('deno.json') || has('deno.jsonc'))) { kind = 'A Deno app'; notes.push(PORT_NOTE); }
  if (!kind && files.some((f) => /\.csproj$/i.test(f))) { kind = 'A .NET app'; notes.push(PORT_NOTE); }
  if (!kind && has('index.html')) kind = 'A static site (HTML)';
  if (!kind) return { ok: false, kind: null, notes: ['FBNEX could not recognise this repository.', 'Add a Dockerfile, or the usual file of your language: package.json (Node.js), requirements.txt (Python), go.mod (Go), composer.json (PHP), Gemfile (Ruby), pom.xml (Java), Cargo.toml (Rust), deno.json (Deno), a .csproj (.NET) or index.html.'], postgres: false, redis: false };
  return { ok: true, kind, notes, postgres: POSTGRES.test(deps), redis: REDIS.test(deps) };
}

const LIMITED = 'GitHub is limiting how often FBNEX can read repositories right now. Try again in a few minutes, or connect GitHub in Settings.';

/** Reads the repository on GitHub and describes it. Throws a plain-language error if it cannot. */
export async function inspectRepository(input, fetchImpl = fetch, chosenFolder = null) {
  const fullName = parseRepository(input);
  if (!fullName) throw new Error('That does not look like a GitHub repository link.');
  // The folder typed in the assistant, else one in the link (…/tree/main/backend), else FBNEX looks.
  const asked = chosenFolder != null ? cleanFolder(chosenFolder) : repositoryFolder(input);
  if (asked === null) throw new Error('Write the folder like backend or apps/api: letters, numbers, dots and dashes, no "..".');
  const headers = { headers: { Accept: 'application/vnd.github+json' } };
  const repoResponse = await fetchImpl(`${API}/repos/${fullName}`, headers);
  if (repoResponse.status === 403 || repoResponse.status === 429) throw new Error(LIMITED);
  if (!repoResponse.ok) throw new Error('FBNEX could not open this repository. Check the link; if it is private, connect GitHub in Settings first.');
  const repo = await repoResponse.json();
  const branch = repo.default_branch || 'main';
  const listing = async (path) => {
    const r = await fetchImpl(`${API}/repos/${repo.full_name}/contents${path ? `/${encodeURIComponent(path)}` : ''}?ref=${encodeURIComponent(branch)}`, headers);
    if (r.status === 403 || r.status === 429) throw new Error(LIMITED);
    const list = r.ok ? await r.json() : [];
    return Array.isArray(list) ? list : [];
  };
  const top = await listing('');
  const rootFiles = top.filter((f) => f.type === 'file').map((f) => f.name);
  // The app may sit in one folder (site/, frontend/…): look inside a few likely ones, like the engine.
  let folder = '';
  let files = rootFiles;
  const folders = top.filter((f) => f.type === 'dir' && !f.name.startsWith('.') && f.name !== 'node_modules').map((f) => f.name);
  if (asked) {
    const inside = (await listing(asked)).filter((f) => f.type === 'file').map((f) => f.name);
    if (!inside.length) throw new Error(`The folder ${asked}/ is not in this repository, or it is empty. Check its name on GitHub.`);
    folder = asked;
    files = inside;
  } else if (!hasAppFile(rootFiles)) {
    const dirNames = top.filter((f) => f.type === 'dir' && !f.name.startsWith('.')).map((f) => f.name);
    const ordered = [...APP_FOLDERS.filter((n) => dirNames.includes(n)), ...dirNames.filter((n) => !APP_FOLDERS.includes(n))].slice(0, 5);
    const dirs = [];
    for (const name of ordered) dirs.push({ name, names: (await listing(name)).filter((f) => f.type === 'file').map((f) => f.name) });
    const picked = pickAppFolder(rootFiles, dirs);
    if (picked) { folder = picked; files = dirs.find((d) => d.name === picked).names; }
  }
  const prefix = folder ? `${folder}/` : '';
  const texts = {};
  for (const name of TEXT_FILES.filter((n) => files.includes(n))) {
    const r = await fetchImpl(`${RAW}/${repo.full_name}/${encodeURIComponent(branch)}/${prefix}${name}`);
    if (r.ok) texts[name] = await r.text();
  }
  const description = describe(files, (name) => texts[name] ?? null);
  if (folder && description.ok) description.notes.unshift(`The app is in the folder ${folder}/. FBNEX builds it from there.`);
  // A site named after its folder when it is not the whole repository: shop-backend.
  const suggestedName = folder ? siteName(`${repo.full_name}-${folder.split('/').pop()}`) : siteName(repo.full_name);
  return { fullName: repo.full_name, branch, private: Boolean(repo.private), folder, folders, suggestedName, ...description };
}
