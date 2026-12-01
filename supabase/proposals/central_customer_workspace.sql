create or replace function public.myops_ensure_customer_workspace(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  workspace_id uuid;
  workspace_name text;
  membership_count integer;
begin
  -- Serialize provisioning for this identity and coordinate with user deletion.
  perform 1 from auth.users
    where id = p_user_id and email_confirmed_at is not null for update;
  if not found then
    return 'unverified';
  end if;

  select count(*) into membership_count
    from public.myops_memberships where user_id = p_user_id;
  if membership_count > 1 then
    return 'conflict';
  end if;
  if membership_count = 1 then
    if exists (select 1 from public.myops_memberships
               where user_id = p_user_id and status = 'active') then
      return 'existing';
    end if;
    return 'conflict';
  end if;

  -- Existing ownership requires reconciliation before another workspace can be created.
  if exists (select 1 from public.myops_organizations where owner_user_id = p_user_id) then
    return 'conflict';
  end if;

  select coalesce(nullif(btrim(display_name), ''), 'My Workspace') into workspace_name
    from public.myops_profiles where user_id = p_user_id;
  if not found then
    return 'missing_profile';
  end if;

  insert into public.myops_organizations (name, owner_user_id)
    values (workspace_name, p_user_id) returning id into workspace_id;
  insert into public.myops_memberships (organization_id, user_id, role, status)
    values (workspace_id, p_user_id, 'admin', 'active');
  return 'created';
end;
$$;

revoke all on function public.myops_ensure_customer_workspace(uuid) from public, anon, authenticated;
grant execute on function public.myops_ensure_customer_workspace(uuid) to service_role;
