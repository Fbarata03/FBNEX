-- The free trial gives the first plan only: 7 days with Starter's limits. Pro and Business are paid
-- from the first day.

update public.plans t
   set service_limit = s.service_limit, storage_limit_mb = s.storage_limit_mb, memory_mb = s.memory_mb,
       database_limit = s.database_limit, custom_domains = s.custom_domains
  from public.plans s
 where t.id = 'trial' and s.id = 'starter';

-- Accounts on the trial now get those limits too (a trial with more running starts the usual 7 days).
update public.profiles p
   set service_limit = t.service_limit, storage_limit_mb = t.storage_limit_mb, memory_mb = t.memory_mb,
       database_limit = t.database_limit, custom_domains = t.custom_domains
  from public.plans t
 where t.id = 'trial' and p.plan = 'trial';

select public.refresh_over_limit(id) from public.profiles where plan = 'trial';
