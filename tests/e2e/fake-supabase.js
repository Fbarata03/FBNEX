// In-memory stand-in for @supabase/supabase-js, used only by the headless UI test.
// It mimics the calls api.js makes; data lives in sessionStorage so it survives page loads.
const KEY = 'fake-supabase-db';
const load = () => JSON.parse(sessionStorage.getItem(KEY) || '{"users":[],"session":null,"profiles":[],"projects":[],"services":[],"deployments":[],"deployment_logs":[],"activity":[],"service_variables":[],"service_metrics":[],"domains":[],"database_backups":[],"external_database_connections":[],"support_requests":[]}');
const save = (db) => sessionStorage.setItem(KEY, JSON.stringify(db));
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const ok = (data, extra = {}) => ({ data, error: null, ...extra });
const err = (message, code) => ({ data: null, error: { message, code } });
const PLANS = [
  { id: 'free', name: 'No plan', price_cents: 0, service_limit: 0, storage_limit_mb: 25, memory_mb: 256, database_limit: 0, custom_domains: false, sort: 0 },
  { id: 'trial', name: 'Trial', price_cents: 0, service_limit: 3, storage_limit_mb: 250, memory_mb: 512, database_limit: 1, custom_domains: true, sort: 1 },
  { id: 'site', name: 'Site', price_cents: 400, service_limit: 1, storage_limit_mb: 100, memory_mb: 128, database_limit: 0, custom_domains: true, sort: 2 },
  { id: 'starter', name: 'Starter', price_cents: 900, service_limit: 3, storage_limit_mb: 250, memory_mb: 512, database_limit: 1, custom_domains: true, sort: 2 },
  { id: 'pro', name: 'Pro', price_cents: 1900, service_limit: 10, storage_limit_mb: 1000, memory_mb: 1024, database_limit: 3, custom_domains: true, sort: 3 },
  { id: 'business', name: 'Business', price_cents: 3900, service_limit: 25, storage_limit_mb: 3000, memory_mb: 2048, database_limit: 10, custom_domains: true, sort: 4 },
];

function log(db, owner, project, kind, action, subject) {
  db.activity.push({ id: db.activity.length + 1, owner_id: owner, project_id: project, kind, action, subject, created_at: now() });
}

