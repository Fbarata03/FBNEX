-- FBNEX: storage quotas, account approval by administrators, and FBNEX's own names kept out of
-- custom domains.
--
-- * Each account may keep at most profiles.storage_limit_mb of uploaded site files (default 100 MB);
--   one upload is at most 50 MB (bucket limit). Old uploads are pruned by the engine.
-- * Administrators (profiles.is_admin) see the accounts waiting for deploy access and approve them
--   from the dashboard; nobody else can read other accounts or approve anyone.
-- * Custom domains cannot use fbnex.com, which FBNEX uses for its own and its customers' addresses.

-- ---------------------------------------------------------------- storage quota

update storage.buckets set file_size_limit = 52428800 where id = 'uploads';

alter table public.profiles
  add column storage_limit_mb integer not null default 100 check (storage_limit_mb between 0 and 10000),
  add column is_admin boolean not null default false;

-- The owner of the existing projects created FBNEX; that account administers it.
update public.profiles set is_admin = true where id in (select owner_id from public.projects);

-- Bytes of uploaded site files an account keeps (all its web services' folders).
create or replace function public.upload_usage_bytes(p_owner uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects o
  join public.services s on s.id::text = split_part(o.name, '/', 1)
  join public.projects p on p.id = s.project_id
  where o.bucket_id = 'uploads' and p.owner_id = p_owner;
$$;
revoke all on function public.upload_usage_bytes(uuid) from public, anon, authenticated;
grant execute on function public.upload_usage_bytes(uuid) to service_role;

-- The signed-in account's upload usage, for the dashboard.
create or replace function public.my_storage() returns table (used_bytes bigint, limit_bytes bigint)
language sql stable security definer set search_path = '' as $$
  select public.upload_usage_bytes((select auth.uid())),
         (select storage_limit_mb::bigint * 1024 * 1024 from public.profiles where id = (select auth.uid()));
$$;
revoke all on function public.my_storage() from public, anon;
grant execute on function public.my_storage() to authenticated;

create or replace function public.request_upload_deploy(p_service uuid, p_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind  text;
  v_id    uuid;
  v_used  bigint;
  v_limit bigint;
begin
  select s.kind into v_kind from public.services s
  where s.id = p_service and public.is_project_owner(s.project_id);
  if v_kind is null then
    raise exception 'Service not found' using errcode = '42501';
  end if;
  if v_kind <> 'web' then
    raise exception 'Files can be uploaded to sites only' using errcode = '23514';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> p_service::text then
    raise exception 'The upload does not belong to this site' using errcode = '42501';
  end if;
  perform public.check_deploy_allowed((select auth.uid()), p_service);
  v_used := public.upload_usage_bytes((select auth.uid()));
  select storage_limit_mb::bigint * 1024 * 1024 into v_limit from public.profiles where id = (select auth.uid());
  if v_used > v_limit then
    raise exception 'Your uploaded files use % MB of your % MB. Remove sites you no longer need, or publish from GitHub.',
      ceil(v_used / 1048576.0), v_limit / 1048576 using errcode = '23514';
  end if;
  insert into public.deployments (service_id, status, commit_message, created_by, source_path)
  values (p_service, 'queued', 'Uploaded files', (select auth.uid()), p_path)
  returning id into v_id;
  update public.services set status = 'queued' where id = p_service and status <> 'running';
  return v_id;
end $$;

-- ---------------------------------------------------------------- approval by administrators

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = (select auth.uid())), false);
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Accounts for administrators: who they are, whether they may deploy, how much they run.
create or replace function public.admin_accounts() returns table (
  id uuid, email text, display_name text, created_at timestamptz, can_deploy boolean, service_limit integer,
  projects bigint, running bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
  select pr.id, u.email::text, pr.display_name, pr.created_at, pr.can_deploy, pr.service_limit,
         (select count(*) from public.projects p where p.owner_id = pr.id),
         (select count(*) from public.services s join public.projects p on p.id = s.project_id
          where p.owner_id = pr.id and s.status in ('queued', 'building', 'running'))
  from public.profiles pr join auth.users u on u.id = pr.id
  order by pr.can_deploy, pr.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

create or replace function public.admin_set_deploy_access(p_user uuid, p_allowed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  update public.profiles set can_deploy = p_allowed where id = p_user;
end $$;
revoke all on function public.admin_set_deploy_access(uuid, boolean) from public, anon;
grant execute on function public.admin_set_deploy_access(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- reserved names

alter table public.domains drop constraint domains_hostname_check;
alter table public.domains add constraint domains_hostname_check check (
  char_length(hostname) <= 253
  and hostname = lower(hostname)
  and hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
  and hostname !~ '(^|\.)(sslip\.io|oraclevcn\.com|supabase\.co|fbnex\.com)$');
