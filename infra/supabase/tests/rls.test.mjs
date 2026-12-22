// Row level security tests for the FBNEX schema.
// Runs every migration in infra/supabase/migrations on PGlite (Postgres in WebAssembly) after a stub
// of the parts of Supabase the schema relies on: the auth schema, auth.uid() and the API roles.
// Run: npm run test:db
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');

// The parts of a Supabase database the migration depends on.
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  -- The claims of the caller's token; an app connected through the OAuth server adds client_id.
  create function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_strip_nulls(jsonb_build_object(
      'sub', nullif(current_setting('request.jwt.claim.sub', true), ''),
      'client_id', nullif(current_setting('request.jwt.claim.client_id', true), '')))
  $$;
  -- Supabase Storage, reduced to what the backups migration uses.
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, metadata jsonb);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select on storage.objects, storage.buckets to anon, authenticated;
  grant insert on storage.objects to authenticated;
  grant all on storage.objects, storage.buckets to service_role;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role;
  -- Supabase grants table rights to the API roles by default and relies on RLS.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
  }
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values
    ('${USER_A}', 'a@test.dev', '{"display_name": "Ana"}'),
    ('${USER_B}', 'b@test.dev', '{}')`);
  // The two main test accounts start on the old card-less trial, so the older tests keep their limits.
  await db.exec(`update public.profiles set trial_ends_at = now() + interval '7 days'; select public.apply_plan(id, 'trial') from public.profiles;`);
  return db;
}

/** Runs `fn` as an API role, optionally signed in as `userId`, then returns to the superuser. */
async function as(db, role, userId, fn, clientId = '') {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId ?? ''}'; set request.jwt.claim.client_id = '${clientId}'; set role ${role};`);
  try { return await fn(); } finally { await db.exec(`reset role; set request.jwt.claim.client_id = '';`); }
}
const asUser = (db, userId, fn) => as(db, 'authenticated', userId, fn);
// The same user through an app connected with OAuth (Claude, ChatGPT through the FBNEX MCP).
const asApp = (db, userId, fn) => as(db, 'authenticated', userId, fn, '9a8b7c6d-5e4f-4a2b-8c0d-9e8f7a6b5c4d');
const rows = async (db, sql) => (await db.query(sql)).rows;

const db = await setup();
let projectA;
let serviceA;

test('a profile is created for each new user', async () => {
  const profiles = await rows(db, 'select display_name from public.profiles order by display_name');
  assert.deepEqual(profiles.map((p) => p.display_name), ['Ana', 'b']);
});

test('a user reads only their own profile and can rename it', async () => {
  const seen = await asUser(db, USER_A, () => rows(db, 'select display_name from public.profiles'));
  assert.deepEqual(seen, [{ display_name: 'Ana' }]);
  await asUser(db, USER_A, () => db.query("update public.profiles set display_name = 'Ana S'"));
  const updatedByB = await asUser(db, USER_B, () => db.query(`update public.profiles set display_name = 'x' where id = '${USER_A}'`));
  assert.equal(updatedByB.affectedRows, 0);
});

test('a user creates a project owned by them', async () => {
  const [project] = await asUser(db, USER_A, () => rows(db, "insert into public.projects (name, description) values ('shop', 'Online shop') returning id, owner_id"));
  assert.equal(project.owner_id, USER_A);
  projectA = project.id;
});

test('a user cannot create a project for someone else', async () => {
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into public.projects (owner_id, name) values ('${USER_A}', 'sneaky')`)), /row-level security/);
});

test('another user cannot see, change or delete the project', async () => {
  assert.equal((await asUser(db, USER_B, () => rows(db, 'select id from public.projects'))).length, 0);
  const upd = await asUser(db, USER_B, () => db.query(`update public.projects set name = 'hacked' where id = '${projectA}'`));
  assert.equal(upd.affectedRows, 0);
  const del = await asUser(db, USER_B, () => db.query(`delete from public.projects where id = '${projectA}'`));
  assert.equal(del.affectedRows, 0);
});

test('ownership of a project cannot be changed', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query(`update public.projects set owner_id = '${USER_B}' where id = '${projectA}'`)), /permission denied/);
});

test('a user adds a service to their project and it starts as not_deployed', async () => {
  const [service] = await asUser(db, USER_A, () => rows(db, `insert into public.services (project_id, name, kind, repository) values ('${projectA}', 'web', 'web', 'acme/shop') returning id, status`));
  assert.equal(service.status, 'not_deployed');
  serviceA = service.id;
});

test('a user cannot create a service that claims to be running', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.services (project_id, name, kind, status) values ('${projectA}', 'api', 'web', 'running')`)), /row-level security/);
});

test('a user cannot change the status of a service', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query(`update public.services set status = 'running' where id = '${serviceA}'`)), /permission denied/);
});

test('another user cannot add services to the project or see them', async () => {
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into public.services (project_id, name, kind) values ('${projectA}', 'evil', 'web')`)), /row-level security/);
  assert.equal((await asUser(db, USER_B, () => rows(db, 'select id from public.services'))).length, 0);
});

test('input is validated by the database', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.services (project_id, name, kind) values ('${projectA}', 'Bad Name', 'web')`)), /check constraint/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.services (project_id, name, kind) values ('${projectA}', 'x', 'mainframe')`)), /check constraint/);
  await assert.rejects(asUser(db, USER_A, () => db.query("insert into public.projects (name) values ('   ')")), /check constraint/);
});

test('users cannot create deployments; the service role can', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.deployments (service_id) values ('${serviceA}')`)), /permission denied/);
  await as(db, 'service_role', null, () => db.query(`insert into public.deployments (service_id, status, commit_sha) values ('${serviceA}', 'queued', 'abc1234')`));
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select status from public.deployments'))).length, 1);
  assert.equal((await asUser(db, USER_B, () => rows(db, 'select status from public.deployments'))).length, 0);
});

test('visitors who are not signed in can read nothing', async () => {
  for (const table of ['profiles', 'projects', 'services', 'deployments', 'activity']) {
    await assert.rejects(as(db, 'anon', null, () => db.query(`select * from public.${table}`)), /permission denied/, table);
  }
});

