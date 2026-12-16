-- FBNEX launch safety: who may run code, how much, and proof of domain ownership.
--
-- * Running code on the shared engine needs approval: profiles.can_deploy (false for new accounts,
--   set by an administrator with the service role). Accounts that already had projects keep access.
-- * Each account may run at most profiles.service_limit services at once (default 3).
-- * A custom domain is activated only when its owner proves control of its DNS with a TXT record
--   _fbnex.<domain> = fbnex-verify=<token>, so nobody can claim a domain they do not own.

-- ---------------------------------------------------------------- approval and quota

alter table public.profiles
  add column can_deploy    boolean not null default false,
  add column service_limit integer not null default 3 check (service_limit between 0 and 100);

-- Existing accounts with projects were created by the owner before launch; they keep deploying.
update public.profiles set can_deploy = true where id in (select owner_id from public.projects);

-- The approval and quota check: services of an account that are running or about to run.
create or replace function public.check_deploy_allowed(p_owner uuid, p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_active  integer;
begin
  select * into v_profile from public.profiles where id = p_owner;
  if v_profile.id is null or not v_profile.can_deploy then
    raise exception 'Your account is waiting for deploy access. We review new accounts before they run code on FBNEX.' using errcode = '42501';
  end if;
  select count(*) into v_active from public.services s
  join public.projects p on p.id = s.project_id
  where p.owner_id = p_owner and s.id <> p_service and s.status in ('queued', 'building', 'running');
  if v_active >= v_profile.service_limit then
    raise exception 'Your account can run % services at once. Remove one before deploying another.', v_profile.service_limit using errcode = '23514';
  end if;
end $$;
revoke all on function public.check_deploy_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_deploy_allowed(uuid, uuid) to service_role;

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
  perform public.check_deploy_allowed((select auth.uid()), p_service);
  insert into public.deployments (service_id, status, commit_message, created_by)
  values (p_service, 'queued',
          case when v_kind in ('postgres', 'redis') then 'Provision database' else 'Manual deployment' end,
          (select auth.uid()))
  returning id into v_id;
  update public.services set status = 'queued' where id = p_service and status <> 'running';
  return v_id;
end $$;

create or replace function public.request_rollback(p_deployment uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.deployments;
  v_id  uuid;
begin
  select d.* into v_old from public.deployments d
  join public.services s on s.id = d.service_id
  where d.id = p_deployment and public.is_project_owner(s.project_id);
  if v_old.id is null then
    raise exception 'Deployment not found' using errcode = '42501';
  end if;
  if v_old.commit_sha is null or v_old.status not in ('live', 'superseded') then
    raise exception 'Only a deployment that went live can be rolled back to' using errcode = '23514';
  end if;
  perform public.check_deploy_allowed((select auth.uid()), v_old.service_id);
  insert into public.deployments (service_id, status, commit_sha, commit_message, created_by, rollback_of)
  values (v_old.service_id, 'queued', v_old.commit_sha,
          left('Rollback to ' || left(v_old.commit_sha, 7) || ': ' || coalesce(v_old.commit_message, ''), 500),
          (select auth.uid()), v_old.id)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- domain ownership

alter table public.domains
  add column verification_token text not null default replace(gen_random_uuid()::text, '-', '')
  check (verification_token ~ '^[0-9a-f]{32}$');

-- Owners choose only which service and which name; status and token are set by the database.
revoke insert on public.domains from authenticated;
grant insert (service_id, hostname) on public.domains to authenticated;
