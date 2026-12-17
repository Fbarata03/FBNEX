-- Sites come back on their own: when an account gets a paid plan, the parts that were stopped
-- (the trial or the last plan ended, or a smaller plan) are queued again, oldest first, as far as
-- the plan allows, each from its last source (the same commit, or the same uploaded files).

create or replace function public.restart_stopped(p_user uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_running integer;
  v_dbs     integer;
  v_count   integer := 0;
  s         record;
  last      record;
begin
  select * into v_profile from public.profiles where id = p_user;
  select count(*) into v_running from public.services sv join public.projects p on p.id = sv.project_id
   where p.owner_id = p_user and sv.status in ('queued', 'building', 'running');
  select count(*) into v_dbs from public.services sv join public.projects p on p.id = sv.project_id
   where p.owner_id = p_user and sv.kind in ('postgres', 'redis') and sv.status in ('queued', 'building', 'running');
  for s in select sv.id, sv.kind from public.services sv join public.projects p on p.id = sv.project_id
            where p.owner_id = p_user and sv.status = 'stopped' order by sv.created_at loop
    exit when v_running >= v_profile.service_limit;
    continue when s.kind in ('postgres', 'redis') and v_dbs >= v_profile.database_limit;
    select d.commit_sha, d.source_path into last from public.deployments d
     where d.service_id = s.id order by d.created_at desc limit 1;
    insert into public.deployments (service_id, status, commit_message, commit_sha, source_path)
    values (s.id, 'queued', 'Back online with the new plan', last.commit_sha, last.source_path);
    update public.services set status = 'queued' where id = s.id;
    v_running := v_running + 1;
    if s.kind in ('postgres', 'redis') then v_dbs := v_dbs + 1; end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.restart_stopped(uuid) from public, anon, authenticated;
grant execute on function public.restart_stopped(uuid) to service_role;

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
  -- Paying again brings back the sites that stopped when the trial or the last plan ended.
  if v.price_cents > 0 then
    perform public.restart_stopped(p_user);
  end if;
end $$;
revoke all on function public.apply_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_plan(uuid, text) to service_role;