test('the activity feed records real changes and is private and read-only', async () => {
  await asUser(db, USER_A, () => db.query(`update public.projects set description = 'Shop and blog' where id = '${projectA}'`));
  const feed = await asUser(db, USER_A, () => rows(db, 'select kind, action, subject from public.activity order by id'));
  assert.deepEqual(feed, [
    { kind: 'project', action: 'created', subject: 'shop' },
    { kind: 'service', action: 'created', subject: 'web' },
    { kind: 'project', action: 'updated', subject: 'shop' },
  ]);
  assert.equal((await asUser(db, USER_B, () => rows(db, 'select id from public.activity'))).length, 0);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.activity (owner_id, kind, action, subject) values ('${USER_A}', 'system', 'created', 'fake')`)), /permission denied/);
});

test('a visitor can request early access but cannot read the requests', async () => {
  await as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('ana@test.dev', 'api em Node')"));
  await assert.rejects(as(db, 'anon', null, () => db.query('select * from public.access_requests')), /permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query('select * from public.access_requests')), /permission denied/);
  await assert.rejects(as(db, 'anon', null, () => db.query('delete from public.access_requests')), /permission denied/);
  assert.equal((await rows(db, 'select email from public.access_requests')).length, 1);
});

test('an email can request access once, and must look like an email', async () => {
  await assert.rejects(as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('ANA@test.dev', 'outra')")), /duplicate key/);
  await assert.rejects(as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('not-an-email', 'x')")), /check constraint/);
  await assert.rejects(as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('b@test.dev', '   ')")), /check constraint/);
});

test('deleting a project removes its services and logs one event', async () => {
  await asUser(db, USER_A, () => db.query(`delete from public.projects where id = '${projectA}'`));
  assert.equal((await rows(db, `select id from public.services where project_id = '${projectA}'`)).length, 0);
  const last = await asUser(db, USER_A, () => rows(db, 'select kind, action, subject from public.activity order by id desc limit 2'));
  assert.deepEqual(last[0], { kind: 'project', action: 'deleted', subject: 'shop' });
  assert.notEqual(last[1].action, 'deleted');
});

test('only the service role creates GitHub installations and repositories', async () => {
  await as(db, 'service_role', null, () => db.query(
    "insert into public.github_installations (installation_id, owner_id, account_login, account_type) values (1234, '11111111-1111-4111-8111-111111111111', 'acme', 'Organization')"
  ));
  await as(db, 'service_role', null, () => db.query(
    "insert into public.github_repositories (repo_id, installation_id, owner_id, full_name, default_branch, private) values (5678, 1234, '11111111-1111-4111-8111-111111111111', 'acme/shop', 'main', false)"
  ));
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select repo_id from public.github_repositories'))).length, 1);
  assert.equal((await asUser(db, USER_B, () => rows(db, 'select repo_id from public.github_repositories'))).length, 0);
  await assert.rejects(
    asUser(db, USER_A, () => db.query("insert into public.github_installations (installation_id, owner_id, account_login, account_type) values (9999, '11111111-1111-4111-8111-111111111111', 'evil', 'User')")),
    /permission denied/
  );
});

test('a user can select a GitHub repository only in their own project', async () => {
  const [project] = await asUser(db, USER_A, () => rows(db, "insert into public.projects (name, description) values ('github-shop', 'GitHub project') returning id"));
  const selected = await asUser(db, USER_A, () => db.query(
    `update public.github_repositories set project_id = '${project.id}', selected = true where repo_id = 5678`
  ));
  assert.equal(selected.affectedRows, 1);
  const byB = await asUser(db, USER_B, () => db.query(`update public.github_repositories set project_id = '${project.id}', selected = true where repo_id = 5678`));
  assert.equal(byB.affectedRows, 0);
  const [otherProject] = await asUser(db, USER_B, () => rows(db, "insert into public.projects (name) values ('other') returning id"));
  await assert.rejects(
    asUser(db, USER_A, () => db.query(`update public.github_repositories set project_id = '${otherProject.id}' where repo_id = 5678`)),
    /row-level security/
  );
});

test('removing a project with a selected GitHub repository releases the repository', async () => {
  const [project] = await asUser(db, USER_A, () => rows(db, "insert into public.projects (name) values ('to-remove') returning id"));
  await asUser(db, USER_A, () => db.query(`update public.github_repositories set project_id = '${project.id}', selected = true where repo_id = 5678`));
  const removed = await asUser(db, USER_A, () => db.query(`delete from public.projects where id = '${project.id}'`));
  assert.equal(removed.affectedRows, 1);
  const [repo] = await as(db, 'service_role', null, () => rows(db, 'select project_id, selected from public.github_repositories where repo_id = 5678'));
  assert.deepEqual(repo, { project_id: null, selected: false });
});

test('a selected GitHub repository cannot have no project', async () => {
  await assert.rejects(
    as(db, 'service_role', null, () => db.query(
      "update public.github_repositories set selected = true, project_id = null where repo_id = 5678"
    )),
    /github_repositories_selected_project_check/
  );
});

/* ---------------------------------------------------------------- Cloud Engine */

test('a user asks for a deployment of their service, never of another user', async () => {
  await rows(db, `update public.profiles set can_deploy = true, service_limit = 10 where id = '${USER_A}'`);
  const [project] = await asUser(db, USER_A, () => rows(db, "insert into public.projects (name) values ('engine') returning id"));
  const [service] = await asUser(db, USER_A, () => rows(db, `insert into public.services (project_id, name, kind, repository) values ('${project.id}', 'api', 'web', 'acme/api') returning id`));
  const [{ request_deploy: id }] = await asUser(db, USER_A, () => rows(db, `select public.request_deploy('${service.id}')`));
  const [deployment] = await rows(db, `select status, created_by from public.deployments where id = '${id}'`);
  assert.deepEqual(deployment, { status: 'queued', created_by: USER_A });
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_deploy('${service.id}')`)), /Service not found/);
  await assert.rejects(as(db, 'anon', null, () => db.query(`select public.request_deploy('${service.id}')`)), /permission denied/);
  const [cron] = await asUser(db, USER_A, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'nightly', 'cron') returning id`));
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.request_deploy('${cron.id}')`)), /Cron jobs cannot be deployed yet/);
});

