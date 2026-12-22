-- Apps a customer connects through the OAuth server (Claude, ChatGPT, through the FBNEX MCP) act
-- as that customer, under the same row level security. Two things stay with the customer's own
-- sign-in in the dashboard, even when such a token is used directly against the API:
-- * deleting anything (projects, sites, variables, domains);
-- * administrator powers.
-- An OAuth access token carries a client_id claim; a normal session does not.

create or replace function public.from_connected_app() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'client_id', '') <> '';
$$;
revoke all on function public.from_connected_app() from public, anon;
grant execute on function public.from_connected_app() to authenticated, service_role;

create policy "projects: connected apps never delete" on public.projects
  as restrictive for delete to authenticated using (not public.from_connected_app());
create policy "services: connected apps never delete" on public.services
  as restrictive for delete to authenticated using (not public.from_connected_app());
create policy "service_variables: connected apps never delete" on public.service_variables
  as restrictive for delete to authenticated using (not public.from_connected_app());
create policy "domains: connected apps never delete" on public.domains
  as restrictive for delete to authenticated using (not public.from_connected_app());

-- Administrator checks answer no for a connected app, so its token never reaches the admin pages,
-- other accounts or plan changes.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.from_connected_app()
     and coalesce((select is_admin from public.profiles where id = (select auth.uid())), false);
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