class Query {
  constructor(table) { this.table = table; this.filters = []; this.op = 'select'; this.opts = {}; this.orderBy = null; this.max = null; this.mode = 'many'; }
  select(cols, opts = {}) { if (this.op === 'select') { this.cols = cols; this.opts = opts; } else { this.returning = true; } return this; }
  insert(row) { this.op = 'insert'; this.row = row; return this; }
  update(patch) { this.op = 'update'; this.patch = patch; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(col, val) { this.filters.push((r) => r[col] === val); return this; }
  in(col, vals) { this.filters.push((r) => vals.includes(r[col])); return this; }
  order(col, { ascending = true } = {}) { this.orderBy = [col, ascending]; return this; }
  limit(n) { this.max = n; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  then(resolve, reject) { try { resolve(this.run()); } catch (e) { reject(e); } }
  run() {
    const db = load();
    const me = db.session?.user.id;
    if (!me) return err('not signed in', '42501');
    const myProjects = db.projects.filter((p) => p.owner_id === me).map((p) => p.id);
    const visible = {
      profiles: db.profiles.filter((p) => p.id === me),
      plans: PLANS,
      projects: db.projects.filter((p) => p.owner_id === me),
      services: db.services.filter((s) => myProjects.includes(s.project_id)),
      deployments: db.deployments.filter((d) => db.services.some((s) => s.id === d.service_id && myProjects.includes(s.project_id))),
      activity: db.activity.filter((a) => a.owner_id === me),
      service_variables: (db.service_variables ?? []).filter((v) => db.services.some((s) => s.id === v.service_id && myProjects.includes(s.project_id))),
      service_metrics: (db.service_metrics ?? []).filter((m) => db.services.some((s) => s.id === m.service_id && myProjects.includes(s.project_id))),
      database_backups: (db.database_backups ?? []).filter((b) => db.services.some((s) => s.id === b.service_id && myProjects.includes(s.project_id))),
      domains: (db.domains ?? []).filter((d) => db.services.some((s) => s.id === d.service_id && myProjects.includes(s.project_id))),
      support_requests: (db.support_requests ?? []).filter((r) => r.owner_id === me),
      deployment_logs: (db.deployment_logs ?? []).filter((l) => db.deployments.some((d) => d.id === l.deployment_id && db.services.some((s) => s.id === d.service_id && myProjects.includes(s.project_id)))),
    }[this.table];
    if (this.op === 'insert') {
      if (this.table === 'projects') {
        if (db.projects.some((p) => p.owner_id === me && p.name === this.row.name)) return err('dup', '23505');
        const row = { id: uid(), owner_id: me, description: '', created_at: now(), updated_at: now(), ...this.row };
        db.projects.push(row); log(db, me, row.id, 'project', 'created', row.name); save(db);
        return ok(this.mode === 'single' ? { id: row.id } : [row]);
      }
      if (this.table === 'services') {
        if (!myProjects.includes(this.row.project_id)) return err('rls', '42501');
        if (!/^[a-z][a-z0-9-]{0,39}$/.test(this.row.name)) return err('check', '23514');
        if (db.services.some((s) => s.project_id === this.row.project_id && s.name === this.row.name)) return err('dup', '23505');
        const row = { id: uid(), status: 'not_deployed', created_at: now(), updated_at: now(), ...this.row };
        db.services.push(row); log(db, me, row.project_id, 'service', 'created', row.name); save(db);
        return ok(null);
      }
      const mine = (serviceId) => db.services.find((s) => s.id === serviceId && myProjects.includes(s.project_id));
      if (this.table === 'service_variables') {
        if (!mine(this.row.service_id)) return err('rls', '42501');
        if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(this.row.key)) return err('check', '23514');
        if (db.service_variables.some((v) => v.service_id === this.row.service_id && v.key === this.row.key)) return err('dup', '23505');
        db.service_variables.push({ id: uid(), managed: false, created_at: now(), ...this.row }); save(db); return ok(null);
      }
      if (this.table === 'domains') {
        if (mine(this.row.service_id)?.kind !== 'web') return err('rls', '42501');
        if (db.domains.some((d) => d.hostname === this.row.hostname)) return err('dup', '23505');
        db.domains.push({ id: uid(), status: 'pending', last_error: null, verified_at: null, verification_token: uid().replaceAll('-', ''), created_at: now(), ...this.row }); save(db); return ok(null);
      }
      if (this.table === 'support_requests') {
        if ((this.row.subject ?? '').trim().length < 3 || (this.row.message ?? '').trim().length < 10) return err('check', '23514');
        (db.support_requests ??= []).push({ id: uid(), owner_id: me, status: 'open', reply: null, created_at: now(), ...this.row }); save(db); return ok(null);
      }
      return err('permission denied', '42501');
    }
    const rows = visible.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') {
      for (const r of rows) {
        const target = db[this.table].find((x) => x.id === r.id);
        Object.assign(target, this.patch, { updated_at: now() });
        if (this.table === 'projects') log(db, me, r.id, 'project', 'updated', target.name);
      }
      save(db); return ok(null);
    }
    if (this.op === 'delete') {
      for (const r of rows) {
        db[this.table] = db[this.table].filter((x) => x.id !== r.id);
        if (this.table === 'projects') {
          db.services = db.services.filter((s) => s.project_id !== r.id);
          db.external_database_connections = (db.external_database_connections ?? []).filter((c) => c.project_id !== r.id);
          log(db, me, r.id, 'project', 'deleted', r.name);
        }
        if (this.table === 'services') log(db, me, r.project_id, 'service', 'deleted', r.name);
      }
      save(db); return ok(null);
    }
    let out = rows.map((r) => ({ ...r }));
    if (this.table === 'projects') out.forEach((p) => { p.services = db.services.filter((s) => s.project_id === p.id).map((s) => ({ ...s })); });
    if (this.table === 'deployments') out.forEach((d) => {
      const s = db.services.find((x) => x.id === d.service_id); const p = s && db.projects.find((x) => x.id === s.project_id);
      d.service = s ? { id: s.id, name: s.name, project: p ? { id: p.id, name: p.name } : null } : null;
    });
    if (this.table === 'domains') out.forEach((d) => {
      const s = db.services.find((x) => x.id === d.service_id); const p = s && db.projects.find((x) => x.id === s.project_id);
      d.service = s ? { id: s.id, name: s.name, project: p ? { id: p.id, name: p.name } : null } : null;
    });
    if (this.table === 'services') out.forEach((s) => { s.deployments = db.deployments.filter((d) => d.service_id === s.id).map((d) => ({ url: d.url, status: d.status })); });
    if (this.table === 'services') out.forEach((s) => { const p = db.projects.find((x) => x.id === s.project_id); s.project = p ? { id: p.id, name: p.name } : null; });
    if (this.orderBy) { const [c, asc] = this.orderBy; out.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1)); }
    if (this.max) out = out.slice(0, this.max);
    if (this.opts.head) return ok(null, { count: out.length });
    if (this.mode === 'single') return out.length === 1 ? ok(out[0]) : err('not found', 'PGRST116');
    if (this.mode === 'maybe') return ok(out[0] ?? null);
    return ok(out);
  }
}

