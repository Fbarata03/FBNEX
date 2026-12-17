-- FBNEX plans: Free, a 7-day trial, Starter, Pro and Business.
-- * public.plans holds each plan's price and limits; anyone can read it (the pricing page).
-- * Every account has a plan. New accounts start on a 7-day trial with Pro limits; when it ends
--   without a subscription the engine moves them to Free (expire_trials).
-- * A plan's limits are copied onto the profile (apply_plan), where the existing checks read them,
--   so an administrator can still raise one account's limits by hand.
-- * Stripe subscriptions set the plan through the stripe-webhook Edge Function (service role);
--   administrators can also set a plan by hand (for example a client who paid by bank transfer).

create table public.plans (
  id               text primary key check (id ~ '^[a-z]+$'),
  name             text not null,
  price_cents      integer not null check (price_cents >= 0),  -- per month, in euros, VAT included
  service_limit    integer not null check (service_limit between 0 and 100),
  storage_limit_mb integer not null check (storage_limit_mb between 0 and 10000),
  memory_mb        integer not null check (memory_mb between 128 and 8192),
  database_limit   integer not null check (database_limit between 0 and 100),
  custom_domains   boolean not null,
  sort             integer not null
);

insert into public.plans (id, name, price_cents, service_limit, storage_limit_mb, memory_mb, database_limit, custom_domains, sort) values
  ('free',     'Free',     0,    1,  25,   256,  0,  false, 0),
  ('trial',    'Trial',    0,    10, 1000, 1024, 3,  true,  1),
  ('starter',  'Starter',  900,  3,  250,  512,  1,  true,  2),
  ('pro',      'Pro',      1900, 10, 1000, 1024, 3,  true,  3),
  ('business', 'Business', 3900, 25, 3000, 2048, 10, true,  4);

alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;
create policy "plans: anyone reads" on public.plans for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- the plan of each account

alter table public.profiles
  add column plan                   text not null default 'trial' references public.plans (id),
  add column trial_ends_at          timestamptz default (now() + interval '7 days'),
  add column memory_mb              integer not null default 1024 check (memory_mb between 128 and 8192),
  add column database_limit         integer not null default 3 check (database_limit between 0 and 100),
  add column custom_domains         boolean not null default true,
  add column stripe_customer_id     text unique,
  add column stripe_subscription_id text,
  add column plan_renews_at         timestamptz;
-- Users still update only display_name (column grant from the foundation migration).

-- Copies a plan's limits onto an account. Service role and administrators only.
create or replace function public.apply_plan(p_user uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.plans;
begin
  select * into v from public.plans where id = p_plan;
  if v.id is null then
    raise exception 'Unknown plan %', p_plan using errcode = '22023';
  end if;
  update public.profiles
     set plan = v.id, service_limit = v.service_limit, storage_limit_mb = v.storage_limit_mb,
         memory_mb = v.memory_mb, database_limit = v.database_limit, custom_domains = v.custom_domains,
         trial_ends_at = case when v.id = 'trial' then coalesce(trial_ends_at, now() + interval '7 days') else trial_ends_at end
   where id = p_user;
end $$;
revoke all on function public.apply_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_plan(uuid, text) to service_role;

-- New accounts get the trial's limits.
create or replace function public.profiles_plan_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v public.plans;
begin
  select * into v from public.plans where id = new.plan;
  new.service_limit := v.service_limit;
  new.storage_limit_mb := v.storage_limit_mb;
  new.memory_mb := v.memory_mb;
  new.database_limit := v.database_limit;
  new.custom_domains := v.custom_domains;
  return new;
end $$;
create trigger profiles_plan_defaults before insert on public.profiles
  for each row execute function public.profiles_plan_defaults();

-- Trials that ended without a subscription move to Free. Called by the engine every hour.
create or replace function public.expire_trials() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_count integer := 0;
begin
  for v_user in select id from public.profiles where plan = 'trial' and trial_ends_at < now() loop
    perform public.apply_plan(v_user, 'free');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.expire_trials() from public, anon, authenticated;
grant execute on function public.expire_trials() to service_role;

-- Existing accounts: administrators get Business (keeping any larger limits), everyone else a fresh trial.
update public.profiles set plan = 'trial', trial_ends_at = now() + interval '7 days' where not is_admin;
update public.profiles p
   set service_limit = t.service_limit, storage_limit_mb = t.storage_limit_mb, memory_mb = t.memory_mb,
       database_limit = t.database_limit, custom_domains = t.custom_domains
  from public.plans t where t.id = 'trial' and not p.is_admin;
update public.profiles p
   set plan = 'business', trial_ends_at = null,
       service_limit = greatest(p.service_limit, t.service_limit), storage_limit_mb = greatest(p.storage_limit_mb, t.storage_limit_mb),
       memory_mb = t.memory_mb, database_limit = t.database_limit, custom_domains = true
  from public.plans t where t.id = 'business' and p.is_admin;

-- ---------------------------------------------------------------- limits that depend on the plan

-- Deploy check: approval, parts running at once, and databases allowed by the plan.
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

-- Own domains need a plan that includes them.
create or replace function public.domains_check_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.services s
    join public.projects p on p.id = s.project_id
    join public.profiles pr on pr.id = p.owner_id
    where s.id = new.service_id and pr.custom_domains
  ) then
    raise exception 'Your own domain is included from the Starter plan. Choose a plan on the Plans page.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger domains_check_plan before insert on public.domains
  for each row execute function public.domains_check_plan();

-- ---------------------------------------------------------------- administrators

drop function public.admin_accounts();
create function public.admin_accounts() returns table (
  id uuid, email text, display_name text, created_at timestamptz, can_deploy boolean, is_admin boolean,
  service_limit integer, storage_limit_mb integer, projects bigint, running bigint, plan text, trial_ends_at timestamptz)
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
         pr.plan, pr.trial_ends_at
  from public.profiles pr
  join auth.users u on u.id = pr.id
  order by pr.can_deploy, pr.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

create or replace function public.admin_set_plan(p_user uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  perform public.apply_plan(p_user, p_plan);
end $$;
revoke all on function public.admin_set_plan(uuid, text) from public, anon;
grant execute on function public.admin_set_plan(uuid, text) to authenticated;
