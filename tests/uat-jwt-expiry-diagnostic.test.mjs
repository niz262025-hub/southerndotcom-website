import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthHandler, signActivity, signIdentity, signLogin } from '../server/auth.js';

const host = 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app';
const origin = 'https://' + host;
const secret = 'test-only-secret-not-for-deployment-'.repeat(2);
const uid = 'test-user-a';
const lid = '7c1f0a52-3b6e-4d58-9a41-0e2d5b8c9f13';
const now = 1800000000000;
const env = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: host, MYOPS_ENVIRONMENT: 'staging',
  MYOPS_USE_ISOLATED_STAGING: 'true', VITE_SUPABASE_URL: 'https://wengxxiqwtosirealghx.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture', MYOPS_SESSION_SECRET: secret };
const user = { id: uid, email: 'test@example.test', email_confirmed_at: '2026-01-01' };
const expired = { status: 403, code: 'bad_jwt', message: 'invalid JWT: token is expired' };

async function call({ error = null, age = 0, live = true, uat = true, overrides = {} } = {}) {
  const observed = [];
  const client = { auth: { getUser: async token => {
    observed.push(token);
    return error ? { data: { user: null }, error } : { data: { user }, error: null };
  } }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }) };
  const access = { loginLive: async () => live, touchLogin: async () => true,
    revokeUserSessions: async () => true };
  const cookie = [
    '__Host-myops-access=opaque-test-fixture',
    '__Host-myops-activity=' + signActivity(secret, now - age),
    '__Host-myops-identity=' + signIdentity(secret, uid, now - age),
    '__Host-myops-login=' + signLogin(secret, uid, lid, now - age)
  ].join('; ');
  const req = { method: 'POST', headers: { host, origin, 'content-type': 'application/json', cookie },
    body: { action: 'account', uatExpiry: uat } };
  const res = { headers: {}, setHeader(k,v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await createAuthHandler({ env: { ...env, ...overrides }, now: () => now,
    clientFactory: () => client, appAccessFactory: () => access, diagnostic: () => {} })(req, res);
  return { ...res, observed };
}

test('valid provider identity is accepted using the original opaque credential', async () => {
  const r = await call();
  assert.equal(r.code, 200);
  assert.deepEqual(r.observed, ['opaque-test-fixture']);
});
test('explicit provider expiry is diagnosed only with a live signed login', async () => {
  const r = await call({ error: expired });
  assert.equal(r.code, 401);
  assert.equal(r.data.reason, 'jwt_expired');
  assert.deepEqual(r.observed, ['opaque-test-fixture']);
});
test('inactivity, revoked login and generic invalid JWT are not labelled expiry', async () => {
  for (const options of [
    { age: 16 * 60_000, live: false }, { error: expired, age: 16 * 60_000 },
    { error: expired, live: false }, { error: { ...expired, message: 'invalid JWT signature' } },
    { error: { ...expired, code: 'other' } }, { error: expired, uat: false }
  ]) {
    const r = await call(options);
    assert.equal(r.code, 401);
    assert.notEqual(r.data.reason, 'jwt_expired');
  }
});
test('production cannot emit the staging-only diagnostic', async () => {
  const r = await call({ error: expired, overrides: { VERCEL_ENV: 'production' } });
  assert.notEqual(r.data?.reason, 'jwt_expired');
});
