-- Deleting an account must remove everything it owns. The activity triggers wrote a
-- "project deleted" event for the owner while that owner was being deleted, so the foreign key
-- failed and the whole account deletion was refused. Nothing is logged for an owner that is gone.

create or replace function public.log_project_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.activity (owner_id, project_id, kind, action, subject) values (new.owner_id, new.id, 'project', 'created', new.name);
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name or new.description is distinct from old.description then
      insert into public.activity (owner_id, project_id, kind, action, subject) values (new.owner_id, new.id, 'project', 'updated', new.name);
    end if;
  elsif tg_op = 'DELETE' then
    if exists (select 1 from auth.users where id = old.owner_id) then
      insert into public.activity (owner_id, project_id, kind, action, subject) values (old.owner_id, old.id, 'project', 'deleted', old.name);
    end if;
  end if;
  return null;
end $$;

create or replace function public.log_service_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_owner      uuid;
  v_project_id uuid;
  v_name       text;
begin
  if tg_op = 'DELETE' then
    v_project_id := old.project_id; v_name := old.name;
  else
    v_project_id := new.project_id; v_name := new.name;
  end if;
  select p.owner_id into v_owner from public.projects p
  join auth.users u on u.id = p.owner_id
  where p.id = v_project_id;
  if v_owner is null then
    return null;
  end if;
  insert into public.activity (owner_id, project_id, kind, action, subject)
  values (v_owner, v_project_id, 'service',
          case tg_op when 'INSERT' then 'created' when 'DELETE' then 'deleted' else 'updated' end,
          v_name);
  return null;
end $$;
