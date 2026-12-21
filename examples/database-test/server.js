// A tiny app to check that a PostgreSQL database (Neon, Supabase or the one FBNEX creates) works
// from FBNEX: it creates its table when it starts, then lets you add, list, change and delete notes.
// It reads DATABASE_URL and never prints it.
const http = require('node:http');
const { Pool } = require('pg');

const url = process.env.DATABASE_URL;
const pool = url ? new Pool({ connectionString: url, max: 3 }) : null;
const host = url ? new URL(url).hostname : null; // shown on the page: the host only, never the password

const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>FBNEX: teste da base de dados</title>
<style>body{font:16px system-ui;max-width:640px;margin:40px auto;padding:0 16px}code{background:#eee;padding:2px 5px;border-radius:4px}li{margin:6px 0}</style>
<h1>Teste da base de dados</h1>${body}`;
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function migrate() {
  // Migrations run when the app starts, not during the build (builds do not receive variables).
  await pool.query('create table if not exists notes (id serial primary key, text text not null, created_at timestamptz not null default now())');
}

async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const send = (code, html) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); };
  if (u.pathname === '/health') return send(200, 'ok');
  if (!pool) return send(500, page('<p>❌ Falta a variável <code>DATABASE_URL</code>. Junta-a em Variáveis e publica de novo.</p>'));
  try {
    const id = Number(u.searchParams.get('id'));
    const text = (u.searchParams.get('text') ?? '').slice(0, 200);
    if (u.pathname === '/add' && text) await pool.query('insert into notes (text) values ($1)', [text]);
    if (u.pathname === '/update' && id && text) await pool.query('update notes set text = $1 where id = $2', [text, id]);
    if (u.pathname === '/delete' && id) await pool.query('delete from notes where id = $1', [id]);
    if (u.pathname !== '/') { res.writeHead(303, { Location: '/' }); return res.end(); }
    const { rows } = await pool.query('select id, text, created_at from notes order by id');
    const [{ version }] = (await pool.query('select version()')).rows;
    send(200, page(`<p>✅ Ligado a <code>${escape(host)}</code></p><p class="muted">${escape(version.split(',')[0])}</p>
<form action="/add"><input name="text" placeholder="Nova nota" required> <button>Criar</button></form>
<ul>${rows.map((r) => `<li>#${r.id} ${escape(r.text)}
  <form action="/update" style="display:inline"><input type="hidden" name="id" value="${r.id}"><input name="text" placeholder="Novo texto" required> <button>Alterar</button></form>
  <a href="/delete?id=${r.id}">Apagar</a></li>`).join('')}</ul>
<p>${rows.length} nota(s) guardada(s).</p>`));
  } catch (error) {
    // The driver's message names the problem (wrong password, host not found) without the URL.
    console.error('database error:', error.code ?? '', error.message);
    send(500, page(`<p>❌ A base de dados recusou: <code>${escape(error.message)}</code></p>`));
  }
}

const port = Number(process.env.PORT) || 8080;
(pool ? migrate() : Promise.resolve())
  .catch((error) => console.error('could not prepare the table:', error.message))
  .finally(() => http.createServer((req, res) => handle(req, res)).listen(port, () => console.log(`listening on ${port}`)));
