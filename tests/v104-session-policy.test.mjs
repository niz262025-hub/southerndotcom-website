import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('V104 session policy: no absolute cap, idle, ownership, revocation and organization remain enforced', async () => {
  const db = new PGlite();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0].value;
  const user = '00000000-0000-4000-8000-000000000001';
  const login = '00000000-0000-4000-8000-000000000002';
  const session = '00000000-0000-4000-8000-000000000003';
  const org = '00000000-0000-4000-8000-000000000004';
  try {
    await db.exec(`create table public.myops_login_sessions(id uuid, user_id uuid, created_at timestamptz, last_activity_at timestamptz, revoked_at timestamptz, ended_reason text);
      create table public.myops_app_sessions(id uuid, user_id uuid, app_id text, product_slug text, login_session_id uuid, organization_id uuid, created_at timestamptz, last_activity_at timestamptz, revoked_at timestamptz, ended_reason text);
      create table public.myops_app_audit(app_id text,event text,reason_code text);
      create table public.myops_memberships(user_id uuid, organization_id uuid, status text);`);
    await db.exec(`create function public.myops_login_live(uuid,uuid) returns boolean language sql as $$ select interval '12 hours' > interval '0' $$;
      create function public.myops_validate_app_session(uuid,text,text,boolean) returns jsonb language sql as $$ select to_jsonb('12 hours'::text) $$;
      create function public.myops_validate_org_app_session(uuid,text,text,boolean) returns jsonb language sql as $$ select to_jsonb('12 hours'::text) $$;
      create function public.myops_sweep_logins(integer) returns jsonb language sql as $$ select to_jsonb('12 hours'::text) $$;`);
    await db.exec(readFileSync(new URL('../supabase/candidates/session-policy-candidate.sql', import.meta.url), 'utf8'));
    await db.query("insert into myops_login_sessions values($1,$2,now()-interval '13 hours',now(),null,null)", [login,user]);
    await db.query("insert into myops_app_sessions values($1,$2,'opsp','opsp',$3,$4,now()-interval '13 hours',now(),null,null)", [session,user,login,org]);
    await db.query("insert into myops_memberships values($1,$2,'active')", [user,org]);
    const live = (u=user) => one('select myops_login_live($1,$2) value', [login,u]);
    const validate = () => one("select myops_validate_org_app_session($1,'opsp','opsp',false) value", [session]);
    assert.equal(await live(), true);
    assert.equal(await live('00000000-0000-4000-8000-000000000099'), false);
    assert.equal((await validate()).active, true);
    await db.exec("update myops_memberships set status='inactive'");
    assert.equal((await validate()).active, false);
    await db.exec("update myops_app_sessions set revoked_at=null, ended_reason=null; update myops_memberships set status='active'; update myops_login_sessions set last_activity_at=now()-interval '16 minutes'");
    assert.equal(await live(), false);
    assert.equal((await validate()).active, false);
    await db.exec("update myops_app_sessions set revoked_at=null, ended_reason=null; update myops_login_sessions set last_activity_at=now(), revoked_at=now()");
    assert.equal(await live(), false);
    assert.equal((await validate()).active, false);
  } finally { await db.close(); }
});
