-- Recent activity works like Railway, Render, Vercel and Netlify: customers can read it but never
-- edit or delete it (the policies in the foundation migration), and it keeps the last 90 days.
-- The engine calls prune_activity() every hour; it returns how many rows it removed.
create or replace function public.prune_activity(p_days int default 90)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from public.activity where created_at < now() - make_interval(days => greatest(p_days, 1));
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function public.prune_activity(int) from public, anon, authenticated;
grant execute on function public.prune_activity(int) to service_role;

-- The hourly delete looks rows up by age across all accounts.
create index if not exists activity_created_at_idx on public.activity (created_at);
