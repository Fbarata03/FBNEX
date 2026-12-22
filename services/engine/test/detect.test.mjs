import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBuild, pickAppFolder } from '../src/detect.mjs';
import { cleanLine } from '../src/logs.mjs';
import { routeName, platformSuffix } from '../src/proxy.mjs';

const repo = (files) => (path) => (path in files ? files[path] : null);

test('a Dockerfile in the repository wins', () => {
  assert.deepEqual(detectBuild(repo({ Dockerfile: 'FROM scratch', 'package.json': '{}' })), { runtime: 'dockerfile', dockerfile: null });
});

test('Node with a start script and a lockfile', () => {
  const { runtime, dockerfile } = detectBuild(repo({ 'package.json': JSON.stringify({ scripts: { build: 'tsc', start: 'node dist' } }), 'package-lock.json': '{}' }));
  assert.equal(runtime, 'node');
  assert.match(dockerfile, /RUN \(npm ci \|\| npm install\)/); // a lock file left behind still installs
  assert.match(dockerfile, /RUN npm run build/);
  assert.match(dockerfile, /CMD \["npm", "start"\]/);
  assert.match(dockerfile, /ENV PORT=8080/);
});

test('Next.js with output: export is served as a static site from out/, even with a start script', () => {
  const pkg = JSON.stringify({ scripts: { build: 'next build', start: 'next start' } });
  const { dockerfile } = detectBuild(repo({ 'package.json': pkg, 'package-lock.json': '{}', 'next.config.ts': 'const nextConfig = {\n  output: "export",\n};' }));
  assert.match(dockerfile, /RUN npm run build/);
  assert.match(dockerfile, /exec serve/);
  assert.doesNotMatch(dockerfile, /CMD \["npm", "start"\]/);
  // A single-page app answers /login with index.html; a site with its own 404.html keeps it.
  assert.match(dockerfile, /if \[ -f \\"\$d\/404\.html\\" \]; then exec serve \\"\$d\\".*else exec serve -s/);
  // A normal Next.js server keeps next start.
  const server = detectBuild(repo({ 'package.json': pkg, 'next.config.js': 'module.exports = {}' }));
  assert.match(server.dockerfile, /CMD \["npm", "start"\]/);
});

test('Node without start uses its entry file; pnpm is detected', () => {
  const { dockerfile } = detectBuild(repo({ 'package.json': '{}', 'server.js': '', 'pnpm-lock.yaml': '' }));
  assert.match(dockerfile, /pnpm install --frozen-lockfile/);
  assert.match(dockerfile, /CMD \["node", "server.js"\]/);
});

test('a front-end build without a server is served as static files', () => {
  const { dockerfile } = detectBuild(repo({ 'package.json': JSON.stringify({ scripts: { build: 'vite build' } }) }));
  assert.match(dockerfile, /npm run build/);
  assert.match(dockerfile, /serve@14/);
  assert.match(dockerfile, /dist build out/);
});

test('Node with nothing to start gives an actionable error', () => {
  assert.throws(() => detectBuild(repo({ 'package.json': '{}' })), /Add "start" to its scripts/);
  assert.throws(() => detectBuild(repo({ 'package.json': '{oops' })), /not valid JSON/);
});

test('Python uses the Procfile web line, or main.py', () => {
  assert.match(detectBuild(repo({ 'requirements.txt': 'flask', Procfile: 'web: gunicorn app:app --bind 0.0.0.0:$PORT' })).dockerfile, /exec gunicorn app:app/);
  assert.match(detectBuild(repo({ 'requirements.txt': '', 'main.py': '' })).dockerfile, /CMD \["python", "main.py"\]/);
  assert.throws(() => detectBuild(repo({ 'requirements.txt': '' })), /Procfile/);
});

test('a package.json with only tooling next to an index.html is a static site', () => {
  const files = { 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }), 'index.html': '' };
  assert.equal(detectBuild(repo(files)).runtime, 'static');
});

test('Go, static sites and unknown repositories', () => {
  assert.equal(detectBuild(repo({ 'go.mod': 'module x' })).runtime, 'go');
  const site = detectBuild(repo({ 'index.html': '<h1>hi</h1>' }));
  assert.equal(site.runtime, 'static');
  assert.match(site.dockerfile, /FROM nginx/);
  assert.match(site.dockerfile, /listen \$\{PORT\};/);
  assert.match(site.dockerfile, /absolute_redirect off/);
  assert.throws(() => detectBuild(repo({ 'README.md': '' })), /Could not tell how to build/);
});

test('log lines lose colour codes and progress noise', () => {
  assert.equal(cleanLine('\x1b[32mok\x1b[0m'), 'ok');
  assert.equal(cleanLine('10%\r50%\r100% done'), '100% done');
  assert.equal(cleanLine('   '), null);
  assert.equal(cleanLine('x'.repeat(5000)).length, 4000);
});

