-- External PostgreSQL connection metadata and encrypted credentials are only accessible
-- through the authenticated Edge Functions; they are not exposed through the browser API.

alter table public.projects
  add constraint projects_id_owner_key unique (id, owner_id);

create table public.external_database_connections (
  id                         uuid primary key default gen_random_uuid(),
  owner_id                   uuid not null references auth.users (id) on delete cascade,
  project_id                 uuid not null,
  name                       text not null check (char_length(btrim(name)) between 1 and 80),
  encrypted_connection_string text not null,
  last_tested_at             timestamptz,
  last_test_status            text check (last_test_status is null or last_test_status in ('passed', 'failed')),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint external_database_project_owner_fkey
    foreign key (project_id, owner_id) references public.projects (id, owner_id) on delete cascade,
  constraint external_database_one_per_project unique (project_id)
);
create index external_database_connections_owner_id_idx
  on public.external_database_connections (owner_id, created_at desc);
create trigger external_database_connections_set_updated_at
  before update on public.external_database_connections
  for each row execute function public.set_updated_at();

alter table public.external_database_connections enable row level security;
revoke all on public.external_database_connections from public, anon, authenticated;
grant all on public.external_database_connections to service_role;

-- A small durable rate limit prevents the connection tester becoming a public port probe.
create table public.external_database_test_limits (
  owner_id         uuid primary key references auth.users (id) on delete cascade,
  window_started_at timestamptz not null,
  attempts         integer not null check (attempts > 0)
);
alter table public.external_database_test_limits enable row level security;
revoke all on public.external_database_test_limits from public, anon, authenticated;
grant all on public.external_database_test_limits to service_role;

create or replace function public.consume_external_database_test(p_owner uuid)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_attempts integer;
  v_window timestamptz := date_trunc('minute', clock_timestamp());
begin
  insert into public.external_database_test_limits (owner_id, window_started_at, attempts)
  values (p_owner, v_window, 1)
  on conflict (owner_id) do update
    set attempts = case
          when public.external_database_test_limits.window_started_at < v_window then 1
          else public.external_database_test_limits.attempts + 1
        end,
        window_started_at = case
          when public.external_database_test_limits.window_started_at < v_window then v_window
          else public.external_database_test_limits.window_started_at
        end
  returning attempts into v_attempts;
  return v_attempts <= 10;
end $$;
revoke all on function public.consume_external_database_test(uuid) from public, anon, authenticated;
grant execute on function public.consume_external_database_test(uuid) to service_role;
