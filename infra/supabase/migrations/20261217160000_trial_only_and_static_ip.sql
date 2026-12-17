-- Trial only, then pay; and the fixed outbound IP add-on.
-- * There is no free plan any more: the 'free' row now means "no plan" (nothing runs). When the
--   7-day trial ends without a subscription the account moves to it and the engine stops its
--   sites at its next hourly check (data kept); choosing a plan lets them run again.
--   Cancelling a subscription also moves to "no plan", with the usual 7 days to keep running.
-- * Fixed outbound IP (5 EUR per month, an add-on to any paid plan): every site leaves the
--   internet through the engine server's fixed address. Customers with the add-on see it in the
--   dashboard, to allow it in the firewalls of banks, payment providers or databases, with the
--   promise that it does not change without notice. It is shared by every site on FBNEX.

update public.plans
   set name = 'No plan', service_limit = 0, storage_limit_mb = 25, memory_mb = 256, database_limit = 0, custom_domains = false
 where id = 'free';

alter table public.profiles add column static_ip boolean not null default false;

create table public.app_settings (
  key   text primary key,
  value text not null
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('static_outbound_ip', '51.170.51.10');

-- The fixed outbound IP, for people with the add-on (null for everyone else).
create or replace function public.my_static_ip() returns text
language sql stable security definer set search_path = '' as $$
  select s.value from public.app_settings s
  where s.key = 'static_outbound_ip'
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and (p.static_ip or p.is_admin))
$$;
revoke all on function public.my_static_ip() from public, anon;
grant execute on function public.my_static_ip() to authenticated;

-- Ended trials: no plan, and over the limit since long enough that the engine stops the sites now.
create or replace function public.expire_trials() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_count integer := 0;
begin
  for v_user in select id from public.profiles where plan = 'trial' and trial_ends_at < now() loop
    perform public.apply_plan(v_user, 'free');
    update public.profiles set over_limit_since = now() - interval '7 days'
     where id = v_user and over_limit_since is not null;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.expire_trials() from public, anon, authenticated;
grant execute on function public.expire_trials() to service_role;

-- Deploy check: a clear sentence when there is no plan.
create or replace function public.check_deploy_allowed(p_owner uuid, p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_active  integer;
  v_kind    text;
  v_dbs     integer;
begin
  select * into v_profile from public.profiles where id = p_owner;
  if v_profile.id is null or not v_profile.can_deploy then
    raise exception 'Your account is waiting for deploy access. We review new accounts before they run code on FBNEX.' using errcode = '42501';
  end if;
  if v_profile.plan = 'free' then
    raise exception 'Your free trial has ended. Choose a plan on the Plans page to publish.' using errcode = '42501';
  end if;
  select count(*) into v_active from public.services s
  join public.projects p on p.id = s.project_id
  where p.owner_id = p_owner and s.id <> p_service and s.status in ('queued', 'building', 'running');
  if v_active >= v_profile.service_limit then
    raise exception 'Your plan runs % sites or databases at once. Remove one, or choose a bigger plan on the Plans page.', v_profile.service_limit using errcode = '23514';
  end if;
  select kind into v_kind from public.services where id = p_service;
  if v_kind in ('postgres', 'redis') then
    select count(*) into v_dbs from public.services s
    join public.projects p on p.id = s.project_id
    where p.owner_id = p_owner and s.id <> p_service and s.kind in ('postgres', 'redis')
      and s.status in ('queued', 'building', 'running');
    if v_dbs >= v_profile.database_limit then
      raise exception 'Your plan includes % databases. Choose a bigger plan on the Plans page to add another.', v_profile.database_limit using errcode = '23514';
    end if;
  end if;
end $$;
revoke all on function public.check_deploy_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_deploy_allowed(uuid, uuid) to service_role;

-- Administrators: see and switch the add-on by hand (for example after a bank transfer).
drop function public.admin_accounts();
create function public.admin_accounts() returns table (
  id uuid, email text, display_name text, created_at timestamptz, can_deploy boolean, is_admin boolean,
  service_limit integer, storage_limit_mb integer, projects bigint, running bigint, plan text, trial_ends_at timestamptz,
  static_ip boolean)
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
           where p.owner_id = pr.id and s.status in ('queued', 'building', 'running')),
         pr.plan, pr.trial_ends_at, pr.static_ip
  from public.profiles pr
  join auth.users u on u.id = pr.id
  order by pr.can_deploy, pr.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

create or replace function public.admin_set_static_ip(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  update public.profiles set static_ip = p_on where id = p_user;
end $$;
revoke all on function public.admin_set_static_ip(uuid, boolean) from public, anon;
grant execute on function public.admin_set_static_ip(uuid, boolean) to authenticated;