test('only the service role claims deployments, newest first, cancelling older queued ones', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query('select * from public.claim_next_deployment()')), /permission denied/);
  const [service] = await rows(db, "select id from public.services where name = 'api'");
  await rows(db, `insert into public.deployments (service_id, commit_sha) values ('${service.id}', 'aaaaaaa')`);
  const claimed = await as(db, 'service_role', null, () => rows(db, 'select id, status, commit_sha from public.claim_next_deployment()'));
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].status, 'building');
  assert.equal(claimed[0].commit_sha, 'aaaaaaa');
  const states = await rows(db, `select status, count(*)::int n from public.deployments where service_id = '${service.id}' group by status order by status`);
  assert.deepEqual(states, [{ status: 'building', n: 1 }, { status: 'cancelled', n: 1 }]);
  const none = await as(db, 'service_role', null, () => rows(db, 'select * from public.claim_next_deployment()'));
  assert.equal(none.length, 0);
});

test('deployment logs are written by the engine and read only by the owner', async () => {
  const [d] = await rows(db, "select id from public.deployments where status = 'building'");
  await as(db, 'service_role', null, () => db.query(`insert into public.deployment_logs (deployment_id, stream, line) values ('${d.id}', 'build', 'Step 1/4')`));
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.deployment_logs (deployment_id, stream, line) values ('${d.id}', 'build', 'fake')`)), /permission denied/);
  assert.deepEqual(await asUser(db, USER_A, () => rows(db, 'select line from public.deployment_logs')), [{ line: 'Step 1/4' }]);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, 'select line from public.deployment_logs')), []);
  await assert.rejects(as(db, 'anon', null, () => db.query('select * from public.deployment_logs')), /permission denied/);
});

test('a rollback redeploys the commit of a deployment that went live', async () => {
  const [d] = await rows(db, "select id from public.deployments where status = 'building'");
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.request_rollback('${d.id}')`)), /went live/);
  await rows(db, `update public.deployments set status = 'superseded' where id = '${d.id}'`);
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_rollback('${d.id}')`)), /Deployment not found/);
  const [{ request_rollback: id }] = await asUser(db, USER_A, () => rows(db, `select public.request_rollback('${d.id}')`));
  const [rollback] = await rows(db, `select status, commit_sha, rollback_of, commit_message from public.deployments where id = '${id}'`);
  assert.equal(rollback.status, 'queued');
  assert.equal(rollback.commit_sha, 'aaaaaaa');
  assert.equal(rollback.rollback_of, d.id);
  assert.match(rollback.commit_message, /^Rollback to aaaaaaa/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`update public.deployments set status = 'live' where id = '${id}'`)), /permission denied/);
});

/* ---------------------------------------------------------------- engine runtime */

test('a database service can be provisioned by its owner', async () => {
  const [project] = await rows(db, "select id from public.projects where name = 'engine'");
  const [pg] = await asUser(db, USER_A, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'db', 'postgres') returning id`));
  const [{ request_deploy: id }] = await asUser(db, USER_A, () => rows(db, `select public.request_deploy('${pg.id}')`));
  const [d] = await rows(db, `select commit_message from public.deployments where id = '${id}'`);
  assert.equal(d.commit_message, 'Provision database');
});

test('owners manage their variables; managed ones belong to the engine', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  await asUser(db, USER_A, () => db.query(`insert into public.service_variables (service_id, key, value) values ('${api.id}', 'API_TOKEN', 'one')`));
  await asUser(db, USER_A, () => db.query(`update public.service_variables set value = 'two' where key = 'API_TOKEN'`));
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.service_variables (service_id, key, value) values ('${api.id}', 'port', 'x')`)), /check constraint/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.service_variables (service_id, key, value, managed) values ('${api.id}', 'FAKE_URL', 'x', true)`)), /row-level security/);
  await as(db, 'service_role', null, () => db.query(`insert into public.service_variables (service_id, key, value, managed) values ('${api.id}', 'DATABASE_URL', 'postgres://x', true)`));
  const changed = await asUser(db, USER_A, () => db.query(`update public.service_variables set value = 'hijack' where key = 'DATABASE_URL'`));
  assert.equal(changed.affectedRows, 0);
  const deleted = await asUser(db, USER_A, () => db.query(`delete from public.service_variables where key = 'DATABASE_URL'`));
  assert.equal(deleted.affectedRows, 0);
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select key from public.service_variables order by key'))).length, 2);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, 'select key from public.service_variables')), []);
  await assert.rejects(as(db, 'anon', null, () => db.query('select * from public.service_variables')), /permission denied/);
});

test('metrics are written by the engine and read only by the owner', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.service_metrics (service_id, cpu_percent, memory_bytes) values ('${api.id}', 1, 1)`)), /permission denied/);
  await as(db, 'service_role', null, () => db.query(`insert into public.service_metrics (service_id, cpu_percent, memory_bytes, memory_limit_bytes, restarts) values ('${api.id}', 12.5, 52428800, 536870912, 0)`));
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select cpu_percent from public.service_metrics'))).length, 1);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, 'select cpu_percent from public.service_metrics')), []);
});

test('owners add custom domains to web services; only the engine activates them', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  const [pg] = await rows(db, "select id from public.services where name = 'db' and kind = 'postgres'");
  await asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', 'shop.example.com')`));
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${pg.id}', 'db.example.com')`)), /row-level security/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname, status) values ('${api.id}', 'fast.example.com', 'active')`)), /row-level security|permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', 'Bad_Host')`)), /check constraint/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', 'x.1-2-3-4.sslip.io')`)), /check constraint/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', 'steal.example.com')`)), /row-level security/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`update public.domains set status = 'active'`)), /permission denied/);
  await as(db, 'service_role', null, () => db.query(`update public.domains set status = 'active', verified_at = now() where hostname = 'shop.example.com'`));
  assert.deepEqual(await asUser(db, USER_A, () => rows(db, 'select hostname, status from public.domains')), [{ hostname: 'shop.example.com', status: 'active' }]);
  const removed = await asUser(db, USER_A, () => db.query(`delete from public.domains where hostname = 'shop.example.com'`));
  assert.equal(removed.affectedRows, 1);
});

/* ---------------------------------------------------------------- backups */

