-- A selected GitHub repository must belong to exactly one FBNEX project.
alter table public.github_repositories
  add constraint github_repositories_selected_project_check
  check (not selected or project_id is not null);
