-- Sign in with GitHub or Google: those accounts carry their name as full_name, name or user_name
-- instead of the display_name the sign-up form sends, so the new profile uses them too.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'user_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'User'), 80)
  );
  return new;
end $$;
