-- FBNEX: every site gets a public name, like Netlify's <name>.netlify.app: https://<slug>.fbnex.com.
--
-- * services.slug is unique across FBNEX and set by the engine on the first deployment (the
--   service name, or name-2, name-3...). Owners cannot choose it directly, so nobody takes names
--   that look like FBNEX itself.
-- * Names FBNEX uses or could use for itself are reserved.

alter table public.services
  add column slug text unique check (
    slug is null or (
      slug ~ '^[a-z][a-z0-9-]{0,48}[a-z0-9]$'
      and slug not in ('www', 'api', 'app', 'apps', 'admin', 'administrator', 'status', 'fbnex-status', 'mail', 'email', 'smtp',
                       'imap', 'pop', 'ftp', 'dashboard', 'fbnex', 'help', 'support', 'docs', 'blog', 'cdn', 'static',
                       'assets', 'login', 'signin', 'auth', 'account', 'accounts', 'billing', 'pay', 'secure', 'security',
                       'ns1', 'ns2', 'dns', 'webmail', 'test', 'staging', 'dev', 'internal', 'root', 'oracle', 'supabase')));

-- Users may rename a service and change its repository, never its public name (TD-24).
revoke update on public.services from authenticated;
grant update (name, repository) on public.services to authenticated;
