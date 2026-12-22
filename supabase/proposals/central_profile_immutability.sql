-- Apply through a reviewed migration after staging validation.
begin;

create or replace function public.myops_preserve_profile_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.account_type is distinct from old.account_type
     or new.user_id is distinct from old.user_id then
    raise exception 'Registered profile identity cannot be changed' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.myops_preserve_profile_identity() from public, anon, authenticated;
revoke insert, update, delete, truncate on public.myops_profiles from public, anon, authenticated;

drop trigger if exists myops_preserve_profile_identity on public.myops_profiles;
create trigger myops_preserve_profile_identity
before update on public.myops_profiles
for each row execute function public.myops_preserve_profile_identity();

commit;