test('the proxy routes by the first label of the host', () => {
  assert.equal(routeName('website-61df4bb3.localhost:8088'), 'website-61df4bb3');
  assert.equal(routeName('API-1.fbnex.app'), 'api-1');
});

test('the platform suffix comes from the address template', () => {
  assert.equal(platformSuffix('https://{route}.fbnex.com'), '.fbnex.com');
  assert.equal(platformSuffix('http://{route}.localhost:8088'), '.localhost');
  assert.equal(platformSuffix(''), '');
});

test('PHP: Composer first even with a package.json; Laravel is served from public/', () => {
  const laravel = detectBuild(repo({ 'composer.json': '{}', artisan: '', 'package.json': JSON.stringify({ scripts: { build: 'vite build' } }) }));
  assert.equal(laravel.runtime, 'php');
  assert.match(laravel.dockerfile, /FROM composer:2 AS vendor/);
  assert.match(laravel.dockerfile, /FROM php:8\.3-apache/);
  assert.match(laravel.dockerfile, /Listen \$\{PORT\}/);
  assert.match(laravel.dockerfile, /var\/www\/html\/public/);
  const plain = detectBuild(repo({ 'index.php': '<?php echo 1;' }));
  assert.equal(plain.runtime, 'php');
  assert.doesNotMatch(plain.dockerfile, /composer/);
});

test('Ruby: Rails, Rack, Sinatra or a Procfile; Rails wins over its package.json', () => {
  const rails = detectBuild(repo({ Gemfile: '', 'bin/rails': '', 'config.ru': '', 'package.json': '{}' }));
  assert.equal(rails.runtime, 'ruby');
  assert.match(rails.dockerfile, /rails server -b 0\.0\.0\.0 -p \$PORT/);
  assert.match(detectBuild(repo({ Gemfile: '', 'app.rb': '' })).dockerfile, /ruby app\.rb -o 0\.0\.0\.0 -p \$PORT/);
  assert.match(detectBuild(repo({ Gemfile: '', Procfile: 'web: bundle exec puma -p $PORT' })).dockerfile, /exec bundle exec puma/);
  assert.throws(() => detectBuild(repo({ Gemfile: '' })), /Procfile/);
});

test('Java, Rust, Deno and .NET on their official images', () => {
  const maven = detectBuild(repo({ 'pom.xml': '<project/>' }));
  assert.equal(maven.runtime, 'java');
  assert.match(maven.dockerfile, /mvn -q -DskipTests package/);
  assert.match(maven.dockerfile, /-Dserver\.port=\$PORT/);
  assert.match(detectBuild(repo({ 'build.gradle.kts': '' })).dockerfile, /gradle --no-daemon build/);
  const rust = detectBuild(repo({ 'Cargo.toml': '[package]\nname = "shop-api"\nversion = "0.1.0"\n' }));
  assert.equal(rust.runtime, 'rust');
  assert.match(rust.dockerfile, /target\/release\/shop-api/);
  assert.throws(() => detectBuild(repo({ 'Cargo.toml': '[workspace]\n' })), /\[package\] name/);
  assert.match(detectBuild(repo({ 'deno.json': JSON.stringify({ tasks: { start: 'deno run -A main.ts' } }) })).dockerfile, /"deno", "task", "start"/);
  assert.match(detectBuild(repo({ 'deno.json': '{}', 'main.ts': '' })).dockerfile, /"deno", "run", "-A", "main\.ts"/);
  const dotnet = detectBuild(repo({}), ['Shop.Api.csproj', 'Program.cs']);
  assert.equal(dotnet.runtime, 'dotnet');
  assert.match(dotnet.dockerfile, /dotnet publish "Shop\.Api\.csproj"/);
  assert.match(dotnet.dockerfile, /exec dotnet Shop\.Api\.dll/);
});

test('an app inside one folder of the repository is found; the root wins when it has the files', () => {
  assert.equal(pickAppFolder(['README.md', 'index.html'], []), '');
  assert.equal(pickAppFolder(['README.md'], [{ name: 'docs', names: ['guide.md'] }, { name: 'site', names: ['index.html'] }]), 'site');
  assert.equal(pickAppFolder(['README.md'], [{ name: 'backend', names: ['go.mod'] }, { name: 'frontend', names: ['package.json'] }]), 'frontend');
  assert.equal(pickAppFolder(['README.md'], [{ name: '.github', names: ['package.json'] }, { name: 'node_modules', names: ['package.json'] }]), null);
  assert.equal(pickAppFolder(['README.md'], [{ name: 'Api', names: ['Api.csproj'] }]), 'Api');
});
