import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBuild } from '../src/detect.mjs';
import { cleanLine } from '../src/logs.mjs';
import { routeName } from '../src/proxy.mjs';

const repo = (files) => (path) => (path in files ? files[path] : null);

test('a Dockerfile in the repository wins', () => {
  assert.deepEqual(detectBuild(repo({ Dockerfile: 'FROM scratch', 'package.json': '{}' })), { runtime: 'dockerfile', dockerfile: null });
});

test('Node with a start script and a lockfile', () => {
  const { runtime, dockerfile } = detectBuild(repo({ 'package.json': JSON.stringify({ scripts: { build: 'tsc', start: 'node dist' } }), 'package-lock.json': '{}' }));
  assert.equal(runtime, 'node');
  assert.match(dockerfile, /RUN npm ci/);
  assert.match(dockerfile, /RUN npm run build/);
  assert.match(dockerfile, /CMD \["npm", "start"\]/);
  assert.match(dockerfile, /ENV PORT=8080/);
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
