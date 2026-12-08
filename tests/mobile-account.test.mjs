import test from 'node:test';
import assert from 'node:assert/strict';
import { createMobileAccountHandler } from '../api/mobile-auth/me.js';

const env = { VERCEL_ENV: 'preview', MYOPS_ENVIRONMENT: 'staging',
  MYOPS_USE_ISOLATED_STAGING: 'true', VITE_SUPABASE_URL: 'https://wengxxiqwtosirealghx.supabase.co',
  MYOPS_ENABLE_MOBILE_TOKEN_ISSUANCE: 'true', MYOPS_SERVICE_ROLE_KEY: 'sb_secret_fixture' };

async function request({ authorization, active = true, workspaces = ['workspace-a'] } = {}) {
  let code;
  let body;
  const handler = createMobileAccountHandler({
    env,
    clientFactory: () => ({
      rpc: async (name) => {
        assert.equal(name, 'myops_mobile_verify_access');
        return { data: active ? [{ mobile_session_id: 'session-a', mobile_user_id: 'user-a', login_session_id: 'login-a' }] : [] };
      },
      from: (name) => ({
        select: () => ({ eq: (key, id) => {
          assert.equal(key, 'user_id');
          assert.equal(id, 'user-a');
          return name === 'myops_profiles'
            ? { maybeSingle: async () => ({ data: { account_type: 'business' } }) }
            : { eq: (column, status) => {
              assert.deepEqual([column, status], ['status', 'active']);
              return { limit: async () => ({ data: workspaces.map(organization_id => ({ organization_id })) }) };
            } };
        } }),
      }),
    }),
    loadProducts: async (_, id) => {
      assert.equal(id, 'user-a');
      return { opshr: 'active', opsfinance: 'coming_soon' };
    },
  });
  await handler({ method: 'GET', headers: { authorization }, query: { organization_id: 'other-tenant' } }, {
    setHeader() {}, status(value) { code = value; return this; }, json(value) { body = value; },
  });
  return { code, body };
}

const bearer = 'Bearer ' + 'a'.repeat(43);

test('mobile account denies missing bearer or a bearer rejected by the durable verifier', async () => {
  assert.equal((await request()).code, 401);
  assert.equal((await request({ authorization: bearer, active: false })).code, 401);
});

test('mobile account binds workspace and entitlement to verified identity, ignoring client workspace', async () => {
  assert.deepEqual(await request({ authorization: bearer }), {
    code: 200,
    body: { active: true, user_id: 'user-a', account_type: 'business',
      workspace: { organization_id: 'workspace-a' },
      products: { opshr: 'active', opsfinance: 'coming_soon' } },
  });
  assert.equal((await request({ authorization: bearer, workspaces: [] })).code, 403);
  assert.equal((await request({ authorization: bearer, workspaces: ['workspace-a', 'workspace-b'] })).code, 403);
});
