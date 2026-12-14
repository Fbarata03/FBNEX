-- FBNEX: early access requests from the website form.
-- Visitors may add a request; nobody can read, change or delete requests through the API.
-- Read them in the Supabase dashboard (Table Editor) or with the service role.

create table public.access_requests (
  id          bigint generated always as identity primary key,
  email       text not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  app         text not null check (char_length(btrim(app)) between 1 and 500),
  created_at  timestamptz not null default now()
);

-- One request per email address (case-insensitive); a repeat is refused with a unique violation.
create unique index access_requests_email_key on public.access_requests (lower(email));

alter table public.access_requests enable row level security;

revoke all on public.access_requests from anon, authenticated;
grant insert (email, app) on public.access_requests to anon, authenticated;

create policy "access_requests: anyone can request" on public.access_requests
  for insert to anon, authenticated with check (true);
