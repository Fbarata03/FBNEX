// Creates the FBNEX GitHub App from a manifest and stores its credentials as Supabase secrets.
//
//   npx supabase login            (once, in your own terminal)
//   node infra/scripts/create-github-app.mjs
//
// A local page opens; one click on GitHub creates the App. GitHub then returns the App id, slug,
// private key and webhook secret to this script, which passes them straight to
// `supabase secrets set` through a temporary file that is deleted at once. Nothing secret is
// printed, logged or written into the repository.
import { createServer } from 'node:http';
import { randomBytes, createPrivateKey } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'lcvhxiluuyaqangvpddj';
const FUNCTIONS = `https://${PROJECT_REF}.supabase.co/functions/v1`;
const DASHBOARD_URL = 'https://fbarata03.github.io/FBNEX/apps/dashboard/';
const PORT = 3999;
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function supabase(args, options = {}) {
  return execFileSync(npx, ['--yes', 'supabase', ...args], { encoding: 'utf8', shell: process.platform === 'win32', ...options });
}

try {
  supabase(['projects', 'list'], { stdio: 'pipe' });
} catch {
  console.error('Supabase CLI is not logged in. Run `npx supabase login` in your own terminal, then run this script again.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const manifest = {
  name: process.env.GITHUB_APP_NAME || 'FBNEX Deploy',
  url: 'https://fbarata03.github.io/FBNEX/',
  description: 'Deploy GitHub repositories with FBNEX.',
  public: true,
  redirect_url: `http://localhost:${PORT}/done`,
  callback_urls: [`${FUNCTIONS}/github-app-callback`],
  setup_url: `${FUNCTIONS}/github-app-callback`,
  setup_on_update: true,
  hook_attributes: { url: `${FUNCTIONS}/github-webhook`, active: true },
  default_permissions: { contents: 'read', metadata: 'read' },
  default_events: ['push'],
};

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (body) => `<!doctype html><meta charset="utf-8"><title>FBNEX GitHub App</title>
<body style="font:16px system-ui;background:#0c0d0f;color:#f1f1ef;display:grid;place-items:center;min-height:90vh;margin:0">
<main style="max-width:32rem;padding:2rem">${body}</main>`;

async function convert(code) {
  const response = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: 'POST',
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!response.ok) throw new Error(`GitHub manifest conversion failed: ${response.status}`);
  return response.json();
}

function storeSecrets(app) {
  // PKCS#8 is what WebCrypto imports; the Edge Function also accepts PKCS#1.
  const pem = createPrivateKey(app.pem).export({ type: 'pkcs8', format: 'pem' }).toString();
  const dir = mkdtempSync(join(tmpdir(), 'fbnex-'));
  const file = join(dir, 'github-app.env');
  let stored = false;
  try {
    writeFileSync(file, [
      `GITHUB_APP_ID=${app.id}`,
      `GITHUB_APP_SLUG=${app.slug}`,
      `GITHUB_APP_PRIVATE_KEY="${pem.trim().replaceAll('\n', '\\n')}"`,
      `GITHUB_WEBHOOK_SECRET=${app.webhook_secret}`,
      `GITHUB_APP_DASHBOARD_URL=${DASHBOARD_URL}`,
      '',
    ].join('\n'), { mode: 0o600 });
    // --yes: the CLI refuses hosted changes from a non-interactive run without it.
    supabase(['secrets', 'set', '--env-file', file, '--project-ref', PROJECT_REF, '--yes'], { stdio: 'pipe' });
    stored = true;
  } catch (error) {
    // GitHub shows the private key only once: keep the file (outside the repository) so the
    // secrets can be set again by hand instead of creating a new App.
    throw new Error(`Storing the Supabase secrets failed; the credentials are kept in ${file}. ` +
      `Run: npx supabase secrets set --env-file "${file}" --project-ref ${PROJECT_REF} --yes, then delete that file.`, { cause: error });
  } finally {
    if (stored) rmSync(dir, { recursive: true, force: true });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (url.pathname === '/') {
    res.end(page(`<h1>Criar a GitHub App do FBNEX</h1>
<p>Abre o GitHub com a configuração pronta. Lá, carrega em <b>Create GitHub App</b>.</p>
<form method="post" action="https://github.com/settings/apps/new?state=${state}">
<input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(manifest))}">
<button style="font:inherit;padding:.8rem 1.4rem;background:#5fd0d1;color:#0c0d0f;border:0;border-radius:6px;cursor:pointer">Continuar para o GitHub</button>
</form>`));
    return;
  }
  if (url.pathname === '/done') {
    if (url.searchParams.get('state') !== state || !url.searchParams.get('code')) {
      res.statusCode = 400;
      res.end(page('<h1>Pedido inválido</h1><p>Volta a correr o script.</p>'));
      return;
    }
    try {
      const app = await convert(url.searchParams.get('code'));
      storeSecrets(app);
      res.end(page(`<h1>Pronto</h1><p>A GitHub App <b>${escapeHtml(app.slug)}</b> foi criada e as chaves foram guardadas no Supabase. Podes fechar esta página.</p>`));
      console.log(`GitHub App created: ${app.html_url} (id ${app.id}, slug ${app.slug}). Secrets stored in Supabase project ${PROJECT_REF}.`);
    } catch (error) {
      res.statusCode = 500;
      res.end(page(`<h1>Falhou</h1><p>${escapeHtml(error.message)}</p>`));
      console.error(error.message);
      process.exitCode = 1;
    }
    server.close();
    return;
  }
  res.statusCode = 404;
  res.end(page('<h1>Não encontrado</h1>'));
});

server.listen(PORT, '127.0.0.1', () => {
  const address = `http://localhost:${PORT}/`;
  console.log(`Open ${address} if the browser does not open by itself.`);
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore' });
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [address], { detached: true, stdio: 'ignore' });
});
