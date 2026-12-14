-- FBNEX GitHub App: installations, selected repositories, OAuth state and webhook deliveries.
-- Runtime secrets stay in Supabase Edge Function environment variables.

create table public.github_installations (
  installation_id bigint primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  account_login text not null check (char_length(btrim(account_login)) between 1 and 100),
  account_type text not null check (account_type in ('User', 'Organization')),
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  installed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.github_repositories (
  repo_id bigint primary key,
  installation_id bigint not null references public.github_installations (installation_id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 200),
  default_branch text not null default 'main',
  private boolean not null default false,
  selected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (installation_id, repo_id)
);

create table public.github_oauth_states (
  state text primary key check (char_length(state) between 32 and 128),
  owner_id uuid not null references auth.users (id) on delete cascade,
  purpose text not null default 'install',
  expires_at timestamptz not null,
  used_at timestamptz
);

create table public.github_webhook_deliveries (
  delivery_id text primary key,
  installation_id bigint,
  repository_id bigint,
  event text not null,
  payload_sha256 text not null check (char_length(payload_sha256) = 64),
  status text not null check (status in ('received', 'processed', 'ignored', 'failed')),
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index github_installations_owner_idx on public.github_installations (owner_id);
create index github_repositories_owner_idx on public.github_repositories (owner_id);
create index github_repositories_project_idx on public.github_repositories (project_id);
create index github_repositories_selected_idx on public.github_repositories (selected);
create index github_oauth_states_owner_idx on public.github_oauth_states (owner_id);
create index github_webhook_deliveries_received_idx on public.github_webhook_deliveries (received_at desc);

create trigger github_installations_set_updated_at before update on public.github_installations
  for each row execute function public.set_updated_at();
create trigger github_repositories_set_updated_at before update on public.github_repositories
  for each row execute function public.set_updated_at();

alter table public.github_installations enable row level security;
alter table public.github_repositories enable row level security;
alter table public.github_oauth_states enable row level security;
alter table public.github_webhook_deliveries enable row level security;

revoke all on public.github_installations, public.github_repositories,
  public.github_oauth_states, public.github_webhook_deliveries
  from anon, authenticated;

create policy "github installations: read own" on public.github_installations
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "github repositories: read own" on public.github_repositories
  for select to authenticated using (owner_id = (select auth.uid()));

create policy "github repositories: select own" on public.github_repositories
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and (project_id is null or exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    ))
  );

grant select on public.github_installations to authenticated;
grant select, update (project_id, selected) on public.github_repositories to authenticated;
revoke insert, update, delete on public.github_installations from authenticated;
revoke insert, delete on public.github_repositories from authenticated;

create policy "github oauth states: read own" on public.github_oauth_states
  for select to authenticated using (owner_id = (select auth.uid()));
revoke insert, update, delete on public.github_oauth_states from authenticated;

-- Webhook deliveries are runtime records written by the Edge Function only.
revoke all on public.github_webhook_deliveries from anon, authenticated;
