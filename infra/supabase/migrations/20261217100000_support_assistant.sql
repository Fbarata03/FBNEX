-- FBNEX assistant: an automatic first answer to every help request.
-- The Cloud Engine writes it (service role) using an open-source model that runs on the engine
-- server itself (Ollama), so it costs nothing and has no request limit. The request stays open so
-- an administrator still sees it and can answer over the assistant.

alter table public.support_requests
  add column assistant_reply text check (assistant_reply is null or char_length(assistant_reply) <= 4000),
  add column assistant_at    timestamptz;

-- Users keep select and insert (subject, message) only; they never write the assistant's answer.

drop function public.admin_support_requests();
create function public.admin_support_requests() returns table (
  id uuid, email text, display_name text, subject text, message text, status text, reply text,
  assistant_reply text, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
  select r.id, u.email::text, p.display_name, r.subject, r.message, r.status, r.reply, r.assistant_reply,
         r.created_at, r.updated_at
  from public.support_requests r
  join auth.users u on u.id = r.owner_id
  left join public.profiles p on p.id = r.owner_id
  order by (r.status = 'open') desc, r.created_at desc;
end $$;
revoke all on function public.admin_support_requests() from public, anon;
grant execute on function public.admin_support_requests() to authenticated;
