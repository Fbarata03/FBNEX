-- A card is needed to start: new accounts have no plan until they choose one in Stripe Checkout.
-- Starter comes with 7 free days there (Stripe charges on day 8 unless it is cancelled); Pro and
-- Business are paid at once. A subscription in its trial counts as Starter (status "trialing").
-- Accounts already on the old trial without a card keep it until it ends.

alter table public.profiles alter column plan set default 'free';
alter table public.profiles alter column trial_ends_at drop default;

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
    raise exception 'Choose a plan on the Plans page to publish. Starter starts with 7 free days.' using errcode = '42501';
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
