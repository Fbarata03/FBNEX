-- FBNEX Phase 05b: what the Cloud Engine needs to run real applications.
--
-- * service_variables: environment variables per service. Owners write their own; variables the
--   engine generates (database connection URLs) are marked managed and only the engine changes them.
-- * service_metrics: CPU, memory and restarts of running containers, written by the engine.
-- * domains: custom domains pointed at a service; the engine verifies DNS and activates them.
-- * Databases (postgres, redis) and workers can now be deployed by their owners.

-- ---------------------------------------------------------------- deploy any runnable kind

create or replace function public.request_deploy(p_service uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
  v_id   uuid;
begin
  select s.kind into v_kind from public.services s
  where s.id = p_service and public.is_project_owner(s.project_id);
  if v_kind is null then
    raise exception 'Service not found' using errcode = '42501';
  end if;
  if v_kind not in ('web', 'worker', 'postgres', 'redis') then
    raise exception 'Cron jobs cannot be deployed yet' using errcode = '23514';
  end if;
  insert into public.deployments (service_id, status, commit_message, created_by)
  values (p_service, 'queued',
          case when v_kind in ('postgres', 'redis') then 'Provision database' else 'Manual deployment' end,
          (select auth.uid()))
  returning id into v_id;
  update public.services set status = 'queued' where id = p_service and status <> 'running';
  return v_id;
end $$;

-- ---------------------------------------------------------------- variables

create table public.service_variables (
  id         uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete cascade,
  key        text not null check (key ~ '^[A-Z_][A-Z0-9_]{0,63}$' and key <> 'PORT'),
  value      text not null check (char_length(value) <= 4000),
  managed    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (service_id, key)
);
create index service_variables_service_id_idx on public.service_variables (service_id);
create trigger service_variables_set_updated_at before update on public.service_variables
  for each row execute function public.set_updated_at();

alter table public.service_variables enable row level security;
revoke all on public.service_variables from anon;
revoke update on public.service_variables from authenticated;
grant update (value) on public.service_variables to authenticated;

create policy "service_variables: read own" on public.service_variables
  for select to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));
create policy "service_variables: create own" on public.service_variables
  for insert to authenticated with check (
    managed = false
    and exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));
create policy "service_variables: update own" on public.service_variables
  for update to authenticated
  using (managed = false and exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)))
  with check (managed = false);
create policy "service_variables: delete own" on public.service_variables
  for delete to authenticated using (
    managed = false
    and exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));

-- ---------------------------------------------------------------- metrics

create table public.service_metrics (
  id                 bigint generated always as identity primary key,
  service_id         uuid not null references public.services (id) on delete cascade,
  cpu_percent        numeric(7, 2) not null check (cpu_percent >= 0),
  memory_bytes       bigint not null check (memory_bytes >= 0),
  memory_limit_bytes bigint check (memory_limit_bytes is null or memory_limit_bytes >= 0),
  restarts           integer not null default 0 check (restarts >= 0),
  created_at         timestamptz not null default now()
);
create index service_metrics_service_id_created_at_idx on public.service_metrics (service_id, created_at desc);

alter table public.service_metrics enable row level security;
revoke all on public.service_metrics from anon;
revoke insert, update, delete on public.service_metrics from authenticated;
create policy "service_metrics: read own" on public.service_metrics
  for select to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));

-- ---------------------------------------------------------------- domains

create table public.domains (
  id          uuid primary key default gen_random_uuid(),
  service_id  uuid not null references public.services (id) on delete cascade,
  hostname    text not null unique check (
                char_length(hostname) <= 253
                and hostname = lower(hostname)
                and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
                and hostname !~ '(sslip\.io|oraclevcn\.com|supabase\.co)$'),
  status      text not null default 'pending' check (status in ('pending', 'active', 'error')),
  last_error  text check (last_error is null or char_length(last_error) <= 500),
  created_at  timestamptz not null default now(),
  verified_at timestamptz
);
create index domains_service_id_idx on public.domains (service_id);

alter table public.domains enable row level security;
revoke all on public.domains from anon;
revoke update on public.domains from authenticated;
create policy "domains: read own" on public.domains
  for select to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));
create policy "domains: create own" on public.domains
  for insert to authenticated with check (
    status = 'pending' and verified_at is null
    and exists (select 1 from public.services s where s.id = service_id and s.kind = 'web' and public.is_project_owner(s.project_id)));
create policy "domains: delete own" on public.domains
  for delete to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));
