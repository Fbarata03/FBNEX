// Browser test of the website early access form against a stubbed Supabase REST endpoint:
// config.js gets test keys and requests to https://test.supabase.co are answered by this script.
// Run: npm run test:e2e (needs Chrome; CHROME_PATH overrides its path).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, chromePath } from './server.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const chrome = chromePath();
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbnex-e2e-'));
// The published website is apps/site (the Pages workflow copies it to the root of fbnex.com).
const base = 'http://127.0.0.1:8767/apps/site/';
const server = await startServer(path.join(here, '..', '..'), 8767);

const CONFIG = "export const SUPABASE_URL = 'https://test.supabase.co';\nexport const SUPABASE_ANON_KEY = 'test-anon-key';\n";
// On CI (small shared machines) Chrome gets no sandbox and no /dev/shm, and its own messages are
// kept, so a start that fails says why instead of only "did not start".
const proc = spawn(chrome, [...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), '--headless=new', '--remote-debugging-port=9335', '--no-first-run', '--disable-gpu', `--user-data-dir=${outDir}/chrome-form`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
let chromeExit = null;
proc.stderr.on('data', (chunk) => { chromeErr = (chromeErr + chunk).slice(-4000); });
proc.on('exit', (code, signal) => { chromeExit = signal ?? code; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const problems = []; const steps = []; const posts = [];
let nextStatus = 201;
async function connect() {
  // Up to 60 s: a busy CI machine has taken more than 10 s to start Chrome.
  for (let i = 0; i < 240 && chromeExit === null; i++) { try { const l = await (await fetch('http://127.0.0.1:9335/json')).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch {} await sleep(250); }
  throw new Error(`Chrome did not start${chromeExit !== null ? ` (it exited: ${chromeExit})` : ' within 60 s'}.\n${chromeErr.trim().split('\n').slice(-15).join('\n')}`);
}
const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
async function waitFor(expr, label, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } throw new Error(`timed out: ${label}`); }
const check = (label, cond) => steps.push(`${cond ? 'PASS' : 'FAIL'} ${label}`);
const fill = (sel, value) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const submit = () => ev(`document.querySelector('#novidades button[type=submit]').click(), true`);
const status = () => ev(`document.querySelector('#novidades [data-form-status]').textContent.trim()`);

ws = new WebSocket(await connect());
await new Promise((r) => ws.addEventListener('open', r));
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m); pending.delete(m.id); return; }
  if (m.method === 'Fetch.requestPaused') {
    const { request, requestId } = m.params;
    if (request.url.includes('config.js')) {
      send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }], body: Buffer.from(CONFIG).toString('base64') });
      return;
    }
    const cors = [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: 'GET, POST' }];
    if (request.method === 'OPTIONS') { send('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: cors }); return; }
    if (request.method === 'GET' && request.url.includes('/rest/v1/plans')) {
      // The pricing cards read the plans the dashboard uses; Starter here costs 10 EUR to prove it.
      const plans = [{ id: 'starter', price_cents: 1000, service_limit: 3, storage_limit_mb: 250, memory_mb: 512, database_limit: 1, custom_domains: true }];
      send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [...cors, { name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(plans)).toString('base64') });
      return;
    }
    posts.push({ url: request.url, headers: request.headers, body: request.postData });
    if (nextStatus === 0) { send('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' }); return; }
    send('Fetch.fulfillRequest', { requestId, responseCode: nextStatus, responseHeaders: cors, body: '' });
  }
  if (m.method === 'Runtime.exceptionThrown') problems.push(`exception: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`);
});
await send('Runtime.enable'); await send('Page.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*apps/dashboard/config.js*' }, { urlPattern: 'https://test.supabase.co/*' }] });
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

