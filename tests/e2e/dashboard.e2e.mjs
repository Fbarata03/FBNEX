// Browser test of the dashboard in live mode: config.js and supabase-js are replaced at the network
// layer (DevTools Fetch domain) by test values and the in-memory fake in fake-supabase.js, so no real
// Supabase project is touched. Run: npm run test:e2e (needs Chrome; CHROME_PATH overrides its path).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, chromePath } from './server.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const chrome = chromePath();
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbnex-e2e-'));
const fakePath = path.join(here, 'fake-supabase.js');
const server = await startServer(path.join(here, '..', '..'), 8765);

const BASE = 'http://127.0.0.1:8765/apps/dashboard/';
const FAKE = fs.readFileSync(fakePath, 'utf8');
// The real project host, because the pages' CSP allows only it; every request to it is answered here.
const CONFIG = "export const SUPABASE_URL = 'https://lcvhxiluuyaqangvpddj.supabase.co';\nexport const SUPABASE_ANON_KEY = 'test-anon-key';\n";
// A public repository as GitHub would describe it, for the publish assistant.
const GITHUB = {
  // A PHP site kept in a folder of its repository (site/), for the folder and language detection.
  'api.github.com/repos/acme/lojaphp/contents/site': [{ name: 'composer.json', type: 'file' }, { name: 'index.php', type: 'file' }],
  'api.github.com/repos/acme/lojaphp/contents/docs': [],
  'api.github.com/repos/acme/lojaphp/contents': [{ name: 'README.md', type: 'file' }, { name: 'docs', type: 'dir' }, { name: 'site', type: 'dir' }],
  'api.github.com/repos/acme/lojaphp': { full_name: 'acme/lojaphp', default_branch: 'main', private: false },
  'raw.githubusercontent.com/acme/lojaphp/main/site/composer.json': { require: { php: '^8.2' } },
  'api.github.com/repos/acme/shop/contents': [{ name: 'package.json', type: 'file' }, { name: 'server.js', type: 'file' }],
  'api.github.com/repos/acme/shop': { full_name: 'acme/shop', default_branch: 'main', private: false },
  'raw.githubusercontent.com/acme/shop/main/package.json': { scripts: { start: 'node server.js' }, dependencies: { pg: '^8.0.0' } },
};
// On CI (small shared machines) Chrome gets no sandbox and no /dev/shm, and its own messages are
// kept, so a start that fails says why instead of only "did not start".
const proc = spawn(chrome, [...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), '--headless=new', '--remote-debugging-port=9334', '--no-first-run', '--disable-gpu', `--user-data-dir=${outDir}/chrome-live`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
let chromeExit = null;
proc.stderr.on('data', (chunk) => { chromeErr = (chromeErr + chunk).slice(-4000); });
proc.on('exit', (code, signal) => { chromeExit = signal ?? code; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const problems = []; const steps = [];
async function connect() {
  // Up to 60 s: a busy CI machine has taken more than 10 s to start Chrome.
  for (let i = 0; i < 240 && chromeExit === null; i++) { try { const l = await (await fetch('http://127.0.0.1:9334/json')).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {} await sleep(250); }
  throw new Error(`Chrome did not start${chromeExit !== null ? ` (it exited: ${chromeExit})` : ' within 60 s'}.\n${chromeErr.trim().split('\n').slice(-15).join('\n')}`);
}
const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${outDir}/${name}.png`, Buffer.from(r.data, 'base64')); };
const size = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
async function waitFor(expr, label, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } throw new Error(`timed out: ${label}`); }
function check(label, cond) { steps.push(`${cond ? 'PASS' : 'FAIL'} ${label}`); }
const fill = (sel, value) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const click = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('missing ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);

ws = new WebSocket(await connect());
await new Promise((r) => ws.addEventListener('open', r));
ws.addEventListener('message', async (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m); pending.delete(m.id); return; }
  if (m.method === 'Fetch.requestPaused') {
    const url = m.params.request.url;
    const github = Object.entries(GITHUB).find(([key]) => url.includes(key));
    if (github) {
      send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(github[1])).toString('base64') });
      return;
    }
    if (url.includes('/auth/v1/settings')) { // only GitHub is switched on, so the Google button must stay hidden
      send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify({ external: { github: true, google: false } })).toString('base64') });
      return;
    }
    const body = url.includes('supabase-js') ? FAKE : CONFIG;
    send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(body).toString('base64') });
  }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
  if (m.method === 'Runtime.exceptionThrown') problems.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) problems.push(`HTTP ${m.params.response.status}: ${m.params.response.url}`);
});
await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*apps/dashboard/config.js*' }, { urlPattern: '*cdn.jsdelivr.net/npm/@supabase/supabase-js*' }, { urlPattern: '*api.github.com/*' }, { urlPattern: '*raw.githubusercontent.com/*' }, { urlPattern: '*lcvhxiluuyaqangvpddj.supabase.co/*' }] });
// These checks read the English wording; the Portuguese one is checked further down.
await send('Page.addScriptToEvaluateOnNewDocument', { source: "if (!localStorage.getItem('fbnex-lang')) localStorage.setItem('fbnex-lang', 'en');" });
await size(1440, 900, false);

try {
  // 1. Signed out: the dashboard sends you to sign in and remembers the page.
  await send('Page.navigate', { url: BASE + 'index.html#/projects' });
  await waitFor(`location.pathname.endsWith('auth.html')`, 'redirect to auth');
  check('signed-out visit redirects to auth.html with next', (await ev('location.search')).includes('next=%23%2Fprojects'));
  await waitFor(`document.querySelector('#auth-title')?.textContent === 'Sign in' && !document.querySelector('#auth-submit').disabled`, 'auth ready');
  await shot('live-auth-signin');
  await waitFor(`!document.querySelector('#auth-social').hidden`, 'social sign-in shown');
  await shot('live-auth-social');
  check('GitHub sign-in shown, Google (switched off) hidden', await ev(`!document.querySelector('[data-provider="github"]').hidden && document.querySelector('[data-provider="google"]').hidden`));
  await click('[data-provider="github"]');
  await waitFor('window.__oauth', 'github sign-in started');
  check('GitHub sign-in returns to the sign-in page with next', await ev(`window.__oauth.provider === 'github' && window.__oauth.redirectTo.includes('auth.html?next=')`));
  // 2. Validation on empty submit.
  await click('#auth-submit');
  check('empty sign-in shows field errors', !(await ev(`document.querySelector('#email-error').hidden`)));
  // 3. Sign up.
  await click('[data-view="sign-up"]');
  check('sign-up view shows the name field', !(await ev(`document.querySelector('[data-for="sign-up"]').hidden`)));
  await fill('#display-name', 'Felipe'); await fill('#email', 'felipe@test.dev'); await fill('#password', 'short');
  await click('#auth-submit');
  check('short password rejected', (await text('#password-error')) === 'Use at least 8 characters, with letters and numbers.');
  await fill('#password', 'onlyletters');
  await click('#auth-submit');
  check('a password without numbers is rejected', (await text('#password-error')) === 'Use at least 8 characters, with letters and numbers.');
  await fill('#password', 'correct-horse-1');
  await click('#auth-submit');
  await waitFor(`location.pathname.endsWith('index.html') && document.querySelector('#content h1')`, 'dashboard after sign up');
  check('after sign-up, back on the requested page', (await ev('location.hash')) === '#/projects');
  check('account name shown in the top bar', (await text('#profile-btn-name')) === 'Felipe');
  check('projects page shows the empty state', (await text('#content .empty h3')) === 'No projects yet');
  // 4. Create a project (validation, then success).
  await click('[data-action="create-project"]');
  await waitFor(`document.querySelector('#form-dialog').open`, 'project dialog');
  await click('#form-dialog-submit');
  check('empty project name shows an error', (await text('#project-name-error')) === 'This field is required.');
  await fill('#project-name', 'shop'); await fill('#project-description', 'Online shop and its API');
  check('the error clears once the name is filled in', await ev(`document.querySelector('#project-name-error').hidden && !document.querySelector('#project-name').hasAttribute('aria-invalid')`));
  await shot('live-create-project');
  await click('#form-dialog-submit');
  await waitFor(`location.hash.startsWith('#/projects/') && document.querySelector('#content h1')?.textContent === 'shop'`, 'project page');
  check('project page opens after creation', true);
  check('toast confirms the project', (await text('#toast')) === 'Project shop created.');
  // 5. Edit the project.
  await click('[data-action="edit-project"]');
  await waitFor(`document.querySelector('#form-dialog').open`, 'edit dialog');
  check('edit dialog is prefilled', (await ev(`document.querySelector('#project-name').value`)) === 'shop');
  await fill('#project-description', 'Shop, API and workers');
  await click('#form-dialog-submit');
  await waitFor(`document.querySelector('#content .page-head p')?.textContent === 'Shop, API and workers'`, 'edit saved');
  check('project description updated', true);
  // 6. Add services.
  await click('[data-action="add-service"]');
  await waitFor(`document.querySelector('#form-dialog').open`, 'service dialog');
  await fill('#service-name', 'Bad Name');
  await click('#form-dialog-submit');
  check('invalid service name shows the format error', (await text('#service-name-error')) === 'Use the format shown above.');
  await fill('#service-name', 'web'); await fill('#service-repo', '  acme/shop ');
  await click('#form-dialog-submit');
  await waitFor(`document.querySelector('#content tbody tr')`, 'service row');
  check('service listed as Not deployed', (await text('#content tbody tr .badge')) === 'Not deployed');
  await click('[data-action="add-service"]');
  await waitFor(`document.querySelector('#form-dialog').open`, 'service dialog 2');
  await fill('#service-name', 'db');
  await ev(`document.querySelector('#service-kind').value = 'postgres'`);
  await click('#form-dialog-submit');
  await waitFor(`document.querySelectorAll('#content tbody tr').length === 2`, 'two services');
  check('second service added', true);
  check('the web service offers Deploy and the database Provision', (await ev(`[...document.querySelectorAll('[data-action="deploy-service"]')].map((b) => b.textContent).join(',')`)) === 'Deploy,Provision');
  await shot('live-project-detail');
  // 6a. An account an administrator blocked is told so in plain words.
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.profiles.forEach((p) => { p.can_deploy = false; }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await click('[data-action="deploy-service"]');
  await waitFor(`!document.querySelector('#toast').hidden`, 'refusal toast');
  check('a blocked account sees why it cannot deploy', /Publishing is paused for your account/.test(await text('#toast')));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.profiles.forEach((p) => { p.can_deploy = true; }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  // 6b. Deploy queues a deployment for the Cloud Engine and its logs page waits for it.
  const projectHash = await ev('location.hash');
  await click('[data-action="deploy-service"]');
  await waitFor(`location.hash === '#/deployments' && document.querySelector('#content tbody tr .badge')`, 'deployments after deploy');
  check('deploy queues a deployment', (await text('#content tbody tr .badge')) === 'Queued' && (await text('#content tbody tr strong')) === 'Manual deployment');
  // 6b'. A site published twice is one row; the earlier version folds under it with Roll back.
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const d = db.deployments[db.deployments.length - 1]; db.deployments.push({ ...d, id: crypto.randomUUID(), status: 'superseded', commit_sha: 'abc1234def', commit_message: 'First version', created_at: new Date(Date.now() - 3600e3).toISOString() }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = '#/overview'`);
  await sleep(300);
  await ev(`location.hash = '#/deployments'`);
  await waitFor(`document.querySelector('#content .deploy-history summary')`, 'grouped deployments');
  check('a site published twice is listed once, with its earlier version folded under it', (await ev(`document.querySelectorAll('#content tbody tr:not(.deploy-history-row)').length`)) === 1 && (await text('#content .deploy-history summary')) === '1 earlier version' && Boolean(await ev(`document.querySelector('#content .deploy-history [data-action="rollback"][data-commit="abc1234"]')`)));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.deployments = db.deployments.filter((d) => d.commit_sha !== 'abc1234def'); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  // 6b''. A variable saved after the last publish is flagged on the project, with Publish now; known log errors are explained.
  const snapshot = await ev(`sessionStorage.getItem('fake-supabase-db')`);
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const d = db.deployments[db.deployments.length - 1]; d.status = 'live'; d.created_at = new Date(Date.now() - 3600e3).toISOString(); (db.service_variables ??= []).push({ id: crypto.randomUUID(), service_id: d.service_id, key: 'API_KEY', value: 'x', managed: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }); (db.deployment_logs ??= []).push({ id: crypto.randomUUID(), deployment_id: d.id, stream: 'stderr', line: 'Error: connect ECONNREFUSED 127.0.0.1:5432', created_at: new Date().toISOString() }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = ${JSON.stringify(projectHash)}`);
  await waitFor(`document.querySelector('#content [data-alert="variables"]')`, 'unpublished variables warning');
  check('variables saved after the last publish are flagged with Publish now', Boolean(await ev(`document.querySelector('#content [data-alert="variables"] [data-action="deploy-service"]')`)));
  await ev(`location.hash = '#/logs'`);
  await waitFor(`document.querySelector('#content [data-hint="localhost-db"]')`, 'explained log');
  check('a database refused on localhost is explained in plain words', /looks for a database on its own machine/.test(await text('#content [data-hint="localhost-db"]')));
  await ev(`sessionStorage.setItem('fake-supabase-db', ${JSON.stringify(snapshot)})`);
  await ev(`location.hash = '#/deployments'`);
  await waitFor(`document.querySelector('#content tbody tr .badge')?.textContent.trim() === 'Queued'`, 'deployments again');
  await click('#content tbody tr a[href^="#/logs/"]');
  await waitFor(`document.querySelector('#content .log-frame')`, 'deployment logs');
  check('logs of a queued deployment wait for the engine', (await text('#content .log-frame')) === 'Waiting for the FBNEX Cloud Engine to pick up this deployment.');
  await ev(`location.hash = ${JSON.stringify(projectHash)}`);
  await waitFor(`document.querySelectorAll('#content tbody tr').length === 2`, 'back to project');
  // 6c. Variables: add one to the web service; it is listed the next time the dialog opens.
  await click('[data-action="service-variables"][data-kind="web"]');
  await waitFor(`document.querySelector('#form-dialog').open && document.querySelector('#var-key')`, 'variables dialog');
  await fill('#var-key', 'api key');
  await click('#form-dialog-submit');
  check('a lowercase variable name shows the format error', (await text('#var-key-error')) === 'Use the format shown above.');
  await fill('#var-key', 'API_KEY'); await fill('#var-value', 'secret-123');
  await click('#form-dialog-submit');
  await waitFor(`!document.querySelector('#form-dialog').open`, 'variables dialog closed');
  await click('[data-action="service-variables"][data-kind="web"]');
  await waitFor(`document.querySelector('#form-dialog').open && document.querySelector('.var-list')`, 'variables listed');
  check('the variable is listed', (await text('.var-list li .mono')) === 'API_KEY');
  check('a variable value is never shown in full', !(await ev(`document.querySelector('.var-list').textContent.includes('secret-123')`)) && (await text('.var-list__value')) === 'secr••••••');
  // 6c. A whole .env pasted at once: comments, export and quotes handled, an existing name replaced, a bad name skipped.
  await ev(`document.querySelector('#var-env').value = ${JSON.stringify('# keys\nexport STRIPE_KEY=sk_test_123\nAPI_KEY="new-secret"\nMAIL_FROM=hello@shop.pt # sender\nbad-name=1\n')}`);
  await click('#form-dialog-submit');
  await waitFor(`!document.querySelector('#form-dialog').open`, 'env saved');
  check('a pasted .env saves every variable and replaces the one with the same name', await ev(`(() => { const v = JSON.parse(sessionStorage.getItem('fake-supabase-db')).service_variables.filter((x) => !x.managed); const get = (k) => v.find((x) => x.key === k)?.value; return get('STRIPE_KEY') === 'sk_test_123' && get('API_KEY') === 'new-secret' && get('MAIL_FROM') === 'hello@shop.pt' && !v.some((x) => x.key === 'bad-name') && v.filter((x) => x.key === 'API_KEY').length === 1; })()`));
  check('the toast says how many were saved and which line was skipped', /3 variables saved\..*Skipped: bad-name\./.test(await text('#toast')));
  // 6d. Domains: add a domain to the web service; it waits for DNS.
  await ev(`location.hash = '#/domains'`);
  await waitFor(`document.querySelector('#content h1')?.textContent === 'Domains' && document.querySelector('#content [data-action="add-domain"]')`, 'domains page');
  await click('#content [data-action="add-domain"]');
  await waitFor(`document.querySelector('#form-dialog').open && document.querySelector('#domain-host')`, 'domain dialog');
  await fill('#domain-host', 'Shop.Example.com');
  await click('#form-dialog-submit');
  await waitFor(`document.querySelector('#content tbody tr .badge')`, 'domain row');
  check('the domain is added in lowercase and waits for DNS', (await text('#content tbody tr .mono')) === 'shop.example.com' && (await text('#content tbody tr .badge')) === 'Waiting for DNS');
  check('a subdomain shows its CNAME and the TXT that proves ownership', await ev(`(() => { const r = document.querySelector('#content tbody tr .dns-records').textContent; return r.includes('CNAME') && r.includes('shop') && r.includes('_fbnex.shop.example.com') && r.includes('fbnex-verify='); })()`));
  await click('#content [data-action="add-domain"]');
  await waitFor(`document.querySelector('#form-dialog').open && document.querySelector('#domain-host')`, 'domain dialog again');
  await fill('#domain-host', 'loja.pt');
  await click('#form-dialog-submit');
  await waitFor(`[...document.querySelectorAll('#content tbody tr')].some((tr) => tr.textContent.includes('loja.pt'))`, 'root domain row');
  check('the domain itself (loja.pt) gets an A record to the server, not a CNAME', await ev(`(() => { const tr = [...document.querySelectorAll('#content tbody tr')].find((t) => t.textContent.includes('loja.pt') && !t.textContent.includes('shop.example')); const r = tr.querySelector('.dns-records').textContent; return r.includes('A') && r.includes('51.170.51.10') && !r.includes('CNAME'); })()`));
  // 7a. Your own database (Neon): connect it from the Databases page, see it, disconnect it.
  const deploymentsBefore = await ev(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).deployments.length`);
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('[data-form="external-db"]')`, 'external database form');
  await fill('#ext-db-url', 'mysql://nope');
  await click('[data-form="external-db"] [type="submit"]');
  check('a database address that is not PostgreSQL is refused', (await text('#ext-db-url-error')) === 'Paste an address that starts with postgres:// or postgresql://.');
  await fill('#ext-db-url', 'postgresql://neon_user:N3onPw-secret@ep-cool-1.eu-central-1.aws.neon.tech/app');
  await click('[data-form="external-db"] [type="submit"]');
  await waitFor(`location.hash.startsWith('#/publishing/')`, 'publishing after connecting', 10000);
  check('the Neon address is saved with TLS and the site is published again', await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const v = db.service_variables.find((x) => x.key === 'DATABASE_URL' && !x.managed); return Boolean(v && v.value.endsWith('sslmode=require') && db.deployments.some((d) => d.service_id === v.service_id && d.status === 'queued')); })()`));
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('.ext-db__list li')`, 'connected database listed');
  await shot('live-databases-external');
  check('the connected database shows its host and provider, never the password', (await text('.ext-db__list li')).includes('ep-cool-1.eu-central-1.aws.neon.tech/app') && (await text('.ext-db__list .badge')) === 'Neon' && !(await text('#content')).includes('N3onPw'));
  await click('[data-action="disconnect-external-db"]');
  await waitFor(`document.querySelector('#confirm-dialog').open`, 'confirm disconnect');
  await click('#confirm-submit');
  await waitFor(`!document.querySelector('.ext-db__list')`, 'database disconnected');
  check('disconnecting removes the address', await ev(`!JSON.parse(sessionStorage.getItem('fake-supabase-db')).service_variables.some((x) => x.key === 'DATABASE_URL' && !x.managed)`));
  // 7b. Other databases: MongoDB, Turso (address and token) and Firebase (service account JSON).
  const pick = (id) => ev(`(() => { const s = document.querySelector('#ext-db-provider'); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const varsOf = (key) => `JSON.parse(sessionStorage.getItem('fake-supabase-db')).service_variables.filter((x) => x.key === '${key}' && !x.managed)`;
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('[data-form="external-db"]')`, 'external database form again');
  await pick('mongodb');
  check('choosing MongoDB shows its own hint and variable', (await text('#ext-db-how')).includes('mongodb+srv://') && (await text('#ext-db-key')) === 'MONGODB_URI');
  await fill('#ext-db-url', 'mongodb+srv://app:M0ngoPw@cluster0.abcde.mongodb.net/shop?retryWrites=true');
  await click('[data-form="external-db"] [type="submit"]');
  await waitFor(`location.hash.startsWith('#/publishing/')`, 'publishing after MongoDB', 10000);
  check('a MongoDB address is saved as MONGODB_URI', await ev(`${varsOf('MONGODB_URI')}.length === 1 && ${varsOf('MONGODB_URI')}[0].value.startsWith('mongodb+srv://app:')`));
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('[data-form="external-db"]')`, 'form for Turso');
  await pick('turso');
  check('choosing Turso asks for a token too', await ev(`!document.querySelector('[data-ext-field="token"]').hidden && !document.querySelector('[data-ext-field="url"]').hidden`));
  await fill('#ext-db-url', 'libsql://shop-felipe.turso.io');
  await click('[data-form="external-db"] [type="submit"]');
  check('Turso without a token is refused', !(await ev(`document.querySelector('#ext-db-token-error').hidden`)));
  await fill('#ext-db-token', 'eyJhbGciOiJFZERTQSJ9.token-for-the-test-1234567890');
  await click('[data-form="external-db"] [type="submit"]');
  await waitFor(`location.hash.startsWith('#/publishing/')`, 'publishing after Turso', 10000);
  check('Turso saves its address and its token', await ev(`${varsOf('TURSO_DATABASE_URL')}.length === 1 && ${varsOf('TURSO_AUTH_TOKEN')}.length === 1`));
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('[data-form="external-db"]')`, 'form for Firebase');
  await pick('firebase');
  check('choosing Firebase asks for the JSON file instead of an address', await ev(`!document.querySelector('[data-ext-field="json"]').hidden && document.querySelector('[data-ext-field="url"]').hidden`));
  await ev(`document.querySelector('#ext-db-json').value = '{ "type": "user" }'`);
  await click('[data-form="external-db"] [type="submit"]');
  check('a JSON that is not a service account is refused', /not a Firebase service account/.test(await text('#ext-db-json-error')));
  await ev(`document.querySelector('#ext-db-json').value = JSON.stringify({ type: 'service_account', project_id: 'shop-123', private_key: '-----BEGIN PRIVATE KEY-----\\nFAKE\\n-----END PRIVATE KEY-----\\n', client_email: 'x@shop-123.iam.gserviceaccount.com' }, null, 2)`);
  await click('[data-form="external-db"] [type="submit"]');
  await waitFor(`location.hash.startsWith('#/publishing/')`, 'publishing after Firebase', 10000);
  check('the Firebase service account is saved on one line', await ev(`(() => { const v = ${varsOf('FIREBASE_SERVICE_ACCOUNT')}[0]; return Boolean(v) && !v.value.includes('\\n  ') && JSON.parse(v.value).project_id === 'shop-123'; })()`));
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelectorAll('.ext-db__list li').length === 3`, 'three databases listed');
  check('the list names MongoDB, Turso and Firebase and shows no secret', (await text('.ext-db__list')).includes('MongoDB') && (await text('.ext-db__list')).includes('Turso') && (await text('.ext-db__list')).includes('project shop-123') && !/M0ngoPw|token-for-the-test|FAKE/.test(await text('#content')));
  await shot('live-databases-many');
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.service_variables = db.service_variables.filter((x) => !['MONGODB_URI', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'FIREBASE_SERVICE_ACCOUNT'].includes(x.key)); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  // The two publishes this step queued would change what the overview shows next; put them away.
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.deployments = db.deployments.slice(0, ${deploymentsBefore}); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = ${JSON.stringify(projectHash)}`);
  await waitFor(`document.querySelectorAll('#content tbody tr').length === 2`, 'back to project again');
  // 7. Overview shows real data.
  await ev(`location.hash = '#/overview'`);
  await waitFor(`document.querySelector('#welcome-title')`, 'overview');
  check('welcome uses the display name', (await text('#welcome-title')) === 'Welcome back, Felipe');
  check('the overview leads with publishing and lists the site with its state', (await ev(`Boolean(document.querySelector('.publish-band [data-form="wizard-repo"]') && document.querySelector('.publish-band #wizard-folder'))`)) && (await ev(`document.querySelectorAll('.site-row').length`)) === 1 && (await text('.site-row__name')) === 'web');
  check('once signed in there is no preview or beta label', await ev(`document.querySelector('#brand-tag').hidden`));
  check('activity lists the real events', (await ev(`document.querySelectorAll('#activity-panel .feed__item').length`)) === 4);
  await shot('live-overview');
  // 7b. The getting-started guide is there.
  await ev(`location.hash = '#/docs'`);
  await waitFor(`document.querySelectorAll('#content .guide').length`, 'guide');
  check('the documentation has the getting-started guide', (await ev(`document.querySelectorAll('#content .guide').length`)) === 9);
  // 7c. In Portuguese, the words are plain and the assistant comes first.
  await ev(`localStorage.setItem('fbnex-lang', 'pt')`);
  await send('Page.reload');
  await waitFor(`document.documentElement.lang === 'pt-PT' && document.querySelector('.guide')`, 'portuguese page');
  check('Portuguese: the main button above the menu is Publicar um site', (await text('.sidebar__publish')) === 'Publicar um site');
  check('Portuguese: plain words and the Portuguese guide', (await text('.nav__link[data-path="logs"] span')) === 'Registos' && (await text('#content .guide h2')) === '1. A tua conta');
  check('Portuguese: the switch shows both languages and marks Português', (await ev(`document.querySelector('.lang-switch [data-lang="pt"]').getAttribute('aria-pressed')`)) === 'true' && (await text('.lang-switch [data-lang="en"]')) === 'English');
  await click('.lang-switch [data-lang="en"]');
  await waitFor(`document.documentElement.lang === 'en' && document.querySelector('#content h1')`, 'english again');
  check('the language button in the top bar switches to English', (await ev(`document.querySelector('.lang-switch [data-lang="en"]').getAttribute('aria-pressed')`)) === 'true' && (await text('.sidebar__publish')) === 'Publish a site');
  // 8. Databases page lists the postgres service.
  await ev(`location.hash = '#/databases'`);
  await waitFor(`document.querySelector('#content h1')?.textContent === 'Databases' && document.querySelector('#content tbody')`, 'databases');
  check('databases page lists the postgres service', (await text('#content tbody td strong')) === 'db');
  check('a database without a backup says so', /First backup within a day|None/.test(await text('#content tbody tr td:nth-child(5)')));
  // 9. Settings: rename.
  await ev(`location.hash = '#/settings'`);
  await waitFor(`document.querySelector('#display-name')`, 'settings');
  await fill('#display-name', 'Felipe B');
  await click('[data-form="profile"] [type="submit"]');
  await waitFor(`document.querySelector('#profile-btn-name').textContent === 'Felipe B'`, 'rename');
  check('display name saved and shown in the shell', true);
  // 10. Remove a service, delete the project.
  await ev(`location.hash = '#/projects'`);
  await waitFor(`document.querySelector('.row-link')`, 'project row');
  await click('.row-link');
  await waitFor(`document.querySelector('[data-action="delete-service"]')`, 'detail');
  await click('[data-action="delete-service"]');
  await waitFor(`document.querySelector('#confirm-dialog').open`, 'confirm');
  await click('#confirm-submit');
  await waitFor(`document.querySelectorAll('#content tbody tr').length === 1`, 'service removed');
  check('service removed after confirmation', true);
  await click('[data-action="delete-project"]');
  await waitFor(`document.querySelector('#confirm-dialog').open`, 'confirm project');
  check('delete confirmation names the project', (await text('#confirm-title')) === 'Delete shop?');
  await click('#confirm-submit');
  await waitFor(`location.hash === '#/projects' && document.querySelector('#content .empty h3')`, 'project deleted');
  check('project deleted, list empty again', (await text('#content .empty h3')) === 'No projects yet');
  // 11. Unknown project id.
  await ev(`location.hash = '#/projects/00000000-0000-4000-8000-000000000000'`);
  await waitFor(`document.querySelector('#content .empty h3')?.textContent === 'Page not found'`, 'missing project');
  check('unknown project shows not found', true);
  // 12. Mobile layout.
  await size(390, 844, true);
  await ev(`location.hash = '#/overview'`);
  await waitFor(`document.querySelector('#welcome-title, .launch')`, 'mobile overview');
  check('no horizontal scroll on mobile', !(await ev('document.documentElement.scrollWidth > innerWidth')));
  await sleep(400); // the sidebar slides away (.22s) after switching to the phone size
  await shot('live-mobile-overview');
  await size(1440, 900, false);
  // 12b. The publish assistant (after the project above was deleted): paste a link, see what FBNEX found, publish, watch the progress.
  await ev(`location.hash = '#/new'`);
  await waitFor(`document.querySelector('#wizard-repo')`, 'assistant step 1');
  await fill('#wizard-repo', 'not a link');
  await click('[data-form="wizard-repo"] [type="submit"]');
  await waitFor(`!document.querySelector('#wizard-repo-error').hidden`, 'link error');
  check('a wrong link is explained', (await text('#wizard-repo-error')) === 'That does not look like a GitHub repository link.');
  await fill('#wizard-repo', 'https://github.com/acme/lojaphp');
  await click('[data-form="wizard-repo"] [type="submit"]');
  await waitFor(`document.querySelector('.wizard-kind')`, 'assistant step 2 for PHP');
  check('a PHP site inside a folder of its repository is recognised', (await text('.wizard-kind strong')) === 'A PHP app' && (await text('.wizard-notes')).includes('The app is in the folder site/'));
  check('the folder FBNEX found is shown and can be changed', (await ev(`document.querySelector('#wizard-folder-name').value`)) === 'site');
  await fill('#wizard-folder-name', 'docs');
  await click('[data-form="wizard-folder"] [type="submit"]');
  await waitFor(`!document.querySelector('#wizard-folder-error').hidden`, 'folder error');
  check('a folder without an app is explained, and the repository stays found', (await text('#wizard-folder-error')).includes('docs/ is not in this repository') && Boolean(await ev(`document.querySelector('.wizard-kind')`)));
  await click('[data-action="wizard-back"]');
  await waitFor(`document.querySelector('#wizard-repo')`, 'back to step 1');
  // The link of one folder on GitHub (as Render's Root Directory) publishes that folder.
  await fill('#wizard-repo', 'https://github.com/acme/lojaphp/tree/main/site');
  await click('[data-form="wizard-repo"] [type="submit"]');
  await waitFor(`document.querySelector('.wizard-kind')`, 'assistant step 2 for a folder link');
  check('a link to a folder on GitHub is accepted and publishes that folder', (await text('.wizard-kind strong')) === 'A PHP app' && (await ev(`document.querySelector('#wizard-folder-name').value`)) === 'site' && (await ev(`document.querySelector('#wizard-name').value`)) === 'lojaphp-site');
  await click('[data-action="wizard-back"]');
  await waitFor(`document.querySelector('#wizard-repo')`, 'back to step 1');
  await fill('#wizard-repo', 'https://github.com/acme/shop');
  await click('[data-form="wizard-repo"] [type="submit"]');
  await waitFor(`document.querySelector('.wizard-kind')`, 'assistant step 2');
  check('the assistant recognises a Node.js app and suggests a name', (await text('.wizard-kind strong')) === 'A Node.js app' && (await ev(`document.querySelector('#wizard-name').value`)) === 'shop');
  check('a database is offered because the code uses one', await ev(`document.querySelector('[name="postgres"]').checked && !document.querySelector('[name="redis"]').checked`));
  check('the assistant also offers your own database (Neon, MongoDB…), off by default', await ev(`(() => { const s = document.querySelector('.wizard-own-db #ext-db-provider'); return Boolean(s) && s.value === '' && s.options.length > 5 && document.querySelector('.wizard-own-db [data-ext-field="url"]').hidden; })()`));
  await ev(`(() => { const s = document.querySelector('#ext-db-provider'); s.value = 'neon'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check('choosing a provider in the assistant shows the address field and drops the managed PostgreSQL', await ev(`!document.querySelector('.wizard-own-db [data-ext-field="url"]').hidden && !document.querySelector('[name="postgres"]').checked`));
  await ev(`document.querySelector('.wizard-own-db').scrollIntoView({ block: 'center' })`); await shot('live-wizard-own-db');
  await ev(`(() => { const s = document.querySelector('#ext-db-provider'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('[name="postgres"]').checked = true; })()`);
  await click('[data-form="wizard-publish"] [type="submit"]');
  await waitFor(`location.hash.startsWith('#/publishing/') && document.querySelector('.progress-track')`, 'publishing page');
  check('publishing shows the progress, starting in the queue', (await text('.progress-track__step.is-current span')) === 'In the queue');
  check('the site and its database were created and queued', await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const p = db.projects.find((x) => x.name === 'shop'); const s = db.services.filter((x) => x.project_id === p.id); return s.length === 2 && s.every((x) => x.status === 'queued'); })()`));
  // 12c. Publishing without GitHub: a ZIP of a folder, described and published like a repository.
  const zipPath = path.join(outDir, 'my-site.zip');
  const { execFileSync } = await import('node:child_process');
  fs.mkdirSync(path.join(outDir, 'my-site'), { recursive: true });
  fs.writeFileSync(path.join(outDir, 'my-site', 'index.html'), '<h1>Hello</h1>');
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', 'import sys, zipfile, os; z = zipfile.ZipFile(sys.argv[1], "w"); z.write(os.path.join(sys.argv[2], "my-site", "index.html"), "my-site-main/index.html"); z.close()', zipPath, outDir]);
  await ev(`location.hash = '#/new'`);
  await waitFor(`document.querySelector('#wizard-zip')`, 'upload choice');
  const { root } = await send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#wizard-zip' });
  await send('DOM.setFileInputFiles', { nodeId, files: [zipPath] });
  // Like a drop on Netlify: a static folder needs no answers, so it is published at once.
  await waitFor(`location.hash.startsWith('#/publishing/') && document.querySelector('.progress-track')`, 'publishing the upload', 15000);
  check('a dropped static folder is published at once under its own name, without the -main of a GitHub ZIP', await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); return db.services.some((s) => s.name === 'my-site' && s.kind === 'web'); })()`));
  check('the files are uploaded and their deployment is queued', await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const d = db.deployments.find((x) => x.source_path); return Boolean(d && d.status === 'queued' && db.uploads?.some((u) => u.bucket === 'uploads' && u.path === d.source_path)); })()`));
  // 12c. Anyone asks for help from the Help page.
  await ev(`location.hash = '#/support'`);
  await waitFor(`document.querySelector('[data-form="support"]')`, 'help page');
  await click('[data-form="support"] [type="submit"]');
  check('an empty help request shows what is missing', !(await ev(`document.querySelector('#support-subject-error').hidden`)));
  await fill('#support-subject', 'O site não abre'); await ev(`document.querySelector('#support-message').value = 'Publiquei e aparece uma página em branco.'`);
  await click('[data-form="support"] [type="submit"]');
  await waitFor(`document.querySelector('.support-item')`, 'help request listed');
  check('the help request is listed as open', (await text('.support-item .badge')) === 'Open');
  check('a new help request says the assistant is writing', !!(await ev(`document.querySelector('.support-item__waiting')`)));
  // The engine's assistant writes its answer; the Help page shows it as automatic.
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); Object.assign(db.support_requests[0], { assistant_reply: 'Abre os Registos do site.', assistant_at: new Date().toISOString() }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = '#/'`); await waitFor(`document.querySelector('.publish-band')`, 'overview');
  await ev(`location.hash = '#/support'`);
  await waitFor(`document.querySelector('.support-item__reply--assistant')`, 'assistant answer');
  check('the assistant answer is shown as automatic', (await text('.support-item__reply--assistant')).includes('Abre os Registos do site.') && !(await ev(`document.querySelector('.support-item__waiting')`)));
  // 12d. An administrator allows a blocked account again from the Administration page.
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.profiles.forEach((p) => { p.is_admin = true; }); db.users.push({ id: 'u-waiting', email: 'new@test.dev', password: 'x' }); db.profiles.push({ id: 'u-waiting', display_name: 'Nova Conta', created_at: new Date().toISOString(), can_deploy: false, service_limit: 3 }); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await send('Page.reload');
  await waitFor(`document.querySelector('.nav__link[data-path="admin"]')`, 'admin link');
  await ev(`location.hash = '#/admin'`);
  await waitFor(`document.querySelector('[data-action="admin-access"]')`, 'admin page');
  check('the administration page lists the blocked account', (await text('#content tbody tr .badge')) === 'Blocked' && (await text('[aria-labelledby="card-accounts"] .card__head p')) === '1 blocked');
  await click('[data-action="admin-access"]');
  await waitFor(`document.querySelector('[aria-labelledby="card-accounts"] .card__head p')?.textContent === 'Nobody is blocked'`, 'allowed');
  check('allowing gives the account deploy access', await ev(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).profiles.find((p) => p.id === 'u-waiting').can_deploy === true`));
  check('the administrator sees the server capacity', /3\.0 GB reserved of 23\.4 GB/.test(await text('.capacity__text')));
  check('the administrator sees the business overview: revenue, customers per plan and sites down', await ev(`document.querySelectorAll('.kpi-grid .kpi').length === 6 && /Monthly revenue/.test(document.querySelector('.kpi-grid').textContent) && /€/.test(document.querySelector('.kpi__value').textContent) && document.querySelectorAll('.kpi-plans .kpi-plan').length === 6 && /Sites that are down|Every site is online/.test(document.querySelector('[aria-labelledby="card-business-overview"]').textContent)`));
  check('the administrator sees the help request', (await text('[aria-labelledby="card-help-requests"] .card__head p')) === '1 open');
  await ev(`document.querySelector('.support-answer textarea').value = 'Já está resolvido.'`);
  await click('.support-answer [type="submit"]');
  await waitFor(`[...document.querySelectorAll('.support-item__reply')].some((p) => p.textContent.includes('Já está resolvido.'))`, 'answered');
  check('answering marks the request answered', (await text('.support-item .badge')) === 'Answered');
  await ev(`(() => { const row = document.querySelector('[data-limits="u-waiting"]'); row.querySelector('[data-limit="services"]').value = '9'; row.querySelector('[data-limit="storage"]').value = '400'; })()`);
  await click('[data-limits="u-waiting"] [data-action="admin-limits"]');
  await waitFor(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).profiles.find((p) => p.id === 'u-waiting').service_limit === 9`, 'limits saved');
  check('the administrator sets the limits of an account', await ev(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).profiles.find((p) => p.id === 'u-waiting').storage_limit_mb === 400`));
  await ev(`(() => { const select = document.querySelector('[data-change="admin-plan"][data-id="u-waiting"]'); select.value = 'starter'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).profiles.find((p) => p.id === 'u-waiting').plan === 'starter'`, 'plan set');
  check('the administrator sets the plan of an account by hand', await ev(`JSON.parse(sessionStorage.getItem('fake-supabase-db')).profiles.find((p) => p.id === 'u-waiting').service_limit === 3`));
  // 12e. Plans: four prices, the trial's days left, and a clear message while payments are off.
  await ev(`location.hash = '#/plans'`);
  await waitFor(`document.querySelectorAll('.plan-card').length === 4`, 'plans page');
  check('the plans page shows Site, Starter, Pro and Business with prices (no free plan)', (await ev(`[...document.querySelectorAll('.plan-card__price strong')].map((p) => p.textContent).join(' ')`)) === '4 € 9 € 19 € 39 €');
  check('the Site plan can also be paid yearly', !!(await ev(`document.querySelector('[data-plan-card="site"] [data-interval="year"]')`)));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); db.profiles.find((p) => p.id === db.session.user.id).stripe_customer_id = 'cus_test'; sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await send('Page.reload');
  await waitFor(`document.querySelector('.bill')`, 'payments panel');
  await shot('live-billing');
  check('the payments panel shows the subscription, the card and a downloadable invoice', /Starter/.test(await text('.bill-subs')) && /•••• 4242/.test(await text('.bill-card')) && !!(await ev(`document.querySelector('.bill a[href$="invoice.pdf"]')`)));
  await ev(`(() => { const s = document.querySelector('[data-change="view-as"]'); s.value = 'pro'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`document.querySelector('.view-as.is-on') && document.querySelector('[data-plan-card="pro"].plan-card--current')`, 'view as Pro');
  check('an administrator can view the Plans page as a Pro customer', /Pro/.test(await text('.bill-subs')));
  await click('[data-action="choose-plan"][data-plan="business"]');
  await waitFor(`/^Preview:/.test(document.querySelector('#toast')?.textContent ?? '')`, 'preview toast');
  check('choosing a plan in the preview charges nothing', true);
  await ev(`(() => { const s = document.querySelector('[data-change="view-as"]'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`!document.querySelector('.view-as.is-on')`, 'preview off');
  check('the fixed IP add-on is offered at €5', /€5 \/ month/.test(await text('[data-addon="static-ip"]')));
  await shot('live-plans');
  check('Pro is the highlighted plan', !!(await ev(`document.querySelector('[data-plan-card="pro"].plan-card--featured')`)));
  check('the plan status names the trial', /Trial|Business/.test(await text('.plan-status')));
  await click('[data-action="choose-plan"][data-plan="pro"]');
  await waitFor(`/Payments are not switched on yet/.test(document.querySelector('#toast')?.textContent ?? '')`, 'payments off message');
  check('choosing a plan before Stripe is connected says how to get one', true);
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const me = db.profiles.find((p) => p.id === db.session.user.id); me.was_plan = me.plan; me.plan = 'starter'; sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = '#/plans/paid'`);
  await waitFor(`/Starter plan is active/.test(document.querySelector('.plan-notice--ok')?.textContent ?? '')`, 'back from Stripe');
  check('coming back from Stripe confirms the new plan on its own', /Publish a site/.test(await text('.plan-notice--ok')));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const me = db.profiles.find((p) => p.id === db.session.user.id); me.plan = me.was_plan; sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  // Account states: an account without a plan sees what to do before uploading anything.
  const setMe = (patch) => ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const me = db.profiles.find((p) => p.id === db.session.user.id); Object.assign(me, ${JSON.stringify(patch)}); sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await setMe({ saved_plan: 'trial', plan: 'free', trial_ends_at: null, stripe_customer_id: null, is_admin: false });
  await ev(`location.hash = '#/overview'`); await send('Page.reload');
  await waitFor(`document.querySelector('.account-state--start')`, 'no plan state');
  await shot('live-account-start');
  check('without a plan the overview says how to start, with one button and the first charge date', /first charge is on/.test(await text('.account-state--start')) && (await ev(`document.querySelectorAll('.account-state .btn').length`)) === 1 && !(await ev(`document.querySelector('.publish-band')`)));
  await ev(`location.hash = '#/new'`);
  await waitFor(`document.querySelector('#content .account-state--start')`, 'publish page state');
  check('the publish page shows the state before any upload', !(await ev(`document.querySelector('#wizard-folder')`)));
  await setMe({ stripe_customer_id: 'cus_old' });
  await ev(`location.hash = '#/overview'`); await send('Page.reload');
  await waitFor(`document.querySelector('.account-state--ended')`, 'trial ended state');
  check('an ended trial is told apart from one not started', /trial has ended/.test(await text('.account-state--ended')));
  await setMe({ plan: 'trial', trial_ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), stripe_customer_id: 'cus_test', is_admin: true });
  await send('Page.reload');
  await waitFor(`document.querySelector('#welcome-title')`, 'back');
  check('the sidebar has a Plans link', !!(await ev(`document.querySelector('.nav__link[data-path="plans"]')`)));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const me = db.profiles.find((p) => p.id === db.session.user.id); me.over_limit_since = new Date().toISOString(); me.service_limit = 0; sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = '#/overview'`);
  await waitFor(`document.querySelector('.plan-notice--warn')`, 'over-limit notice');
  check('after a smaller plan the overview says what to remove and by when', /Remove \d+ by .+, or the newest will be stopped/.test(await text('.plan-notice--warn')));
  await ev(`(() => { const db = JSON.parse(sessionStorage.getItem('fake-supabase-db')); const me = db.profiles.find((p) => p.id === db.session.user.id); me.over_limit_since = null; me.service_limit = 25; sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); })()`);
  await ev(`location.hash = '#/admin'`);
  await waitFor(`document.querySelector('[data-action="admin-remove-site"]') || document.querySelector('[aria-labelledby="card-sites"]')`, 'back to administration');
  const sitesBefore = await ev(`document.querySelectorAll('[data-action="admin-remove-site"]').length`);
  check('every site is listed for the administrator', sitesBefore > 0);
  await click('[data-action="admin-remove-site"]');
  await waitFor(`document.querySelector('dialog[open]')`, 'confirm removal');
  await click('#confirm-submit');
  await waitFor(`document.querySelectorAll('[data-action="admin-remove-site"]').length === ${sitesBefore - 1}`, 'site removed');
  check('the administrator removes a site', true);
  // 13. Sign out, then sign in with the same account.
  await click('[aria-controls="profile-menu"]');
  await click('#profile-action');
  await waitFor(`location.pathname.endsWith('auth.html')`, 'signed out');
  check('sign out returns to auth.html', true);
  await waitFor(`document.querySelector('#auth-title')?.textContent === 'Sign in' && !document.querySelector('#auth-submit').disabled`, 'auth again');
  await fill('#email', 'felipe@test.dev'); await fill('#password', 'wrong-password');
  await click('#auth-submit');
  await waitFor(`!document.querySelector('#auth-notice').hidden`, 'wrong password notice');
  check('wrong password shows the error', (await text('#auth-notice')) === 'Wrong email or password.');
  await fill('#password', 'correct-horse-1');
  await click('#auth-submit');
  await waitFor(`location.pathname.endsWith('index.html') && document.querySelector('#welcome-title')`, 'signed in');
  check('sign in returns to the dashboard', (await text('#welcome-title')) === 'Welcome back, Felipe B');
  // 14. Real dashboard pictures for the website's "Como funciona" (only with FBNEX_SITE_SHOTS=1).
  if (process.env.FBNEX_SITE_SHOTS) {
    const shotsDir = path.join(here, '..', '..', 'apps', 'site', 'assets', 'screens');
    fs.mkdirSync(shotsDir, { recursive: true });
    const clip = async (selector, file) => {
      const r = JSON.parse(await ev(`JSON.stringify((() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, width: b.width, height: b.height }; })())`));
      const out = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...r, scale: 2 } });
      fs.writeFileSync(path.join(shotsDir, file), Buffer.from(out.data, 'base64'));
    };
    // One site goes through the steps: building first, then live at its address.
    const setSite = (status) => ev(`(() => { localStorage.setItem('fbnex-lang', 'pt'); const db = JSON.parse(sessionStorage.getItem('fake-supabase-db'));
      const site = db.services.find((x) => x.kind === 'web'); site.name = 'loja'; site.status = '${status}' === 'live' ? 'running' : 'building';
      if (!db.deployments.some((d) => d.service_id === site.id)) db.deployments.push({ id: crypto.randomUUID(), service_id: site.id, status: 'queued', commit_message: 'Uploaded files', created_at: new Date().toISOString() });
      db.deployments.filter((d) => d.service_id === site.id).forEach((d) => { d.status = '${status}'; d.url = '${status}' === 'live' ? 'https://loja.fbnex.com' : null; });
      sessionStorage.setItem('fake-supabase-db', JSON.stringify(db)); return site.id; })()`);
    const siteId = await setSite('building');
    await size(1280, 860, false);
    await ev(`location.hash = '#/overview'`); await send('Page.reload');
    await waitFor(`document.querySelector('.publish-band')`, 'overview in Portuguese');
    await new Promise((r) => setTimeout(r, 600));
    await clip('.publish-band', 'como-1-arrasta.png');
    await size(760, 860, false);
    await ev(`location.hash = '#/publishing/${siteId}'`);
    await waitFor(`document.querySelector('.progress-track')`, 'publishing in Portuguese');
    await new Promise((r) => setTimeout(r, 600));
    await clip('.progress-track', 'como-2-prepara.png');
    await setSite('live');
    await ev(`location.hash = '#/overview'`); await send('Page.reload');
    await waitFor(`document.querySelector('.sites__url')`, 'live site');
    await new Promise((r) => setTimeout(r, 600));
    await clip('.sites', 'como-3-no-ar.png');
    await size(1440, 900, false);
    await ev(`localStorage.setItem('fbnex-lang', 'en')`);
  }
} catch (e) {
  steps.push(`FAIL aborted: ${e.message}`);
  steps.push('STATE ' + JSON.stringify(await ev(`({ url: location.href, email: document.querySelector('#email')?.value, pwd: document.querySelector('#password')?.value.length, notice: document.querySelector('#auth-notice')?.textContent, hidden: document.querySelector('#auth-notice')?.hidden, btn: document.querySelector('#auth-submit')?.disabled, view: document.querySelector('#auth-title')?.textContent, db: sessionStorage.getItem('fake-supabase-db')?.slice(0, 300) })`).catch((x) => x.message)));
  await shot('live-failure');
}
console.log(steps.join('\n'));
console.log(`\n${steps.filter((s) => s.startsWith('PASS')).length} passed, ${steps.filter((s) => s.startsWith('FAIL')).length} failed`);
console.log('PROBLEMS (' + problems.length + ')'); for (const p of problems) console.log(' - ' + p);
// In GitHub Actions, each failure also becomes an annotation, readable on the run page and through the API.
if (process.env.GITHUB_ACTIONS) for (const line of [...steps.filter((s) => s.startsWith('FAIL')), ...problems]) console.log(`::error title=Browser test::${line.split(String.fromCharCode(10)).join(' ')}`);
ws.close(); proc.kill(); server.close();
process.exit(steps.some((s) => s.startsWith('FAIL')) || problems.length ? 1 : 0);