test('database backups are private: the bucket, the files and the list', async () => {
  const [bucket] = await rows(db, "select public from storage.buckets where id = 'backups'");
  assert.equal(bucket.public, false);
  const [pg] = await rows(db, "select id from public.services where name = 'db' and kind = 'postgres'");
  const path = `${pg.id}/2026-12-16.sql.gz`;
  await as(db, 'service_role', null, () => db.query(`insert into public.database_backups (service_id, path, size_bytes) values ('${pg.id}', '${path}', 1234)`));
  await as(db, 'service_role', null, () => db.query(`insert into storage.objects (bucket_id, name) values ('backups', '${path}')`));
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select path from public.database_backups'))).length, 1);
  assert.equal((await asUser(db, USER_A, () => rows(db, "select name from storage.objects where bucket_id = 'backups'"))).length, 1);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, 'select path from public.database_backups')), []);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, "select name from storage.objects where bucket_id = 'backups'")), []);
  assert.deepEqual(await as(db, 'anon', null, () => rows(db, "select name from storage.objects")), []);
  await assert.rejects(as(db, 'anon', null, () => db.query('select * from public.database_backups')), /permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.database_backups (service_id, path, size_bytes) values ('${pg.id}', '${pg.id}/fake.gz', 1)`)), /permission denied/);
});

/* ---------------------------------------------------------------- launch safety */

test('an account whose access an administrator withdrew cannot run code, and cannot give it back to itself', async () => {
  await rows(db, `update public.profiles set can_deploy = false where id = '${USER_B}'`);
  const [project] = await asUser(db, USER_B, () => rows(db, "insert into public.projects (name) values ('mine') returning id"));
  const [service] = await asUser(db, USER_B, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'web', 'web') returning id`));
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_deploy('${service.id}')`)), /Publishing is paused for your account/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`update public.profiles set can_deploy = true where id = '${USER_B}'`)), /permission denied/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`update public.profiles set service_limit = 100 where id = '${USER_B}'`)), /permission denied/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.check_deploy_allowed('${USER_B}', '${service.id}')`)), /permission denied/);
});

test('an approved account runs at most its service limit at once', async () => {
  await rows(db, `update public.profiles set can_deploy = true, service_limit = 1 where id = '${USER_B}'`);
  const [project] = await rows(db, "select id from public.projects where name = 'mine'");
  const [first] = await rows(db, "select id from public.services where project_id = '" + project.id + "'");
  await asUser(db, USER_B, () => db.query(`select public.request_deploy('${first.id}')`));
  const [second] = await asUser(db, USER_B, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'api', 'web') returning id`));
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_deploy('${second.id}')`)), /runs 1 sites or databases at once/);
  await asUser(db, USER_B, () => db.query(`select public.request_deploy('${first.id}')`)); // redeploying the same service is fine
});

test('every domain gets a secret verification token', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api' and project_id in (select id from public.projects where name = 'engine')");
  await asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', 'proof.example.com')`));
  const [d] = await asUser(db, USER_A, () => rows(db, "select verification_token from public.domains where hostname = 'proof.example.com'"));
  assert.match(d.verification_token, /^[0-9a-f]{32}$/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname, verification_token) values ('${api.id}', 'chosen.example.com', '${'0'.repeat(32)}')`)), /permission denied|row-level security/);
});

test('a site can be published from uploaded files, by its owner only', async () => {
  const [web] = await rows(db, `select s.id from public.services s join public.projects p on p.id = s.project_id where p.owner_id = '${USER_A}' and s.kind = 'web' limit 1`);
  const [pg] = await rows(db, `select s.id from public.services s join public.projects p on p.id = s.project_id where p.owner_id = '${USER_A}' and s.kind = 'postgres' limit 1`);
  const path = `${web.id}/site-1.zip`;
  await asUser(db, USER_A, () => db.query(`insert into storage.objects (bucket_id, name) values ('uploads', '${path}')`));
  await assert.rejects(asUser(db, USER_A, () => db.query(`insert into storage.objects (bucket_id, name) values ('uploads', '${pg.id}/db.zip')`)), /row-level security/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into storage.objects (bucket_id, name) values ('uploads', '${web.id}/evil.zip')`)), /row-level security/);
  assert.deepEqual(await asUser(db, USER_B, () => rows(db, "select name from storage.objects where bucket_id = 'uploads'")), []);
  const [{ request_upload_deploy: id }] = await asUser(db, USER_A, () => rows(db, `select public.request_upload_deploy('${web.id}', '${path}')`));
  const [d] = await rows(db, `select status, source_path, commit_message from public.deployments where id = '${id}'`);
  assert.deepEqual(d, { status: 'queued', source_path: path, commit_message: 'Uploaded files' });
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.request_upload_deploy('${web.id}', '${pg.id}/other.zip')`)), /does not belong to this site/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_upload_deploy('${web.id}', '${path}')`)), /Service not found/);
});

test('only administrators list accounts and grant deploy access', async () => {
  await assert.rejects(asUser(db, USER_B, () => db.query('select * from public.admin_accounts()')), /Administrators only/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.admin_set_deploy_access('${USER_B}', true)`)), /Administrators only/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`update public.profiles set is_admin = true where id = '${USER_B}'`)), /permission denied/);
  await rows(db, `update public.profiles set is_admin = true where id = '${USER_A}'`);
  await rows(db, `update public.profiles set can_deploy = false where id = '${USER_B}'`);
  const accounts = await asUser(db, USER_A, () => rows(db, 'select id, email, can_deploy from public.admin_accounts()'));
  assert.ok(accounts.some((a) => a.id === USER_B && a.email === 'b@test.dev' && a.can_deploy === false));
  await asUser(db, USER_A, () => db.query(`select public.admin_set_deploy_access('${USER_B}', true)`));
  const [b] = await rows(db, `select can_deploy from public.profiles where id = '${USER_B}'`);
  assert.equal(b.can_deploy, true);
  await assert.rejects(as(db, 'anon', null, () => db.query('select * from public.admin_accounts()')), /permission denied/);
});

test('administrators see every site, set limits and remove a site; nobody else can', async () => {
  for (const sql of ['select * from public.admin_sites()', `select public.admin_set_limits('${USER_B}', 50, 5000)`, 'select * from public.admin_support_requests()']) {
    await assert.rejects(asUser(db, USER_B, () => db.query(sql)), /Administrators only/, sql);
  }
  const sites = await asUser(db, USER_A, () => rows(db, 'select id, email from public.admin_sites()'));
  assert.ok(sites.some((s) => s.email === 'b@test.dev') || sites.some((s) => s.email === 'a@test.dev'));
  await asUser(db, USER_A, () => db.query(`select public.admin_set_limits('${USER_B}', 7, 300)`));
  const [b] = await rows(db, `select service_limit, storage_limit_mb from public.profiles where id = '${USER_B}'`);
  assert.deepEqual(b, { service_limit: 7, storage_limit_mb: 300 });
  const [project] = await asUser(db, USER_B, () => rows(db, "insert into public.projects (name) values ('b-site') returning id"));
  const [svc] = await asUser(db, USER_B, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'b-web', 'web') returning id`));
  await asUser(db, USER_A, () => db.query(`select public.admin_remove_service('${svc.id}')`));
  const [{ n }] = await rows(db, `select count(*)::int n from public.services where id = '${svc.id}'`);
  assert.equal(n, 0);
});

