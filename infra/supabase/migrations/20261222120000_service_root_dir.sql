-- The folder of the repository a site is built from (backend/, apps/api…), like Render's Root
-- Directory. Empty means the engine finds the app on its own. Only plain folder names are allowed:
-- no "..", no leading slash, so a build can never reach outside the repository.
alter table public.services add column root_dir text
  check (root_dir is null or (
    length(root_dir) <= 200
    and root_dir ~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$'
    and root_dir !~ '(^|/)\.{1,2}(/|$)'));

-- Users may rename a service, change its repository and its folder, never its public name.
revoke update on public.services from authenticated;
grant update (name, repository, root_dir) on public.services to authenticated;
