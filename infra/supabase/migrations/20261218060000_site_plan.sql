-- The Site plan: 4 EUR a month (or 36 EUR a year), with 7 free days like Starter. One simple site
-- (HTML, CSS, images) with its own domain and 100 MB of files; no apps and no databases (the
-- engine refuses an app on this plan and points to Starter). It sits below Starter on every list.
insert into public.plans (id, name, price_cents, service_limit, storage_limit_mb, memory_mb, database_limit, custom_domains, sort)
values ('site', 'Site', 400, 1, 100, 128, 0, true, 2)
on conflict (id) do update set name = excluded.name, price_cents = excluded.price_cents, service_limit = excluded.service_limit,
  storage_limit_mb = excluded.storage_limit_mb, memory_mb = excluded.memory_mb, database_limit = excluded.database_limit,
  custom_domains = excluded.custom_domains, sort = excluded.sort;

update public.plans set sort = 3 where id = 'starter';
update public.plans set sort = 4 where id = 'pro';
update public.plans set sort = 5 where id = 'business';
