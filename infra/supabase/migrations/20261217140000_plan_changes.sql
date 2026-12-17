-- Plan changes:
-- * Paying for a plan approves the account to publish (no wait for an administrator).
-- * Moving to a smaller plan with more sites or databases running than it allows starts a 7-day
--   grace period (profiles.over_limit_since). After it, the engine stops the newest extra ones
--   (enforce_plan_limits). Nothing is deleted: data and databases stay, and a stopped part can run
--   again once the plan allows it.

alter table public.profiles add column over_limit_since timestamptz;

-- How far an account is over its plan: sites and databases running, and the limits.
create or replace function public.plan_usage(p_user uuid) returns table (
  running integer, databases integer, service_limit integer, database_limit integer, over_limit_since timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.services s join public.projects p on p.id = s.project_id
      where p.owner_id = pr.id and s.status in ('queued', 'building', 'running')),
    (select count(*)::int from public.services s join public.projects p on p.id = s.project_id
      where p.owner_id = pr.id and s.kind in ('postgres', 'redis') and s.status in ('queued', 'building', 'running')),
    pr.service_limit, pr.database_limit, pr.over_limit_since
  from public.profiles pr where pr.id = p_user
$$;
revoke all on function public.plan_usage(uuid) from public, anon, authenticated;
grant execute on function public.plan_usage(uuid) to service_role;

-- The signed-in person's own usage, for the dashboard.
create or replace function public.my_plan_usage() returns table (
  running integer, databases integer, service_limit integer, database_limit integer, over_limit_since timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from public.plan_usage((select auth.uid()))
$$;
revoke all on function public.my_plan_usage() from public, anon;
grant execute on function public.my_plan_usage() to authenticated;

-- Starts or ends the grace period depending on whether the account is over its plan now.
create or replace function public.refresh_over_limit(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u record;
begin
  select * into u from public.plan_usage(p_user);
  update public.profiles
     set over_limit_since = case
       when u.running > u.service_limit or u.databases > u.database_limit then coalesce(over_limit_since, now())
       else null end
   where id = p_user;
end $$;
revoke all on function public.refresh_over_limit(uuid) from public, anon, authenticated;
grant execute on function public.refresh_over_limit(uuid) to service_role;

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
         trial_ends_at = case when v.id = 'trial' then coalesce(trial_ends_at, now() + interval '7 days') else trial_ends_at end,
         -- A paying customer may publish straight away.
         can_deploy = can_deploy or v.price_cents > 0
   where id = p_user;
  perform public.refresh_over_limit(p_user);
end $$;
revoke all on function public.apply_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_plan(uuid, text) to service_role;

-- After the grace period: stops the newest extra databases, then the newest extra parts, and
-- returns them so the engine removes their containers. Called by the engine every hour.
create or replace function public.enforce_plan_limits() returns table (service_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  acc record;
  u record;
  s record;
  v_stopped uuid[];
begin
  for acc in select id from public.profiles where over_limit_since is not null loop
    perform public.refresh_over_limit(acc.id);
    select * into u from public.plan_usage(acc.id);
    continue when u.over_limit_since is null or u.over_limit_since > now() - interval '7 days';
    v_stopped := '{}';
    for s in select sv.id from public.services sv join public.projects p on p.id = sv.project_id
              where p.owner_id = acc.id and sv.kind in ('postgres', 'redis') and sv.status in ('queued', 'building', 'running')
              order by sv.created_at desc limit greatest(u.databases - u.database_limit, 0) loop
      v_stopped := v_stopped || s.id;
    end loop;
    for s in select sv.id from public.services sv join public.projects p on p.id = sv.project_id
              where p.owner_id = acc.id and sv.status in ('queued', 'building', 'running') and not sv.id = any (v_stopped)
              order by sv.created_at desc limit greatest(u.running - cardinality(v_stopped) - u.service_limit, 0) loop
      v_stopped := v_stopped || s.id;
    end loop;
    update public.services set status = 'stopped' where id = any (v_stopped);
    update public.deployments d set status = 'superseded' where d.service_id = any (v_stopped) and d.status = 'live';
    update public.deployments d set status = 'cancelled' where d.service_id = any (v_stopped) and d.status = 'queued';
    perform public.refresh_over_limit(acc.id);
    return query select unnest(v_stopped);
  end loop;
end $$;
revoke all on function public.enforce_plan_limits() from public, anon, authenticated;
grant execute on function public.enforce_plan_limits() to service_role;

-- Removing a site or database may end the grace period.
create or replace function public.services_refresh_over_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.projects where id = coalesce(old.project_id, new.project_id);
  if v_owner is not null and exists (select 1 from public.profiles where id = v_owner and over_limit_since is not null) then
    perform public.refresh_over_limit(v_owner);
  end if;
  return null;
end $$;
create trigger services_refresh_over_limit after delete or update of status on public.services
  for each row execute function public.services_refresh_over_limit();
