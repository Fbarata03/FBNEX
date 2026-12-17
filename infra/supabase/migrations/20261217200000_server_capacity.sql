-- Server capacity: the engine server never takes more sites than it can run well.
-- Each running part reserves memory: a site or worker its owner's plan (profiles.memory_mb), a
-- database 512 MB (the engine's database limit). When a new part would take the total above
-- app_settings.engine_capacity_mb, publishing waits with a clear message. Containers seldom use
-- their whole limit (a static site needs about 10 MB), so the capacity is set above the server's
-- free memory (about 13 GB of 24 GB after the system and the assistant); raise it with a bigger or
-- second server.

insert into public.app_settings (key, value) values ('engine_capacity_mb', '24000');

create or replace function public.server_capacity() returns table (reserved_mb integer, capacity_mb integer, running integer)
language sql stable security definer set search_path = '' as $$
  select
    coalesce(sum(case when s.kind in ('postgres', 'redis') then 512 else pr.memory_mb end), 0)::int,
    (select value::int from public.app_settings where key = 'engine_capacity_mb'),
    count(*)::int
  from public.services s
  join public.projects p on p.id = s.project_id
  join public.profiles pr on pr.id = p.owner_id
  where s.status in ('queued', 'building', 'running')
$$;
revoke all on function public.server_capacity() from public, anon, authenticated;
grant execute on function public.server_capacity() to service_role;

create or replace function public.admin_server_capacity() returns table (reserved_mb integer, capacity_mb integer, running integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query select * from public.server_capacity();
end $$;
revoke all on function public.admin_server_capacity() from public, anon;
grant execute on function public.admin_server_capacity() to authenticated;

-- Deploy check: the plan's limits (as before), then the server's room for one more part.
create or replace function public.check_deploy_allowed(p_owner uuid, p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_active  integer;
  v_kind    text;
  v_status  text;
  v_dbs     integer;
  v_cap     record;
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
  select kind, status into v_kind, v_status from public.services where id = p_service;
  if v_kind in ('postgres', 'redis') then
    select count(*) into v_dbs from public.services s
    join public.projects p on p.id = s.project_id
    where p.owner_id = p_owner and s.id <> p_service and s.kind in ('postgres', 'redis')
      and s.status in ('queued', 'building', 'running');
    if v_dbs >= v_profile.database_limit then
      raise exception 'Your plan includes % databases. Choose a bigger plan on the Plans page to add another.', v_profile.database_limit using errcode = '23514';
    end if;
  end if;
  -- A part already running keeps its room (a new version replaces it); a new one needs room.
  if v_status not in ('queued', 'building', 'running') then
    select * into v_cap from public.server_capacity();
    if v_cap.reserved_mb + (case when v_kind in ('postgres', 'redis') then 512 else v_profile.memory_mb end) > v_cap.capacity_mb then
      raise exception 'FBNEX is full right now, so new sites wait a little. Your running sites are not affected; try again later.' using errcode = '53000';
    end if;
  end if;
end $$;
revoke all on function public.check_deploy_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_deploy_allowed(uuid, uuid) to service_role;