test('support: people ask for help and read only their own; administrators answer and close', async () => {
  const [req] = await asUser(db, USER_B, () => rows(db, "insert into public.support_requests (subject, message) values ('Site em baixo', 'O meu site não abre desde hoje.') returning id, status"));
  assert.equal(req.status, 'open');
  assert.equal((await asUser(db, USER_A, () => rows(db, 'select id from public.support_requests'))).length, 0);
  await assert.rejects(
    asUser(db, USER_B, () => db.query(`update public.support_requests set status = 'closed' where id = '${req.id}'`)),
    /permission denied/
  );
  await assert.rejects(
    asUser(db, USER_B, () => db.query(`insert into public.support_requests (owner_id, subject, message) values ('${USER_A}', 'Fake', 'Pretending to be A here.')`)),
    /permission denied/
  );
  const all = await asUser(db, USER_A, () => rows(db, 'select id, email, status from public.admin_support_requests()'));
  assert.ok(all.some((r) => r.id === req.id && r.email === 'b@test.dev' && r.status === 'open'));
  await asUser(db, USER_A, () => db.query(`select public.admin_answer_support('${req.id}', 'Já está a funcionar.', false)`));
  const [answered] = await asUser(db, USER_B, () => rows(db, `select status, reply from public.support_requests where id = '${req.id}'`));
  assert.deepEqual(answered, { status: 'answered', reply: 'Já está a funcionar.' });
  await asUser(db, USER_A, () => db.query(`select public.admin_answer_support('${req.id}', '', true)`));
  const [closed] = await asUser(db, USER_B, () => rows(db, `select status, reply from public.support_requests where id = '${req.id}'`));
  assert.deepEqual(closed, { status: 'closed', reply: 'Já está a funcionar.' });
});

test('uploads count against a storage quota per account', async () => {
  await rows(db, `update public.profiles set storage_limit_mb = 100 where id = '${USER_A}'`);
  const [web] = await rows(db, `select s.id from public.services s join public.projects p on p.id = s.project_id where p.owner_id = '${USER_A}' and s.kind = 'web' limit 1`);
  const [{ used_bytes: before }] = await asUser(db, USER_A, () => rows(db, 'select used_bytes, limit_bytes from public.my_storage()'));
  await rows(db, `insert into storage.objects (bucket_id, name, metadata) values ('uploads', '${web.id}/big.zip', '{"size": 209715200}')`);
  const [usage] = await asUser(db, USER_A, () => rows(db, 'select used_bytes, limit_bytes from public.my_storage()'));
  assert.equal(Number(usage.used_bytes) - Number(before), 209715200);
  assert.equal(Number(usage.limit_bytes), 100 * 1024 * 1024);
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.request_upload_deploy('${web.id}', '${web.id}/big.zip')`)), /use 200 MB of your 100 MB/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.upload_usage_bytes('${USER_A}')`)), /permission denied/);
  const [{ file_size_limit }] = await rows(db, "select file_size_limit from storage.buckets where id = 'uploads'");
  assert.equal(Number(file_size_limit), 52428800);
});

test('FBNEX names cannot be claimed as custom domains', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api' and project_id in (select id from public.projects where name = 'engine')");
  for (const host of ['shop.apps.fbnex.com', 'fbnex.com', 'x.1-2-3-4.sslip.io']) {
    await assert.rejects(asUser(db, USER_A, () => db.query(`insert into public.domains (service_id, hostname) values ('${api.id}', '${host}')`)), /check constraint/, host);
  }
});

test('public site names are unique, set by the engine, and never FBNEX-looking', async () => {
  const [web] = await rows(db, `select s.id from public.services s join public.projects p on p.id = s.project_id where p.owner_id = '${USER_A}' and s.kind = 'web' limit 1`);
  await assert.rejects(asUser(db, USER_A, () => db.query(`update public.services set slug = 'mine' where id = '${web.id}'`)), /permission denied/);
  await as(db, 'service_role', null, () => db.query(`update public.services set slug = 'baramoney' where id = '${web.id}'`));
  const [other] = await rows(db, `select s.id from public.services s where s.id <> '${web.id}' limit 1`);
  await assert.rejects(as(db, 'service_role', null, () => db.query(`update public.services set slug = 'baramoney' where id = '${other.id}'`)), /duplicate key/);
  for (const reserved of ['www', 'admin', 'login', 'status']) {
    await assert.rejects(as(db, 'service_role', null, () => db.query(`update public.services set slug = '${reserved}' where id = '${other.id}'`)), /check constraint/, reserved);
  }
});

test('plans: anyone reads the prices; new accounts have no plan until they choose one', async () => {
  const plans = await as(db, 'anon', null, () => rows(db, 'select id, price_cents from public.plans order by sort'));
  assert.deepEqual(plans.map((p) => `${p.id}:${p.price_cents}`), ['free:0', 'trial:0', 'site:400', 'starter:900', 'pro:1900', 'business:3900']);
  await assert.rejects(asUser(db, USER_A, () => db.query("update public.plans set price_cents = 0 where id = 'pro'")), /permission denied/);
  const C = '33333333-3333-4333-8333-333333333333';
  await rows(db, `insert into auth.users (id, email) values ('${C}', 'c@test.dev')`);
  const [p] = await rows(db, `select plan, service_limit, database_limit, custom_domains, trial_ends_at from public.profiles where id = '${C}'`);
  assert.deepEqual({ ...p }, { plan: 'free', service_limit: 0, database_limit: 0, custom_domains: false, trial_ends_at: null });
});

