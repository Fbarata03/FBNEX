-- The engine emails a site's owner when the site goes live for the first time or a publish fails
-- (services/engine/src/email.mjs). This gives it the owner's email and name for one site; only the
-- engine (service role) may call it.
create or replace function public.owner_contact(p_service uuid)
returns table (email text, display_name text)
language sql stable security definer set search_path = '' as $$
  select u.email::text, pr.display_name
  from public.services s
  join public.projects p on p.id = s.project_id
  join auth.users u on u.id = p.owner_id
  left join public.profiles pr on pr.id = p.owner_id
  where s.id = p_service;
$$;
revoke all on function public.owner_contact(uuid) from public, anon, authenticated;
grant execute on function public.owner_contact(uuid) to service_role;
