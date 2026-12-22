-- Candidate only. Verify live function definitions and grants before staging.
begin;

-- Stop if the expected previous policy is absent. Compare full live definitions and ACLs separately.
do $guard$
declare signature text; fn regprocedure;
begin
  foreach signature in array array[
    'public.myops_login_live(uuid,uuid)',
    'public.myops_validate_app_session(uuid,text,text,boolean)',
    'public.myops_validate_org_app_session(uuid,text,text,boolean)',
    'public.myops_sweep_logins(integer)'
  ] loop
    fn := to_regprocedure(signature);
    if fn is null or position('12 hours' in pg_get_functiondef(fn)) = 0 then
      raise exception 'Unexpected existing session policy for %', signature;
    end if;
  end loop;
end $guard$;

create or replace function public.myops_login_live(p_id uuid, p_user_id uuid)
returns boolean language sql security definer set search_path = '' stable as $$
  select coalesce((select true from public.myops_login_sessions
    where id = p_id and user_id = p_user_id and revoked_at is null
      and last_activity_at > now() - interval '15 minutes'), false);
$$;

CREATE OR REPLACE FUNCTION public.myops_validate_app_session(p_session_id uuid, p_app_id text, p_product_slug text, p_touch boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.myops_app_sessions;
  v_login public.myops_login_sessions;
  v_reason text;
begin
  -- Match central logout's lock order: login first, app second.
  select l.* into v_login from public.myops_login_sessions l
    where l.id = (select s.login_session_id from public.myops_app_sessions s
      where s.id=p_session_id and s.app_id=p_app_id and s.product_slug=p_product_slug)
    for update;
  select * into v_session from public.myops_app_sessions
    where id = p_session_id and app_id = p_app_id and product_slug = p_product_slug for update;
  if not found or v_session.organization_id is not null or v_session.revoked_at is not null then
    return jsonb_build_object('active', false);
  end if;
  if v_login.id is null or v_login.user_id is distinct from v_session.user_id then
    v_reason := 'myops_logout';
  elsif v_login.revoked_at is not null then
    -- A recorded parent revocation takes precedence over elapsed time.
    v_reason := case v_login.ended_reason
      when 'admin' then 'admin_revoked'
      when 'absolute' then 'absolute_expired'
      when 'inactivity' then 'idle_expired'
      else 'myops_logout'
    end;
  elsif v_session.last_activity_at <= now() - interval '15 minutes'
     or v_login.last_activity_at <= now() - interval '15 minutes' then
    v_reason := 'idle_expired';
  end if;
  if v_reason is not null then
    update public.myops_app_sessions set revoked_at = now(), ended_reason = v_reason where id = p_session_id;
    insert into public.myops_app_audit (app_id, event, reason_code)
      values (p_app_id, 'session_revoked',
        case v_reason when 'myops_logout' then 'logout'
          when 'admin_revoked' then 'entitlement_revoked' else v_reason end);
    return jsonb_build_object('active', false);
  end if;
  if coalesce(p_touch, false) then
    -- Only an already-live app/login may extend inactivity.
    if not public.myops_login_touch(v_session.login_session_id, v_session.user_id) then
      return jsonb_build_object('active', false);
    end if;
    update public.myops_app_sessions set last_activity_at = now() where id = p_session_id;
  end if;
  return jsonb_build_object('active', true, 'user_id', v_session.user_id);
end $function$;

CREATE OR REPLACE FUNCTION public.myops_validate_org_app_session(p_session_id uuid, p_app_id text, p_product_slug text, p_touch boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.myops_app_sessions;
  v_login public.myops_login_sessions;
  v_reason text;
begin
  -- Match central logout's lock order: login first, app second.
  select l.* into v_login from public.myops_login_sessions l
    where l.id = (select s.login_session_id from public.myops_app_sessions s
      where s.id=p_session_id and s.app_id=p_app_id and s.product_slug=p_product_slug)
    for update;
  select * into v_session from public.myops_app_sessions
    where id = p_session_id and app_id = p_app_id and product_slug = p_product_slug for update;
  if not found or v_session.revoked_at is not null then
    return jsonb_build_object('active', false);
  end if;
  if v_login.id is null or v_login.user_id is distinct from v_session.user_id then
    v_reason := 'myops_logout';
  elsif v_login.revoked_at is not null then
    -- A recorded parent revocation takes precedence over elapsed time.
    v_reason := case v_login.ended_reason
      when 'admin' then 'admin_revoked'
      when 'absolute' then 'absolute_expired'
      when 'inactivity' then 'idle_expired'
      else 'myops_logout'
    end;
  elsif v_session.last_activity_at <= now() - interval '15 minutes'
     or v_login.last_activity_at <= now() - interval '15 minutes' then
    v_reason := 'idle_expired';
  end if;
  if v_reason is not null then
    update public.myops_app_sessions set revoked_at = now(), ended_reason = v_reason where id = p_session_id;
    insert into public.myops_app_audit (app_id, event, reason_code)
      values (p_app_id, 'session_revoked',
        case v_reason when 'myops_logout' then 'logout'
          when 'admin_revoked' then 'entitlement_revoked' else v_reason end);
    return jsonb_build_object('active', false);
  end if;
  if not exists (
    select 1 from public.myops_memberships m
    where m.user_id = v_session.user_id and m.organization_id = v_session.organization_id
      and m.status = 'active'
  ) then
    update public.myops_app_sessions set revoked_at = now(), ended_reason = 'entitlement_denied'
      where id = p_session_id;
    return jsonb_build_object('active', false);
  end if;
  if coalesce(p_touch, false) then
    -- Only an already-live app/login may extend inactivity.
    if not public.myops_login_touch(v_session.login_session_id, v_session.user_id) then
      return jsonb_build_object('active', false);
    end if;
    update public.myops_app_sessions set last_activity_at = now() where id = p_session_id;
  end if;
  return jsonb_build_object('active', true, 'user_id', v_session.user_id, 'organization_id', v_session.organization_id);
end $function$;

create or replace function public.myops_sweep_logins(p_batch integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_expired integer; v_apps integer; v_tickets integer; v_deleted integer;
  v_retried integer := 0; v_failed integer := 0; r record; v_limit integer := greatest(1, least(coalesce(p_batch, 200), 1000));
begin
  with doomed as (
    select id from public.myops_login_sessions
    where revoked_at is null and last_activity_at <= now() - interval '15 minutes'
    order by last_activity_at limit v_limit for update skip locked)
  update public.myops_login_sessions s set revoked_at = now(), ended_reason = 'inactivity'
    from doomed where s.id = doomed.id;
  get diagnostics v_expired = row_count;
  update public.myops_app_sessions a set revoked_at = now(), ended_reason = 'myops_logout'
    where a.revoked_at is null and a.login_session_id is not null
      and exists (select 1 from public.myops_login_sessions s where s.id = a.login_session_id and s.revoked_at is not null);
  get diagnostics v_apps = row_count;
  update public.myops_app_tickets t set revoked_at = now()
    where t.used_at is null and t.revoked_at is null and t.login_session_id is not null
      and exists (select 1 from public.myops_login_sessions s where s.id = t.login_session_id and s.revoked_at is not null);
  get diagnostics v_tickets = row_count;
  for r in select * from public.myops_revocation_requests
      where completed_at is null and attempts < 20
        and (last_attempt_at is null or last_attempt_at < now() - (interval '1 minute' * power(2, least(attempts, 6))))
      order by created_at limit v_limit for update skip locked loop
    begin
      if r.login_session_id is null then perform public.myops_login_end_all(r.user_id, r.reason);
      else perform public.myops_login_end(r.login_session_id, r.user_id, r.reason); end if;
      update public.myops_revocation_requests
        set attempts = attempts + 1, last_attempt_at = now(), completed_at = now() where id = r.id;
      v_retried := v_retried + 1;
    exception when others then
      update public.myops_revocation_requests set attempts = attempts + 1, last_attempt_at = now() where id = r.id;
      v_failed := v_failed + 1;
    end;
  end loop;
  delete from public.myops_login_sessions
    where (revoked_at < now() - interval '30 days')
       or (revoked_at is null and last_activity_at < now() - interval '30 days');
  get diagnostics v_deleted = row_count;
  delete from public.myops_revocation_requests where completed_at < now() - interval '30 days';
  return jsonb_build_object('expired_logins', v_expired, 'revoked_app_sessions', v_apps,
    'revoked_tickets', v_tickets, 'retried', v_retried, 'retry_failed', v_failed, 'deleted_logins', v_deleted);
end $$;

commit;
