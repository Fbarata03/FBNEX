-- Names with their own DNS records at the registrar (Amen) do not follow the *.fbnex.com wildcard,
-- so a site must never get them: pim, autoconfig, autodiscover (mail and the others were reserved).

alter table public.services drop constraint services_slug_check;
alter table public.services add constraint services_slug_check check (
  slug is null or (
    slug ~ '^[a-z][a-z0-9-]{0,48}[a-z0-9]$'
    and slug not in ('www', 'api', 'app', 'apps', 'admin', 'administrator', 'status', 'fbnex-status', 'mail', 'email', 'smtp',
                     'imap', 'pop', 'pop3', 'ftp', 'dashboard', 'fbnex', 'help', 'support', 'docs', 'blog', 'cdn', 'static',
                     'assets', 'login', 'signin', 'auth', 'account', 'accounts', 'billing', 'pay', 'secure', 'security',
                     'ns1', 'ns2', 'dns', 'webmail', 'test', 'staging', 'dev', 'internal', 'root', 'oracle', 'supabase',
                     'pim', 'autoconfig', 'autodiscover', 'mx', 'cpanel', 'whm')));
