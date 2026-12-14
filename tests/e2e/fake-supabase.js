// In-memory stand-in for @supabase/supabase-js, used only by the headless UI test.
// It mimics the calls api.js makes; data lives in sessionStorage so it survives page loads.
const KEY = 'fake-supabase-db';
const load = () => JSON.parse(sessionStorage.getItem(KEY) || '{"users":[],"session":null,"profiles":[],"projects":[],"services":[],"deployments":[],"activity":[]}');
const save = (db) => sessionStorage.setItem(KEY, JSON.stringify(db));
const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const ok = (data, extra = {}) => ({ data, error: null, ...extra });
const err = (message, code) => ({ data: null, error: { message, code } });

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
  order(col, { ascending }) { this.orderBy = [col, ascending]; return this; }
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
      projects: db.projects.filter((p) => p.owner_id === me),
      services: db.services.filter((s) => myProjects.includes(s.project_id)),
      deployments: db.deployments.filter((d) => db.services.some((s) => s.id === d.service_id && myProjects.includes(s.project_id))),
      activity: db.activity.filter((a) => a.owner_id === me),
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
        if (this.table === 'projects') { db.services = db.services.filter((s) => s.project_id !== r.id); log(db, me, r.id, 'project', 'deleted', r.name); }
        if (this.table === 'services') log(db, me, r.project_id, 'service', 'deleted', r.name);
      }
      save(db); return ok(null);
    }
    let out = rows.map((r) => ({ ...r }));
    if (this.table === 'projects') out.forEach((p) => { p.services = db.services.filter((s) => s.project_id === p.id).map((s) => ({ ...s })); });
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
      async signInWithPassword({ email, password }) {
        const db = load(); const u = db.users.find((x) => x.email === email && x.password === password);
        if (!u) return err('Invalid login credentials', 'invalid_credentials');
        db.session = { user: { id: u.id, email } }; save(db); emit('SIGNED_IN', db.session); return ok({ session: db.session });
      },
      async signUp({ email, password, options }) {
        const db = load(); if (db.users.some((x) => x.email === email)) return err('User already registered', 'user_already_exists');
        const u = { id: uid(), email, password }; db.users.push(u);
        db.profiles.push({ id: u.id, display_name: options?.data?.display_name || email.split('@')[0], created_at: now() });
        db.session = { user: { id: u.id, email } }; save(db); return ok({ session: db.session, user: db.session.user });
      },
      async signOut() { const db = load(); db.session = null; save(db); emit('SIGNED_OUT', null); return { error: null }; },
      async resetPasswordForEmail() { return { error: null }; },
      async updateUser() { return ok({ user: load().session?.user }); },
      async getUser() { return ok({ user: load().session?.user ?? null }); },
    },
    from: (table) => new Query(table),
  };
}
