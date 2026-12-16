-- FBNEX: daily backups of managed databases, stored outside the engine server.
--
-- * The engine (service role) dumps each running PostgreSQL and Redis once a day, uploads the file
--   to the private Storage bucket "backups" under <service id>/ and records it in database_backups.
-- * Owners list their backups and download them; nobody else can see or read them.

insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;

create table public.database_backups (
  id          uuid primary key default gen_random_uuid(),
  service_id  uuid not null references public.services (id) on delete cascade,
  path        text not null unique check (path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'),
  size_bytes  bigint not null check (size_bytes >= 0),
  created_at  timestamptz not null default now()
);
create index database_backups_service_id_created_at_idx on public.database_backups (service_id, created_at desc);

alter table public.database_backups enable row level security;
revoke all on public.database_backups from anon;
revoke insert, update, delete on public.database_backups from authenticated;
create policy "database_backups: read own" on public.database_backups
  for select to authenticated using (
    exists (select 1 from public.services s where s.id = service_id and public.is_project_owner(s.project_id)));

-- Storage: an owner may read (download) the files under the folder of their own services.
create policy "backups: owners read their files" on storage.objects
  for select to authenticated using (
    bucket_id = 'backups'
    and exists (
      select 1 from public.services s
      where s.id::text = (storage.foldername(objects.name))[1] and public.is_project_owner(s.project_id)));