test('plans: users cannot change their own plan or limits; only the service role and administrators can', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query("update public.profiles set plan = 'business'")), /permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.apply_plan('${USER_A}', 'business')`)), /permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query(`select public.expire_trials()`)), /permission denied/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.admin_set_plan('${USER_A}', 'business')`)), /Administrators only/);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${USER_A}', 'starter')`));
  const [p] = await rows(db, `select plan, service_limit, database_limit, memory_mb from public.profiles where id = '${USER_A}'`);
  assert.deepEqual({ ...p }, { plan: 'starter', service_limit: 3, database_limit: 1, memory_mb: 512 });
});

test('plans: an ended trial moves to Free, which allows no database and no own domain', async () => {
  await rows(db, `update public.profiles set plan = 'trial', trial_ends_at = now() - interval '1 minute', can_deploy = true where id = '${USER_B}'`);
  const [{ expire_trials }] = await as(db, 'service_role', null, () => rows(db, 'select public.expire_trials()'));
  assert.equal(expire_trials, 1);
  const [p] = await rows(db, `select plan, service_limit, database_limit, custom_domains from public.profiles where id = '${USER_B}'`);
  assert.deepEqual({ ...p }, { plan: 'free', service_limit: 0, database_limit: 0, custom_domains: false });
  await rows(db, `update public.profiles set service_limit = 10 where id = '${USER_B}'`);
  const [project] = await rows(db, "select id from public.projects where name = 'mine'");
  const [pg] = await asUser(db, USER_B, () => rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'db', 'postgres') returning id`));
  await assert.rejects(asUser(db, USER_B, () => db.query(`select public.request_deploy('${pg.id}')`)), /Choose a plan on the Plans page to publish/);
  const [web] = await rows(db, `select id from public.services where project_id = '${project.id}' and kind = 'web' limit 1`);
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into public.domains (service_id, hostname) values ('${web.id}', 'my-free-site.pt')`)), /from the Starter plan/);
});

test('plans: paying approves the account; a smaller plan gives 7 days, then the newest extras stop', async () => {
  const D = '44444444-4444-4444-8444-444444444444';
  await rows(db, `insert into auth.users (id, email) values ('${D}', 'd@test.dev')`);
  assert.equal((await rows(db, `select can_deploy from public.profiles where id = '${D}'`))[0].can_deploy, true, 'no manual approval');
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${D}', 'starter')`));
  assert.equal((await rows(db, `select can_deploy from public.profiles where id = '${D}'`))[0].can_deploy, true, 'paying approves');
  const [project] = await rows(db, `insert into public.projects (owner_id, name) values ('${D}', 'agency') returning id`);
  for (const [i, name] of ['one', 'two', 'three'].entries()) {
    await rows(db, `insert into public.services (project_id, name, kind, status, created_at) values ('${project.id}', '${name}', 'web', 'running', now() - interval '${10 - i} days')`);
  }
  const [three] = await rows(db, `select id from public.services where project_id = '${project.id}' and name = 'three'`);
  await rows(db, `insert into public.deployments (service_id, status) values ('${three.id}', 'live')`);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${D}', 'free')`));
  await rows(db, `update public.profiles set service_limit = 1 where id = '${D}'`); // as if the smaller plan ran one
  const [usage] = await asUser(db, D, () => rows(db, 'select running, service_limit, over_limit_since is not null as warned from public.my_plan_usage()'));
  assert.deepEqual({ ...usage }, { running: 3, service_limit: 1, warned: true });
  assert.equal((await as(db, 'service_role', null, () => rows(db, 'select * from public.enforce_plan_limits()'))).length, 0, 'nothing stops during the grace period');
  await rows(db, `update public.profiles set over_limit_since = now() - interval '8 days' where id = '${D}'`);
  const stopped = await as(db, 'service_role', null, () => rows(db, 'select service_id from public.enforce_plan_limits()'));
  const names = (await rows(db, `select name from public.services where id in (${stopped.map((x) => `'${x.service_id}'`).join(',')}) order by name`)).map((x) => x.name);
  assert.deepEqual(names, ['three', 'two'], 'the newest extras stop, the oldest keeps running');
  assert.equal((await rows(db, `select status from public.deployments where service_id = '${three.id}'`))[0].status, 'superseded');
  assert.equal((await rows(db, `select over_limit_since from public.profiles where id = '${D}'`))[0].over_limit_since, null);
  await assert.rejects(asUser(db, D, () => db.query('select * from public.enforce_plan_limits()')), /permission denied/);
});

test('no plan after the trial: publishing is refused with a clear reason, and running sites stop at once', async () => {
  const E = '55555555-5555-4555-8555-555555555555';
  await rows(db, `insert into auth.users (id, email) values ('${E}', 'e@test.dev')`);
  await rows(db, `update public.profiles set can_deploy = true where id = '${E}'`);
  const [project] = await rows(db, `insert into public.projects (owner_id, name) values ('${E}', 'site') returning id`);
  const [web] = await rows(db, `insert into public.services (project_id, name, kind, status) values ('${project.id}', 'web', 'web', 'running') returning id`);
  await rows(db, `update public.profiles set plan = 'trial', service_limit = 3, trial_ends_at = now() - interval '1 minute' where id = '${E}'`);
  await as(db, 'service_role', null, () => db.query('select public.expire_trials()'));
  const stopped = await as(db, 'service_role', null, () => rows(db, 'select service_id from public.enforce_plan_limits()'));
  assert.ok(stopped.some((x) => x.service_id === web.id), 'the site stops when the trial ends');
  await assert.rejects(asUser(db, E, () => db.query(`select public.request_deploy('${web.id}')`)), /Choose a plan on the Plans page to publish/);
});

