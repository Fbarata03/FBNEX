// Decides how to build a repository: its own Dockerfile, or a generated one for a detected stack.
// Pure: it only reads files through `read(path)` (returns the text, or null when missing), so it is
// tested without Docker.

export const APP_PORT = 8080;

const STATIC_SERVER = 'npm install --global serve@14.2.4';

/** Files that show where an app is and what it is written in. */
const MARKERS = ['Dockerfile', 'package.json', 'requirements.txt', 'pyproject.toml', 'go.mod', 'index.html', 'composer.json', 'index.php',
  'Gemfile', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Cargo.toml', 'deno.json', 'deno.jsonc'];
const hasMarker = (names) => names.some((n) => MARKERS.includes(n) || /\.csproj$/i.test(n));

/** Folders an app usually lives in, in the order they are tried when the root has none of the files. */
const APP_FOLDERS = ['site', 'web', 'app', 'frontend', 'client', 'public', 'www', 'src', 'server', 'backend', 'api', 'dist', 'build'];

/**
 * Where to build from: '' for the root, a folder name when the app sits in one folder (site/,
 * frontend/…), or null when nothing is recognisable. `dirs` is [{ name, names }] for the folders at
 * the root, with the file names inside each.
 */
export function pickAppFolder(rootNames, dirs) {
  if (hasMarker(rootNames)) return '';
  const candidates = dirs.filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules' && hasMarker(d.names));
  if (candidates.length === 1) return candidates[0].name;
  return APP_FOLDERS.find((name) => candidates.some((d) => d.name === name)) ?? candidates[0]?.name ?? null;
}

/**
 * Returns { runtime, dockerfile } where dockerfile is null when the repository has its own.
 * `names` are the file names at the root (needed to find a .NET project file).
 */
export function detectBuild(read, names = []) {
  if (read('Dockerfile') !== null) return { runtime: 'dockerfile', dockerfile: null };

  // PHP and Ruby apps often carry a package.json for their assets; their own files decide first.
  const composer = read('composer.json');
  if (composer !== null) return { runtime: 'php', dockerfile: phpDockerfile(read, true) };
  if (read('Gemfile') !== null && (read('config.ru') !== null || read('bin/rails') !== null)) return { runtime: 'ruby', dockerfile: rubyDockerfile(read) };

  const pkgText = read('package.json');
  if (pkgText !== null) {
    const pkg = parseJson(pkgText, 'package.json');
    // A package.json with only tooling (no start, no build) next to an index.html is a static site.
    const tooling = !pkg.scripts?.start && !pkg.scripts?.build && !pkg.main;
    if (!(tooling && read('index.html') !== null)) return { runtime: 'node', dockerfile: nodeDockerfile(pkg, read) };
  }

  const requirements = read('requirements.txt');
  if (requirements !== null || read('pyproject.toml') !== null) return { runtime: 'python', dockerfile: pythonDockerfile(read, requirements !== null) };

  if (read('go.mod') !== null) return { runtime: 'go', dockerfile: goDockerfile() };
  if (read('index.php') !== null) return { runtime: 'php', dockerfile: phpDockerfile(read, false) };
  if (read('Gemfile') !== null) return { runtime: 'ruby', dockerfile: rubyDockerfile(read) };
  if (read('pom.xml') !== null) return { runtime: 'java', dockerfile: mavenDockerfile() };
  if (read('build.gradle') !== null || read('build.gradle.kts') !== null) return { runtime: 'java', dockerfile: gradleDockerfile() };
  const cargo = read('Cargo.toml');
  if (cargo !== null) return { runtime: 'rust', dockerfile: rustDockerfile(cargo) };
  const deno = read('deno.json') ?? read('deno.jsonc');
  if (deno !== null) return { runtime: 'deno', dockerfile: denoDockerfile(deno, read) };
  const csproj = names.find((n) => /\.csproj$/i.test(n));
  if (csproj) return { runtime: 'dotnet', dockerfile: dotnetDockerfile(csproj) };

  if (read('index.html') !== null) return { runtime: 'static', dockerfile: staticDockerfile() };

  throw new Error('Could not tell how to build this repository. Add a Dockerfile, or one of these at its root: package.json, requirements.txt, go.mod, composer.json, Gemfile, pom.xml, Cargo.toml, deno.json, a .csproj or index.html.');
}

/** The start command from a Procfile "web:" line, if there is one. */
function procfileWeb(read) {
  return read('Procfile')?.split(/\r?\n/).find((l) => /^web:/.test(l))?.slice(4).trim() ?? null;
}
const shellStart = (command) => `CMD ["sh", "-c", ${JSON.stringify(`exec ${command}`)}]`;

function parseJson(text, name) {
  try { return JSON.parse(text); } catch { throw new Error(`${name} is not valid JSON.`); }
}

function nodeDockerfile(pkg, read) {
  const scripts = pkg.scripts ?? {};
  const pnpm = read('pnpm-lock.yaml') !== null;
  const yarn = !pnpm && read('yarn.lock') !== null;
  // The lock file is used when it matches package.json; one left behind (a dependency added without
  // updating it) falls back to a normal install instead of failing, like Vercel and Netlify.
  const install = pnpm ? 'corepack enable && (pnpm install --frozen-lockfile || pnpm install --no-frozen-lockfile)'
    : yarn ? 'corepack enable && (yarn install --frozen-lockfile || yarn install)'
    : read('package-lock.json') !== null ? '(npm ci || npm install)'
    : 'npm install';
  const runner = pnpm ? 'pnpm' : yarn ? 'yarn' : 'npm';
  const build = scripts.build ? `RUN ${runner} run build\n` : '';

  // Next.js with output: 'export' writes a static site to out/, and "next start" refuses to run it.
  const nextExport = ['next.config.js', 'next.config.mjs', 'next.config.ts'].some((f) => /output\s*:\s*['"]export['"]/.test(read(f) ?? ''));
  if (scripts.build && (!scripts.start || nextExport)) {
    // A front-end build with no server of its own: serve the first output folder that exists. A
    // single-page app (no 404.html) answers every unknown path with index.html, so /login opens.
    return `FROM node:22-alpine
WORKDIR /app
ENV PORT=${APP_PORT}
COPY . .
RUN ${install}
${build}RUN ${STATIC_SERVER}
EXPOSE ${APP_PORT}
CMD ["sh", "-c", "for d in dist build out public .; do if [ -d \\"$d\\" ]; then if [ -f \\"$d/404.html\\" ]; then exec serve \\"$d\\" -l tcp://0.0.0.0:$PORT; else exec serve -s \\"$d\\" -l tcp://0.0.0.0:$PORT; fi; fi; done"]
`;
  }

  let start;
  if (scripts.start) start = `CMD ["${runner}", "start"]`;
  else {
    const entry = pkg.main ?? ['server.js', 'index.js', 'app.js'].find((f) => read(f) !== null);
    if (!entry) throw new Error('package.json has no start script and no server.js, index.js or app.js. Add "start" to its scripts.');
    start = `CMD ["node", ${JSON.stringify(entry)}]`;
  }
  return `FROM node:22-alpine
WORKDIR /app
ENV PORT=${APP_PORT}
COPY . .
RUN ${install}
${build}ENV NODE_ENV=production
EXPOSE ${APP_PORT}
${start}
`;
}

function pythonDockerfile(read, hasRequirements) {
  const web = procfileWeb(read);
  let start;
  if (web) start = shellStart(web);
  else {
    const entry = ['main.py', 'app.py', 'server.py'].find((f) => read(f) !== null);
    if (!entry) throw new Error('No Procfile "web:" line and no main.py, app.py or server.py. Add a Procfile such as: web: gunicorn app:app --bind 0.0.0.0:$PORT');
    start = `CMD ["python", ${JSON.stringify(entry)}]`;
  }
  const install = hasRequirements ? 'RUN pip install --no-cache-dir -r requirements.txt' : 'RUN pip install --no-cache-dir .';
  return `FROM python:3.12-slim
WORKDIR /app
ENV PORT=${APP_PORT} PYTHONUNBUFFERED=1
COPY . .
${install}
EXPOSE ${APP_PORT}
${start}
`;
}

function goDockerfile() {
  return `FROM golang:1.23-alpine AS build
WORKDIR /src
COPY . .
RUN go build -o /out/app .

FROM alpine:3.20
COPY --from=build /out/app /app
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
CMD ["/app"]
`;
}

// nginx, like any static host, redirects /folder to /folder/ so relative links inside it work.
// The official image turns the template into its config, filling in ${PORT} at start.
function staticDockerfile() {
  return `FROM nginx:1.27-alpine
COPY . /usr/share/nginx/html
COPY <<'CONF' /etc/nginx/templates/default.conf.template
server {
  listen \${PORT};
  root /usr/share/nginx/html;
  absolute_redirect off;
  location / { try_files $uri $uri/ =404; }
}
CONF
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
`;
}

// PHP on Apache: Composer dependencies when there is a composer.json; Laravel (artisan) and apps
// with public/index.php are served from public/. Apache reads ${PORT} from the environment.
function phpDockerfile(read, composer) {
  const publicRoot = read('artisan') !== null || read('public/index.php') !== null;
  const vendor = composer ? `FROM composer:2 AS vendor
WORKDIR /app
COPY . .
RUN composer install --no-dev --optimize-autoloader --no-interaction --ignore-platform-reqs

` : '';
  return `${vendor}FROM php:8.3-apache
RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev libzip-dev \\
 && docker-php-ext-install pdo_mysql pdo_pgsql mysqli zip \\
 && rm -rf /var/lib/apt/lists/* \\
 && a2enmod rewrite \\
 && sed -i 's/Listen 80/Listen \${PORT}/' /etc/apache2/ports.conf \\
 && sed -i 's/:80>/:\${PORT}>/' /etc/apache2/sites-available/000-default.conf \\
 && sed -ri 's!AllowOverride None!AllowOverride All!' /etc/apache2/apache2.conf${publicRoot ? ` \\
 && sed -ri 's!/var/www/html!/var/www/html/public!g' /etc/apache2/sites-available/000-default.conf` : ''}
ENV PORT=${APP_PORT}
WORKDIR /var/www/html
${composer ? 'COPY --from=vendor /app /var/www/html' : 'COPY . /var/www/html'}
RUN chown -R www-data:www-data /var/www/html
EXPOSE ${APP_PORT}
`;
}

// Ruby: a Procfile web line, Rails, a Rack app (config.ru) or a single-file Sinatra app.
function rubyDockerfile(read) {
  const web = procfileWeb(read);
  const rails = read('bin/rails') !== null;
  let start;
  if (web) start = shellStart(web);
  else if (rails) start = shellStart('bundle exec rails server -b 0.0.0.0 -p $PORT');
  else if (read('config.ru') !== null) start = shellStart('bundle exec rackup -o 0.0.0.0 -p $PORT');
  else {
    const entry = ['app.rb', 'main.rb', 'server.rb'].find((f) => read(f) !== null);
    if (!entry) throw new Error('No Procfile "web:" line, no config.ru and no app.rb. Add a Procfile such as: web: bundle exec puma -p $PORT');
    start = shellStart(`bundle exec ruby ${entry} -o 0.0.0.0 -p $PORT`);
  }
  return `FROM ruby:3.3-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libpq-dev libyaml-dev git \\
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PORT=${APP_PORT} RACK_ENV=production RAILS_ENV=production RAILS_LOG_TO_STDOUT=1 RAILS_SERVE_STATIC_FILES=1
COPY . .
RUN bundle config set --local without 'development test' && bundle install
${rails ? 'RUN SECRET_KEY_BASE_DUMMY=1 bundle exec rails assets:precompile || true\n' : ''}EXPOSE ${APP_PORT}
${start}
`;
}

// Java with Maven or Gradle: the app is packaged into one jar and run on a Java runtime.
const JAVA_RUN = `FROM eclipse-temurin:21-jre
COPY --from=build /app.jar /app.jar
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
CMD ["sh", "-c", "exec java -Dserver.port=$PORT -jar /app.jar"]
`;
function mavenDockerfile() {
  return `FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY . .
RUN mvn -q -DskipTests package \\
 && cp "$(ls target/*.jar | grep -v -e '-sources' -e '-javadoc' -e '/original-' | head -n 1)" /app.jar

${JAVA_RUN}`;
}
function gradleDockerfile() {
  return `FROM gradle:8-jdk21 AS build
WORKDIR /src
COPY . .
RUN gradle --no-daemon build -x test \\
 && cp "$(ls build/libs/*.jar | grep -v -e '-plain' | head -n 1)" /app.jar

${JAVA_RUN}`;
}

// Rust: built in release mode, then the binary alone runs on a slim Debian with TLS certificates.
function rustDockerfile(cargo) {
  const pkg = cargo.split(/\[package\]/)[1] ?? '';
  const name = pkg.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
  if (!name) throw new Error('Cargo.toml has no [package] name, so FBNEX cannot tell which program to run.');
  return `FROM rust:1-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN cargo build --release && cp target/release/${name} /app

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
CMD ["/app"]
`;
}

// Deno: the "start" task of deno.json, or a main file run with all permissions inside its container.
function denoDockerfile(text, read) {
  let config = {};
  try { config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')); } catch { /* deno.jsonc with comments we could not strip */ }
  let start;
  if (config.tasks?.start) start = 'CMD ["deno", "task", "start"]';
  else {
    const entry = ['main.ts', 'main.js', 'server.ts', 'mod.ts', 'index.ts'].find((f) => read(f) !== null);
    if (!entry) throw new Error('deno.json has no "start" task and there is no main.ts. Add "tasks": { "start": "deno run -A main.ts" }.');
    start = `CMD ["deno", "run", "-A", ${JSON.stringify(entry)}]`;
  }
  return `FROM denoland/deno:2.1.4
WORKDIR /app
ENV PORT=${APP_PORT}
COPY . .
RUN deno install || true
EXPOSE ${APP_PORT}
${start}
`;
}

// .NET: published in Release, run on the ASP.NET runtime listening on $PORT.
function dotnetDockerfile(csproj) {
  const dll = `${csproj.replace(/\.csproj$/i, '')}.dll`;
  return `FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish ${JSON.stringify(csproj)} -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /out .
ENV PORT=${APP_PORT}
EXPOSE ${APP_PORT}
CMD ["sh", "-c", ${JSON.stringify(`ASPNETCORE_URLS=http://0.0.0.0:$PORT exec dotnet ${dll}`)}]
`;
}