export function createClient() {
  const listeners = [];
  const emit = (event, session) => listeners.forEach((l) => l(event, session));
  return {
    auth: {
      async getSession() { return ok({ session: load().session }); },
      onAuthStateChange(cb) { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
      async signInWithOAuth({ provider, options }) { window.__oauth = { provider, redirectTo: options?.redirectTo }; return ok({}); },
      async signInWithPassword({ email, password }) {
        const db = load(); const u = db.users.find((x) => x.email === email && x.password === password);
        if (!u) return err('Invalid login credentials', 'invalid_credentials');
        db.session = { user: { id: u.id, email } }; save(db); emit('SIGNED_IN', db.session); return ok({ session: db.session });
      },
      async signUp({ email, password, options }) {
        const db = load(); if (db.users.some((x) => x.email === email)) return err('User already registered', 'user_already_exists');
        const u = { id: uid(), email, password }; db.users.push(u);
        db.profiles.push({ id: u.id, display_name: options?.data?.display_name || email.split('@')[0], created_at: now(), can_deploy: true, service_limit: 10, plan: 'trial', trial_ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString() });
        db.session = { user: { id: u.id, email } }; save(db); return ok({ session: db.session, user: db.session.user });
      },
      async signOut() { const db = load(); db.session = null; save(db); emit('SIGNED_OUT', null); return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; },
      async updateUser() { return ok({ user: load().session?.user }); },
      async getUser() { return ok({ user: load().session?.user ?? null }); },
    },
    from: (table) => new Query(table),
    // Edge Functions: billing answers as it does before Stripe is configured.
    functions: {
      async invoke(name, { body = {} } = {}) {
        if (name === 'external-databases') {
          const db = load();
          const me = db.session?.user.id;
          const failRequest = (message, status = 400) => ({
            data: null,
            error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify({ error: message }), { status }) },
          });
          if (body.action === 'list' && db.external_database_unavailable) {
            return failRequest('Could not complete the request. Try again.', 503);
          }
          if (body.action === 'list') {
            const projects = db.projects.filter((p) => p.owner_id === me);
            return ok({
              connections: (db.external_database_connections ?? [])
                .filter((c) => projects.some((p) => p.id === c.project_id))
                .map((c) => ({
                  id: c.id, name: c.name, project_id: c.project_id,
                  last_tested_at: c.last_tested_at, last_test_status: c.last_test_status,
                  created_at: c.created_at, updated_at: c.updated_at,
                  project_name: projects.find((p) => p.id === c.project_id)?.name ?? '',
                })),
            });
          }
          if (body.action === 'test') {
            const owned = (db.external_database_connections ?? []).some((c) => c.id === body.id && db.projects.some((p) => p.id === c.project_id && p.owner_id === me));
            if (body.id && !owned) return failRequest('Connection not found or you do not have access to it.', 404);
            if (body.connection_string && !body.connection_string.startsWith('postgresql://')) return failRequest('Use a valid PostgreSQL connection URL.');
            return ok({ ok: true });
          }
          if (body.action === 'create') {
            if (!db.projects.some((p) => p.id === body.project_id && p.owner_id === me)) return failRequest('Project not found or you do not have access to it.', 404);
            if ((db.external_database_connections ?? []).some((c) => c.project_id === body.project_id)) return failRequest('Each project can have one external PostgreSQL connection.', 409);
            db.external_database_connections ??= [];
            db.external_database_connections.push({
              id: uid(), name: body.name, project_id: body.project_id, owner_id: me,
              encrypted_connection_string: 'v1:test-ciphertext',
              last_tested_at: now(), last_test_status: 'passed', created_at: now(), updated_at: now(),
            });
            save(db);
            return ok({ ok: true });
          }
          if (body.action === 'update') {
            const record = (db.external_database_connections ?? []).find((c) => c.id === body.id && c.owner_id === me);
            if (!record) return failRequest('Connection not found or you do not have access to it.', 404);
            if ((db.external_database_connections ?? []).some((c) => c.project_id === body.project_id && c.id !== body.id)) return failRequest('Each project can have one external PostgreSQL connection.', 409);
            Object.assign(record, { name: body.name, project_id: body.project_id, updated_at: now() });
            if (body.connection_string) Object.assign(record, { last_tested_at: now(), last_test_status: 'passed' });
            save(db);
            return ok({ ok: true });
          }
          if (body.action === 'delete') {
            const before = (db.external_database_connections ?? []).length;
            db.external_database_connections = (db.external_database_connections ?? []).filter((c) => !(c.id === body.id && c.owner_id === me));
            if (db.external_database_connections.length === before) return failRequest('Connection not found or you do not have access to it.', 404);
            save(db);
            return ok({ ok: true });
          }
          return failRequest('Choose a valid database action.');
        }
        if (name === 'billing-summary') {
          return { data: { enabled: true, card: { brand: 'visa', last4: '4242', exp: '12/30' }, subscriptions: [{ name: 'Starter', status: 'active', amount: 9, currency: 'eur', renews_at: '2027-01-17T00:00:00Z', cancel_at_period_end: false }], invoices: [{ number: 'FBNEX-0001', date: '2026-12-17T00:00:00Z', total: 9, currency: 'eur', status: 'paid', pdf: 'https://example.test/invoice.pdf', url: null }] }, error: null };
        }
        if (name.startsWith('billing-')) {
          const body = { error: 'Payments are not switched on yet. Write to us on the Help page to choose a plan.' };
          return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: new Response(JSON.stringify(body), { status: 503 }) } };
        }
        return { data: null, error: { message: `No fake for ${name}` } };
      },
    },
    // Storage, reduced to the uploads the publish assistant makes.
    storage: {
      from: (bucket) => ({
        async upload(path, blob) {
          const db = load(); db.uploads = [...(db.uploads ?? []), { bucket, path, size: blob.size }]; save(db);
          return { data: { path }, error: null };
        },
        async createSignedUrl(path) { return { data: { signedUrl: `https://test.supabase.co/storage/v1/object/sign/${bucket}/${path}` }, error: null }; },
      }),
    },
    // The two functions users may call to ask the Cloud Engine for a deployment.
    async rpc(fn, args) {
      const db = load(); const me = db.session?.user.id;
      const mine = (serviceId) => db.services.find((s) => s.id === serviceId && db.projects.some((p) => p.id === s.project_id && p.owner_id === me));
      if (fn === 'request_deploy') {
        const service = mine(args.p_service);
        if (!service) return err('Service not found', '42501');
        if (!['web', 'worker', 'postgres', 'redis'].includes(service.kind)) return err('Cron jobs cannot be deployed yet', 'P0001');
        if (!db.profiles.find((p) => p.id === me)?.can_deploy) return err('Your account is waiting for deploy access. We review new accounts before they run code on FBNEX.', '42501');
        const id = uid();
        db.deployments.push({ id, service_id: service.id, status: 'queued', commit_sha: null, commit_message: 'Manual deployment', url: null, error: null, created_at: now() });
        if (service.status !== 'running') service.status = 'queued';
        save(db); return ok(id);
      }
      if (fn === 'my_plan_usage') {
        const profile = db.profiles.find((p) => p.id === me) ?? {};
        const running = db.services.filter((s) => db.projects.some((p) => p.id === s.project_id && p.owner_id === me) && ['queued', 'building', 'running'].includes(s.status)).length;
        return ok([{ running, databases: 0, service_limit: profile.service_limit ?? 3, database_limit: 3, over_limit_since: profile.over_limit_since ?? null }]);
      }
      if (fn === 'my_static_ip') return ok(db.profiles.find((p) => p.id === me)?.static_ip ? '51.170.51.10' : null);
      if (fn === 'admin_set_static_ip') {
        const target = db.profiles.find((p) => p.id === args.p_user); if (target) target.static_ip = args.p_on;
        save(db); return ok(null);
      }
      if (fn === 'my_storage') return ok([{ used_bytes: (db.uploads ?? []).reduce((n, u) => n + u.size, 0), limit_bytes: 100 * 1024 * 1024 }]);
      const isAdmin = db.profiles.find((p) => p.id === me)?.is_admin;
      if (fn === 'admin_accounts') {
        if (!isAdmin) return err('Administrators only', '42501');
        return ok(db.profiles.map((p) => ({ id: p.id, email: db.users.find((u) => u.id === p.id)?.email, display_name: p.display_name, created_at: p.created_at, can_deploy: p.can_deploy, is_admin: Boolean(p.is_admin), service_limit: p.service_limit, storage_limit_mb: p.storage_limit_mb ?? 100, projects: db.projects.filter((x) => x.owner_id === p.id).length, running: 0, plan: p.plan ?? 'trial', trial_ends_at: p.trial_ends_at ?? null, static_ip: Boolean(p.static_ip) })).sort((a, b) => Number(a.can_deploy) - Number(b.can_deploy)));
      }
      if (fn.startsWith('admin_') && !isAdmin) return err('Administrators only', '42501');
      const emailOf = (id) => db.users.find((u) => u.id === id)?.email;
      if (fn === 'admin_sites') {
        return ok(db.services.map((x) => { const p = db.projects.find((y) => y.id === x.project_id); return { id: x.id, name: x.name, kind: x.kind, status: x.status, slug: null, url: db.deployments.find((d) => d.service_id === x.id && d.status === 'live')?.url ?? null, project_id: p?.id, project_name: p?.name, email: emailOf(p?.owner_id), created_at: x.created_at }; }));
      }
      if (fn === 'admin_server_capacity') return ok([{ reserved_mb: 3072, capacity_mb: 24000, running: db.services.filter((s) => s.status === 'running').length }]);
      if (fn === 'admin_set_plan') {
        const plan = PLANS.find((x) => x.id === args.p_plan); const target = db.profiles.find((p) => p.id === args.p_user);
        if (!plan) return err('Unknown plan', '22023');
        if (target) Object.assign(target, { plan: plan.id, service_limit: plan.service_limit, storage_limit_mb: plan.storage_limit_mb });
        save(db); return ok(null);
      }
      if (fn === 'admin_remove_service') { db.services = db.services.filter((x) => x.id !== args.p_service); save(db); return ok(null); }
      if (fn === 'admin_set_limits') {
        const target = db.profiles.find((p) => p.id === args.p_user); if (target) Object.assign(target, { service_limit: args.p_services, storage_limit_mb: args.p_storage_mb });
        save(db); return ok(null);
      }
      if (fn === 'admin_support_requests') {
        return ok((db.support_requests ?? []).map((r) => ({ ...r, email: emailOf(r.owner_id), display_name: db.profiles.find((p) => p.id === r.owner_id)?.display_name, updated_at: r.created_at })).sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')));
      }
      if (fn === 'admin_answer_support') {
        const r = (db.support_requests ?? []).find((x) => x.id === args.p_request);
        if (r) { if (args.p_reply.trim()) { r.reply = args.p_reply.trim(); r.status = 'answered'; } if (args.p_close) r.status = 'closed'; }
        save(db); return ok(null);
      }
      if (fn === 'admin_set_deploy_access') {
        if (!isAdmin) return err('Administrators only', '42501');
        const target = db.profiles.find((p) => p.id === args.p_user); if (target) target.can_deploy = args.p_allowed;
        save(db); return ok(null);
      }
      if (fn === 'request_upload_deploy') {
        const service = mine(args.p_service);
        if (!service) return err('Service not found', '42501');
        if (!args.p_path.startsWith(`${service.id}/`)) return err('The upload does not belong to this site', '42501');
        const id = uid();
        db.deployments.push({ id, service_id: service.id, status: 'queued', commit_sha: null, commit_message: 'Uploaded files', source_path: args.p_path, url: null, error: null, created_at: now() });
        if (service.status !== 'running') service.status = 'queued';
        save(db); return ok(id);
      }
      if (fn === 'request_rollback') {
        const old = db.deployments.find((d) => d.id === args.p_deployment && mine(d.service_id));
        if (!old) return err('Deployment not found', '42501');
        const id = uid();
        db.deployments.push({ ...old, id, status: 'queued', rollback_of: old.id, commit_message: `Rollback to ${old.commit_sha.slice(0, 7)}`, created_at: now() });
        save(db); return ok(id);
      }
      return err(`unknown function ${fn}`, '42883');
    },
  };
}