test('fixed outbound IP: only accounts with the add-on (or administrators) see it', async () => {
  const [none] = await asUser(db, USER_B, () => rows(db, 'select public.my_static_ip() as ip'));
  assert.equal(none.ip, null);
  await assert.rejects(asUser(db, USER_B, () => db.query('select * from public.app_settings')), /permission denied/);
  await assert.rejects(asUser(db, USER_B, () => db.query(`update public.profiles set static_ip = true where id = '${USER_B}'`)), /permission denied/);
  await rows(db, `update public.profiles set static_ip = true where id = '${USER_B}'`);
  const [some] = await asUser(db, USER_B, () => rows(db, 'select public.my_static_ip() as ip'));
  assert.equal(some.ip, '51.170.51.10');
});

test('server capacity: a new site waits when the server is full; running sites redeploy freely', async () => {
  const F = '66666666-6666-4666-8666-666666666666';
  await rows(db, `insert into auth.users (id, email) values ('${F}', 'f@test.dev')`);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${F}', 'pro')`));
  const [project] = await rows(db, `insert into public.projects (owner_id, name) values ('${F}', 'cap') returning id`);
  const [live] = await rows(db, `insert into public.services (project_id, name, kind, status) values ('${project.id}', 'live', 'web', 'running') returning id`);
  const [fresh] = await rows(db, `insert into public.services (project_id, name, kind) values ('${project.id}', 'fresh', 'web') returning id`);
  const [{ reserved_mb }] = await as(db, 'service_role', null, () => rows(db, 'select reserved_mb from public.server_capacity()'));
  await rows(db, `update public.app_settings set value = '${reserved_mb + 100}' where key = 'engine_capacity_mb'`);
  await assert.rejects(asUser(db, F, () => db.query(`select public.request_deploy('${fresh.id}')`)), /FBNEX is full right now/);
  await asUser(db, F, () => db.query(`select public.request_deploy('${live.id}')`)); // a new version of a running site
  await assert.rejects(asUser(db, F, () => db.query('select * from public.admin_server_capacity()')), /Administrators only/);
  await rows(db, `update public.app_settings set value = '24000' where key = 'engine_capacity_mb'`);
});

test('paying again brings stopped sites back on their own, from their last source', async () => {
  const G = '77777777-7777-4777-8777-777777777777';
  await rows(db, `insert into auth.users (id, email) values ('${G}', 'g@test.dev')`);
  const [project] = await rows(db, `insert into public.projects (owner_id, name) values ('${G}', 'back') returning id`);
  const [web] = await rows(db, `insert into public.services (project_id, name, kind, status) values ('${project.id}', 'shop', 'web', 'stopped') returning id`);
  await rows(db, `insert into public.deployments (service_id, status, commit_sha) values ('${web.id}', 'superseded', 'abc1234')`);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${G}', 'starter')`));
  assert.equal((await rows(db, `select status from public.services where id = '${web.id}'`))[0].status, 'queued');
  const [queued] = await rows(db, `select commit_sha from public.deployments where service_id = '${web.id}' and status = 'queued'`);
  assert.equal(queued.commit_sha, 'abc1234', 'the same version comes back');
  await assert.rejects(asUser(db, G, () => db.query(`select public.restart_stopped('${G}')`)), /permission denied/);
});

test('deleting an account removes everything it owns', async () => {
  const [before] = await rows(db, `select count(*)::int n from public.projects where owner_id = '${USER_B}'`);
  assert.ok(before.n > 0, 'the account owns projects with services and deployments');
  await db.query(`delete from auth.users where id = '${USER_B}'`);
  for (const [table, where] of [['profiles', `id = '${USER_B}'`], ['projects', `owner_id = '${USER_B}'`], ['activity', `owner_id = '${USER_B}'`]]) {
    const [{ n }] = await rows(db, `select count(*)::int n from public.${table} where ${where}`);
    assert.equal(n, 0, table);
  }
});

test('recent activity: customers only read it; events older than 90 days are pruned by the engine', async () => {
  await assert.rejects(asUser(db, USER_A, () => db.query('delete from public.activity')), /permission denied/);
  await assert.rejects(asUser(db, USER_A, () => db.query('select public.prune_activity()')), /permission denied/);
  await rows(db, `insert into public.activity (owner_id, kind, action, subject, created_at) values
    ('${USER_A}', 'project', 'created', 'old one', now() - interval '91 days'),
    ('${USER_A}', 'project', 'created', 'recent one', now() - interval '89 days')`);
  const [{ prune_activity }] = await as(db, 'service_role', null, () => rows(db, 'select public.prune_activity()'));
  assert.equal(prune_activity, 1);
  const left = await rows(db, `select subject from public.activity where subject in ('old one', 'recent one')`);
  assert.deepEqual(left.map((r) => r.subject), ['recent one']);
});

test('news form: a script cannot flood it; at most 30 sign-ups in 10 minutes', async () => {
  const before = (await rows(db, `select count(*)::int n from public.access_requests where created_at > now() - interval '10 minutes'`))[0].n;
  for (let i = before; i < 30; i++) {
    await as(db, 'anon', null, () => db.query(`insert into public.access_requests (email, app) values ('flood${i}@test.dev', 'novidades')`));
  }
  await assert.rejects(as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('one-too-many@test.dev', 'novidades')")), /Too many sign-ups/);
  await rows(db, `update public.access_requests set created_at = now() - interval '11 minutes'`);
  await as(db, 'anon', null, () => db.query("insert into public.access_requests (email, app) values ('later@test.dev', 'novidades')"));
});

test('the Site plan: one site with its own domain, no database', async () => {
  const D = '55555555-5555-4555-8555-5555555555a1';
  await rows(db, `insert into auth.users (id, email) values ('${D}', 'site-plan@test.dev')`);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${D}', 'site')`));
  const [p] = await rows(db, `select plan, service_limit, database_limit, custom_domains, storage_limit_mb, can_deploy from public.profiles where id = '${D}'`);
  assert.deepEqual({ ...p }, { plan: 'site', service_limit: 1, database_limit: 0, custom_domains: true, storage_limit_mb: 100, can_deploy: true });
});

test('external database: another customer can neither read nor set variables on my site', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  await assert.rejects(asUser(db, USER_B, () => db.query(`insert into public.service_variables (service_id, key, value) values ('${api.id}', 'DATABASE_URL', 'postgres://attacker')`)), /row-level security/);
  const changed = await asUser(db, USER_B, () => db.query(`update public.service_variables set value = 'postgres://attacker' where service_id = '${api.id}'`));
  assert.equal(changed.affectedRows, 0);
});

