-- Removing a project failed when it had a GitHub repository selected: the foreign key sets
-- github_repositories.project_id to null, and github_repositories_selected_project_check refuses a
-- selected repository without a project. Release the repository first (not selected, no project),
-- so the project can go and the repository can be chosen again for another project.
create or replace function public.release_project_repositories() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.github_repositories set selected = false, project_id = null where project_id = old.id;
  return old;
end $$;

create trigger projects_release_repositories before delete on public.projects
  for each row execute function public.release_project_repositories();
