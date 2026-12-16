-- FBNEX administration and support.
--
-- * Administrators see every site of every account (owner, state, address) and can remove one.
-- * Administrators set each account's limits: how many parts may run and how much uploaded storage.
-- * Support: anyone signed in asks for help from the dashboard; they read their own requests and the
--   answer. Administrators read every request, answer it and close it.
-- * Administrator accounts get larger limits.
-- Every admin_* function checks public.is_admin() itself and refuses everyone else (42501).

-- ---------------------------------------------------------------- support requests

create table public.support_requests (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject    text not null check (char_length(btrim(subject)) between 3 and 120),
  message    text not null check (char_length(btrim(message)) between 10 and 4000),
  status     text not null default 'open' check (status in ('open', 'answered', 'closed')),
  reply      text check (reply is null or char_length(reply) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_requests_owner_idx on public.support_requests (owner_id, created_at desc);
create trigger support_requests_set_updated_at before update on public.support_requests
  for each row execute function public.set_updated_at();

alter table public.support_requests enable row level security;
revoke all on public.support_requests from anon, authenticated;
grant select, insert (subject, message) on public.support_requests to authenticated;

create policy "support: read own" on public.support_requests
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "support: ask" on public.support_requests
  for insert to authenticated with check (owner_id = (select auth.uid()));

create or replace function public.admin_support_requests() returns table (
  id uuid, email text, display_name text, subject text, message text, status text, reply text,
  created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
  select r.id, u.email::text, p.display_name, r.subject, r.message, r.status, r.reply, r.created_at, r.updated_at
  from public.support_requests r
  join auth.users u on u.id = r.owner_id
  left join public.profiles p on p.id = r.owner_id
  order by (r.status = 'open') desc, r.created_at desc;
end $$;
revoke all on function public.admin_support_requests() from public, anon;
grant execute on function public.admin_support_requests() to authenticated;

-- Answer a request (status answered), or close it with or without an answer.
create or replace function public.admin_answer_support(p_request uuid, p_reply text, p_close boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  update public.support_requests
     set reply = coalesce(nullif(btrim(p_reply), ''), reply),
         status = case when p_close then 'closed' when nullif(btrim(p_reply), '') is not null then 'answered' else status end
   where id = p_request;
end $$;
revoke all on function public.admin_answer_support(uuid, text, boolean) from public, anon;
grant execute on function public.admin_answer_support(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------- every site

create or replace function public.admin_sites() returns table (
  id uuid, name text, kind text, status text, slug text, url text, project_id uuid, project_name text,
  email text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
  select s.id, s.name, s.kind, s.status, s.slug,
         (select d.url from public.deployments d where d.service_id = s.id and d.status = 'live'
          order by d.created_at desc limit 1),
         p.id, p.name, u.email::text, s.created_at
  from public.services s
  join public.projects p on p.id = s.project_id
  join auth.users u on u.id = p.owner_id
  order by s.created_at desc;
end $$;
revoke all on function public.admin_sites() from public, anon;
grant execute on function public.admin_sites() to authenticated;

-- Removing a service row is what the owner's Remove does too; the engine then takes it off line.
create or replace function public.admin_remove_service(p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  delete from public.services where id = p_service;
end $$;
revoke all on function public.admin_remove_service(uuid) from public, anon;
grant execute on function public.admin_remove_service(uuid) to authenticated;

-- ---------------------------------------------------------------- limits per account

drop function public.admin_accounts();
create function public.admin_accounts() returns table (
  id uuid, email text, display_name text, created_at timestamptz, can_deploy boolean, is_admin boolean,
  service_limit integer, storage_limit_mb integer, projects bigint, running bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
  select pr.id, u.email::text, pr.display_name, pr.created_at, pr.can_deploy, pr.is_admin,
         pr.service_limit, pr.storage_limit_mb,
         (select count(*) from public.projects p where p.owner_id = pr.id),
         (select count(*) from public.services s join public.projects p on p.id = s.project_id
          where p.owner_id = pr.id and s.status in ('queued', 'building', 'running'))
  from public.profiles pr join auth.users u on u.id = pr.id
  order by pr.can_deploy, pr.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

create or replace function public.admin_set_limits(p_user uuid, p_services integer, p_storage_mb integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  update public.profiles set service_limit = p_services, storage_limit_mb = p_storage_mb where id = p_user;
end $$;
revoke all on function public.admin_set_limits(uuid, integer, integer) from public, anon;
grant execute on function public.admin_set_limits(uuid, integer, integer) to authenticated;

-- Administrators run FBNEX's own sites and test everything: give them room.
update public.profiles set service_limit = greatest(service_limit, 20), storage_limit_mb = greatest(storage_limit_mb, 1024)
 where is_admin;