try {
  await send('Page.navigate', { url: base });
  await waitFor(`document.querySelector('#novidades')`, 'page');
  await sleep(1200);
  await ev(`document.querySelector('#recursos .card--open .dg')?.scrollIntoView({ block: 'center' }); true`);
  await waitFor(`!!document.querySelector('#recursos .card--open .panel > .loop-pause')`, 'private-network diagram animation');
  check('private-network diagram animates while visible', await ev(`!document.querySelector('#recursos .card--open .dg').classList.contains('is-still')`));
  check('nav has the Entrar link to the dashboard', await ev(`[...document.querySelectorAll('.nav__actions a.nav__link')].some((a) => a.textContent.trim() === 'Entrar' && a.getAttribute('href') === 'apps/dashboard/auth.html')`));
  check('nav links to the English site', await ev(`document.querySelector('.nav__actions a[hreflang="en"]')?.getAttribute('href') === 'en/'`));
  check('footer links privacy and terms', await ev(`!!document.querySelector('.footer__legal a[href="privacidade.html"]') && !!document.querySelector('.footer__legal a[href="termos.html"]')`));
  await waitFor(`document.querySelector('[data-plan="starter"] [data-price]')?.textContent === '10'`, 'prices from the plans table');
  check('the pricing cards show the plans from the same table as the dashboard', /3 sites ou bases de dados a funcionar/.test(await ev(`document.querySelector('[data-plan="starter"] .price__list').textContent`)));
  // Invalid: nothing is sent.
  await submit();
  await sleep(500);
  check('an empty form sends nothing', posts.length === 0);
  // Valid: stored.
  await fill('#f-email', 'ana@test.dev');
  await submit();
  await waitFor(`document.querySelector('#novidades [data-form-status]').textContent.includes('Guardámos')`, 'success');
  check('valid request is posted to access_requests', posts.length === 1 && posts[0].url === 'https://test.supabase.co/rest/v1/access_requests');
  check('request sends the key as apikey, and no Bearer for a non-JWT key', posts[0].headers.apikey === 'test-anon-key' && !('Authorization' in posts[0].headers));
  check('request body is the email and the app', posts[0].body === JSON.stringify({ email: 'ana@test.dev', app: 'novidades' }));
  check('success message shown and form cleared', (await status()).startsWith('Guardámos o teu email') && (await ev(`document.querySelector('#f-email').value`)) === '');
  check('no navigation to mailto happened', (await ev('location.href')).startsWith(base));
  // Duplicate: friendly message.
  nextStatus = 409;
  await fill('#f-email', 'ana@test.dev');
  await submit();
  await waitFor(`document.querySelector('#novidades [data-form-status]').textContent.includes('já está na lista')`, 'duplicate');
  check('duplicate email gets its own message', true);
  // Network failure: input kept.
  nextStatus = 0;
  await fill('#f-email', 'bruno@test.dev');
  await submit();
  await waitFor(`document.querySelector('#novidades [data-form-status]').textContent.includes('Não foi possível')`, 'failure');
  check('failure keeps what was typed', (await ev(`document.querySelector('#f-email').value`)) === 'bruno@test.dev');
  check('button is usable again after a failure', !(await ev(`document.querySelector('#novidades button[type=submit]').disabled`)));
} catch (e) {
  steps.push(`FAIL aborted: ${e.message}`);
}
console.log(steps.join('\n'));
console.log(`\n${steps.filter((s) => s.startsWith('PASS')).length} passed, ${steps.filter((s) => s.startsWith('FAIL')).length} failed`);
console.log('PROBLEMS (' + problems.length + ')'); for (const p of problems) console.log(' - ' + p);
// In GitHub Actions, each failure also becomes an annotation, readable on the run page and through the API.
if (process.env.GITHUB_ACTIONS) for (const line of [...steps.filter((s) => s.startsWith('FAIL')), ...problems]) console.log(`::error title=Browser test::${line.split(String.fromCharCode(10)).join(' ')}`);
ws.close(); proc.kill(); server.close();
process.exit(steps.some((s) => s.startsWith('FAIL')) || problems.length ? 1 : 0);
