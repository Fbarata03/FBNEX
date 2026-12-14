-- FBNEX Phase 03: users, projects, services, deployments and activity, with row level security.
--
-- Apply once: Supabase dashboard > SQL Editor > paste and run,
-- or `supabase db push --workdir infra` with the Supabase CLI.
--
-- Rules this schema enforces:
-- * Every row belongs to one user; nobody can read or change the data of another user (RLS).
-- * Users configure projects and services. They cannot set runtime state: service status and
--   deployments are written only by the future Cloud Engine with the service role key.
-- * The activity feed is written only by triggers, so it records what really happened.

-- ---------------------------------------------------------------- helpers

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- tables

-- One profile per Supabase Auth user (auth.users holds the email and password).
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 280),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_id, name)
);
create index projects_owner_id_idx on public.projects (owner_id);

-- A service is configuration: what to run and from where. It runs only once the Cloud Engine exists.
create table public.services (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  name        text not null check (name ~ '^[a-z][a-z0-9-]{0,39}$'),
  kind        text not null check (kind in ('web', 'worker', 'cron', 'postgres', 'redis')),
  repository  text check (repository is null or repository ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'),
  status      text not null default 'not_deployed'
              check (status in ('not_deployed', 'queued', 'building', 'running', 'failed', 'stopped')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, name)
);
create index services_project_id_idx on public.services (project_id);

-- Written by the Cloud Engine only (service role). Users can read the deployments of their services.
create table public.deployments (
  id             uuid primary key default gen_random_uuid(),
  service_id     uuid not null references public.services (id) on delete cascade,
  status         text not null default 'queued' check (status in ('queued', 'building', 'live', 'failed', 'cancelled')),
  commit_sha     text check (commit_sha is null or commit_sha ~ '^[0-9a-f]{7,40}$'),
  commit_message text check (commit_message is null or char_length(commit_message) <= 500),
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz
);
create index deployments_service_id_created_at_idx on public.deployments (service_id, created_at desc);

-- Activity feed, filled by triggers. project_id stays as a plain value after the project is deleted.
create table public.activity (
  id          bigint generated always as identity primary key,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  project_id  uuid,
  kind        text not null check (kind in ('project', 'service', 'deployment', 'system')),
  action      text not null check (action in ('created', 'updated', 'deleted')),
  subject     text not null check (char_length(subject) <= 120),
  created_at  timestamptz not null default now()
);
create index activity_owner_id_created_at_idx on public.activity (owner_id, created_at desc);

-- ---------------------------------------------------------------- triggers

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger projects_set_updated_at before update on public.projects
  for each row execute function public.set_updated_at();
create trigger services_set_updated_at before update on public.services
  for each row execute function public.set_updated_at();

-- A profile for every new user, named from sign-up metadata or the email address.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), nullif(split_part(new.email, '@', 1), ''), 'User'), 80)
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Activity for projects.
create or replace function public.log_project_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity (owner_id, project_id, kind, action, subject) values (new.owner_id, new.id, 'project', 'created', new.name);
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name or new.description is distinct from old.description then
      insert into public.activity (owner_id, project_id, kind, action, subject) values (new.owner_id, new.id, 'project', 'updated', new.name);
    end if;
  elsif tg_op = 'DELETE' then
    insert into public.activity (owner_id, project_id, kind, action, subject) values (old.owner_id, old.id, 'project', 'deleted', old.name);
  end if;
  return null;
end $$;

create trigger projects_log_activity after insert or update or delete on public.projects
  for each row execute function public.log_project_activity();

-- Activity for services. A service removed together with its project is not logged twice.
create or replace function public.log_service_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_owner      uuid;
  v_project_id uuid;
  v_name       text;
begin
  if tg_op = 'DELETE' then
    v_project_id := old.project_id; v_name := old.name;
  else
    v_project_id := new.project_id; v_name := new.name;
  end if;
  select owner_id into v_owner from public.projects where id = v_project_id;
  if v_owner is null then
    return null;
  end if;
  insert into public.activity (owner_id, project_id, kind, action, subject)
  values (v_owner, v_project_id, 'service',
          case tg_op when 'INSERT' then 'created' when 'DELETE' then 'deleted' else 'updated' end,
          v_name);
  return null;
end $$;

create trigger services_log_activity after insert or delete or update of name, repository on public.services
  for each row execute function public.log_service_activity();

-- ---------------------------------------------------------------- row level security

alter table public.profiles    enable row level security;
alter table public.projects    enable row level security;
alter table public.services    enable row level security;
alter table public.deployments enable row level security;
alter table public.activity    enable row level security;

-- Visitors who are not signed in get nothing.
revoke all on public.profiles, public.projects, public.services, public.deployments, public.activity from anon;

-- profiles: read and rename your own.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- projects: full control of your own.
create policy "projects: read own" on public.projects
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "projects: create own" on public.projects
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "projects: update own" on public.projects
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "projects: delete own" on public.projects
  for delete to authenticated using (owner_id = (select auth.uid()));

-- services: inside your own projects only; new services always start as not_deployed.
create or replace function public.is_project_owner(p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projects where id = p_project and owner_id = (select auth.uid()));
$$;
revoke all on function public.is_project_owner(uuid) from public, anon;
grant execute on function public.is_project_owner(uuid) to authenticated;

create policy "services: read own" on public.services
  for select to authenticated using (public.is_project_owner(project_id));
create policy "services: create in own project" on public.services
  for insert to authenticated with check (public.is_project_owner(project_id) and status = 'not_deployed');
create policy "services: update own" on public.services
  for update to authenticated using (public.is_project_owner(project_id)) with check (public.is_project_owner(project_id));
create policy "services: delete own" on public.services
  for delete to authenticated using (public.is_project_owner(project_id));

-- Column rules: users may rename and describe, never set status, ownership or project.
revoke update on public.services from authenticated;
grant update (name, repository) on public.services to authenticated;
revoke update on public.projects from authenticated;
grant update (name, description) on public.projects to authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

-- deployments: read-only for users; the Cloud Engine writes with the service role (bypasses RLS).
create policy "deployments: read own" on public.deployments
  for select to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id))
  );
revoke insert, update, delete on public.deployments from authenticated;

-- activity: read-only for users; written by the triggers above.
create policy "activity: read own" on public.activity
  for select to authenticated using (owner_id = (select auth.uid()));
revoke insert, update, delete on public.activity from authenticated;
