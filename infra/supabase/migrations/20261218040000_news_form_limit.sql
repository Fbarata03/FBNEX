-- The website's news form lets visitors add an email without an account. A script could send
-- thousands of made-up addresses and fill the database, so sign-ups are capped across the whole
-- site: at most 30 in any 10 minutes (real sign-ups come far slower). Above that the form says
-- to try again later; addresses already saved are untouched.
create or replace function public.access_requests_rate_limit()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.access_requests where created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many sign-ups right now. Try again in a few minutes.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function public.access_requests_rate_limit() from public, anon, authenticated;

drop trigger if exists access_requests_rate_limit on public.access_requests;
create trigger access_requests_rate_limit before insert on public.access_requests
  for each row execute function public.access_requests_rate_limit();

create index if not exists access_requests_created_at_idx on public.access_requests (created_at);
