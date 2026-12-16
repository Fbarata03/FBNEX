-- FBNEX: publish a site by uploading its files (a ZIP or a folder), without GitHub, like Netlify Drop.
--
-- * The private Storage bucket "uploads" holds the files under <service id>/. Owners upload to the
--   folder of their own web services only; the engine (service role) reads them.
-- * request_upload_deploy queues a deployment of one uploaded file, with the same approval and
--   quota rules as every other deployment.

insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false)
on conflict (id) do nothing;

alter table public.deployments
  add column source_path text check (source_path is null or source_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}\.zip$');

create policy "uploads: owners add files to their web services" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'uploads'
    and exists (
      select 1 from public.services s
      where s.id::text = (storage.foldername(objects.name))[1] and s.kind = 'web' and public.is_project_owner(s.project_id)));

create policy "uploads: owners read their files" on storage.objects
  for select to authenticated using (
    bucket_id = 'uploads'
    and exists (
      select 1 from public.services s
      where s.id::text = (storage.foldername(objects.name))[1] and public.is_project_owner(s.project_id)));

create or replace function public.request_upload_deploy(p_service uuid, p_path text) returns uuid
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
  if v_kind <> 'web' then
    raise exception 'Files can be uploaded to sites only' using errcode = '23514';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> p_service::text then
    raise exception 'The upload does not belong to this site' using errcode = '42501';
  end if;
  perform public.check_deploy_allowed((select auth.uid()), p_service);
  insert into public.deployments (service_id, status, commit_message, created_by, source_path)
  values (p_service, 'queued', 'Uploaded files', (select auth.uid()), p_path)
  returning id into v_id;
  update public.services set status = 'queued' where id = p_service and status <> 'running';
  return v_id;
end $$;

revoke all on function public.request_upload_deploy(uuid, text) from public, anon;
grant execute on function public.request_upload_deploy(uuid, text) to authenticated;
