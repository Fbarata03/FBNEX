-- FBNEX Phase 05: the Cloud Engine builds and runs services in containers.
--
-- Rules this migration adds:
-- * Users ask for a deployment (deploy now, or roll back to an earlier commit) through two
--   functions; they still cannot write deployments directly (TD-11).
-- * Only the service role (the engine) claims queued deployments, changes their state and
--   writes their logs. Users read the logs of their own deployments.

-- ---------------------------------------------------------------- deployments

alter table public.deployments drop constraint deployments_status_check;
alter table public.deployments add constraint deployments_status_check
  check (status in ('queued', 'building', 'deploying', 'live', 'failed', 'cancelled', 'superseded'));

alter table public.deployments
  add column url         text check (url is null or url ~ '^https?://'),
  add column error       text check (error is null or char_length(error) <= 1000),
  add column rollback_of uuid references public.deployments (id) on delete set null;

create index deployments_queued_idx on public.deployments (created_at) where status = 'queued';

-- ---------------------------------------------------------------- logs

create table public.deployment_logs (
  id            bigint generated always as identity primary key,
  deployment_id uuid not null references public.deployments (id) on delete cascade,
  stream        text not null check (stream in ('system', 'build', 'runtime')),
  line          text not null check (char_length(line) <= 4000),
  created_at    timestamptz not null default now()
);
create index deployment_logs_deployment_id_id_idx on public.deployment_logs (deployment_id, id);

alter table public.deployment_logs enable row level security;
revoke all on public.deployment_logs from anon;
revoke insert, update, delete on public.deployment_logs from authenticated;

create policy "deployment_logs: read own" on public.deployment_logs
  for select to authenticated using (
    exists (
      select 1 from public.deployments d
      join public.services s on s.id = d.service_id
      where d.id = deployment_id and public.is_project_owner(s.project_id)
    )
  );

-- ---------------------------------------------------------------- user requests

-- Deploy a service now, from the latest commit of its repository (the engine resolves the commit).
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
  if v_kind not in ('web', 'worker') then
    raise exception 'Only web services and workers can be deployed for now' using errcode = '23514';
  end if;
  insert into public.deployments (service_id, status, commit_message, created_by)
  values (p_service, 'queued', 'Manual deployment', (select auth.uid()))
  returning id into v_id;
  update public.services set status = 'queued' where id = p_service and status <> 'running';
  return v_id;
end $$;

-- Roll back: deploy the commit of an earlier deployment that went live.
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
  insert into public.deployments (service_id, status, commit_sha, commit_message, created_by, rollback_of)
  values (v_old.service_id, 'queued', v_old.commit_sha,
          left('Rollback to ' || left(v_old.commit_sha, 7) || ': ' || coalesce(v_old.commit_message, ''), 500),
          (select auth.uid()), v_old.id)
  returning id into v_id;
  return v_id;
end $$;

revoke all on function public.request_deploy(uuid), public.request_rollback(uuid) from public, anon;
grant execute on function public.request_deploy(uuid), public.request_rollback(uuid) to authenticated;

-- ---------------------------------------------------------------- engine

-- Claims the next deployment to build. Only the newest queued deployment of a service is built;
-- older queued ones of the same service are cancelled, so a burst of pushes builds once.
create or replace function public.claim_next_deployment() returns setof public.deployments
language plpgsql security definer set search_path = '' as $$
declare
  v_service uuid;
  v_id      uuid;
begin
  select d.service_id into v_service from public.deployments d
  where d.status = 'queued'
  order by d.created_at
  limit 1
  for update skip locked;
  if v_service is null then
    return;
  end if;

  -- Lock every queued deployment of that service, so two engines never claim the same one.
  perform 1 from public.deployments d
  where d.service_id = v_service and d.status = 'queued'
  for update;

  select d.id into v_id from public.deployments d
  where d.service_id = v_service and d.status = 'queued'
  order by d.created_at desc
  limit 1;

  update public.deployments set status = 'cancelled', finished_at = now(),
         error = 'Replaced by a newer deployment'
  where service_id = v_service and status = 'queued' and id <> v_id;

  return query
  update public.deployments set status = 'building', started_at = now()
  where id = v_id and status = 'queued'
  returning *;
end $$;

revoke all on function public.claim_next_deployment() from public, anon, authenticated;
grant execute on function public.claim_next_deployment() to service_role;