test('owner emails: only the engine can read the owner of a site, never a customer or a visitor', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  await assert.rejects(asUser(db, USER_B, () => db.query(`select * from public.owner_contact('${api.id}')`)), /permission denied/);
  await assert.rejects(as(db, 'anon', null, () => db.query(`select * from public.owner_contact('${api.id}')`)), /permission denied/);
  const [owner] = await as(db, 'service_role', null, () => rows(db, `select * from public.owner_contact('${api.id}')`));
  assert.match(owner.email, /@/);
});

test('administrators: never asked for a plan, and 4 GB of the server stay free for their projects', async () => {
  const A = '77777777-7777-4777-8777-7777777777a1';
  const C = '77777777-7777-4777-8777-7777777777c1';
  await rows(db, `insert into auth.users (id, email) values ('${A}', 'owner@test.dev'), ('${C}', 'customer@test.dev')`);
  await rows(db, `update public.profiles set is_admin = true, plan = 'free', service_limit = 25, memory_mb = 1024, database_limit = 10, can_deploy = true where id = '${A}'`);
  await as(db, 'service_role', null, () => db.query(`select public.apply_plan('${C}', 'pro')`));
  const [pa] = await rows(db, `insert into public.projects (owner_id, name) values ('${A}', 'mine') returning id`);
  const [pc] = await rows(db, `insert into public.projects (owner_id, name) values ('${C}', 'theirs') returning id`);
  const [sa] = await rows(db, `insert into public.services (project_id, name, kind) values ('${pa.id}', 'owner-app', 'web') returning id`);
  const [sc] = await rows(db, `insert into public.services (project_id, name, kind) values ('${pc.id}', 'customer-app', 'web') returning id`);
  const [{ reserved_mb }] = await as(db, 'service_role', null, () => rows(db, 'select reserved_mb from public.server_capacity()'));
  // Room for one more 1 GB site, but less than the 4 GB kept for the administrator.
  await rows(db, `update public.app_settings set value = '${reserved_mb + 2000}' where key = 'engine_capacity_mb'`);
  await assert.rejects(asUser(db, C, () => db.query(`select public.request_deploy('${sc.id}')`)), /FBNEX is full right now/);
  await asUser(db, A, () => db.query(`select public.request_deploy('${sa.id}')`)); // no plan needed, and the reserve is theirs
  await rows(db, `update public.app_settings set value = '24000' where key = 'engine_capacity_mb'`);
});

test('app folder: the owner sets it on a site; paths that leave the repository are refused', async () => {
  const [api] = await rows(db, "select id from public.services where name = 'api'");
  const owner = (await rows(db, `select p.owner_id from public.services s join public.projects p on p.id = s.project_id where s.id = '${api.id}'`))[0].owner_id;
  await asUser(db, owner, () => db.query(`update public.services set root_dir = 'apps/backend' where id = '${api.id}'`));
  const [s] = await rows(db, `select root_dir from public.services where id = '${api.id}'`);
  assert.equal(s.root_dir, 'apps/backend');
  for (const bad of ['../etc', 'a/../../b', '/etc', 'back end', 'a//b', '.']) {
    await assert.rejects(asUser(db, owner, () => db.query(`update public.services set root_dir = '${bad}' where id = '${api.id}'`)), /check constraint/, bad);
  }
  const changed = await asUser(db, USER_B, () => db.query(`update public.services set root_dir = 'x' where id = '${api.id}'`));
  assert.equal(changed.affectedRows, 0);
  await asUser(db, owner, () => db.query(`update public.services set root_dir = null where id = '${api.id}'`));
});

test('connected apps (OAuth, the FBNEX MCP): act as the customer, but never delete nor use admin powers', async () => {
  const [api] = await rows(db, "select s.id, p.owner_id from public.services s join public.projects p on p.id = s.project_id where s.name = 'api'");
  const owner = api.owner_id;
  // Reads, creates and changes work as for the customer.
  const own = await asApp(db, owner, () => rows(db, `select id from public.services where id = '${api.id}'`));
  assert.equal(own.length, 1);
  await asApp(db, owner, () => db.query(`insert into public.service_variables (service_id, key, value) values ('${api.id}', 'FROM_APP', 'x')`));
  await asApp(db, owner, () => db.query(`update public.service_variables set value = 'y' where service_id = '${api.id}' and key = 'FROM_APP'`));
  // Deleting is left to the dashboard: nothing goes, even through the API directly.
  for (const table of ['service_variables', 'services', 'domains', 'projects']) {
    const where = { service_variables: `service_id = '${api.id}'`, services: `id = '${api.id}'`, domains: `service_id = '${api.id}'`, projects: `owner_id = '${owner}'` }[table];
    const gone = await asApp(db, owner, () => db.query(`delete from public.${table} where ${where}`));
    assert.equal(gone.affectedRows, 0, table);
  }
  const [{ count }] = await rows(db, `select count(*)::int as count from public.service_variables where service_id = '${api.id}' and key = 'FROM_APP'`);
  assert.equal(count, 1);
  // The customer's own sign-in still deletes.
  const removed = await asUser(db, owner, () => db.query(`delete from public.service_variables where service_id = '${api.id}' and key = 'FROM_APP'`));
  assert.equal(removed.affectedRows, 1);
  // An administrator's token from an app has no administrator powers.
  const A = '88888888-8888-4888-8888-8888888888a1';
  await rows(db, `insert into auth.users (id, email) values ('${A}', 'admin-app@test.dev')`);
  await rows(db, `update public.profiles set is_admin = true where id = '${A}'`);
  const [{ is_admin: direct }] = await asUser(db, A, () => rows(db, 'select public.is_admin()'));
  const [{ is_admin: viaApp }] = await asApp(db, A, () => rows(db, 'select public.is_admin()'));
  assert.equal(direct, true);
  assert.equal(viaApp, false);
  await assert.rejects(asApp(db, A, () => db.query('select * from public.admin_accounts()')), /Administrators only/);
});
