import test from 'node:test';
import assert from 'node:assert/strict';
import { allowsUatExpiry, isPassiveUatExpiryProbe } from '../server/uat-expiry.js';

test('expiry metadata is limited to the authorized staging UAT branch and identity', () => {
  const env = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'southerndotcom-website-git-work1a-pu-083f2e-mohd-syaiful-nizam1.vercel.app' };
  const email = 'niz2620251@gmail.com';
  assert.equal(allowsUatExpiry(env, true, email), true);
  assert.equal(allowsUatExpiry({ ...env, VERCEL_ENV: 'production' }, true, email), false);
  assert.equal(allowsUatExpiry(env, false, email), false);
  assert.equal(allowsUatExpiry(env, true, 'other@example.test'), false);
  assert.equal(allowsUatExpiry({ ...env, VERCEL_BRANCH_URL: 'other.vercel.app' }, true, email), false);
  assert.equal(allowsUatExpiry({ ...env, VERCEL_BRANCH_URL: 'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app' }, true, email), true);
});

test('passive expiry probes cannot suppress activity outside the authorized staging UAT', () => {
  const env = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'southerndotcom-website-git-work1a-pu-083f2e-mohd-syaiful-nizam1.vercel.app' };
  const email = 'niz2620251@gmail.com';
  const probe = { action: 'account', uatExpiry: true, activity: false };
  assert.equal(isPassiveUatExpiryProbe(probe, env, true, email), true);
  assert.equal(isPassiveUatExpiryProbe(probe, { ...env, VERCEL_ENV: 'production' }, true, email), false);
  assert.equal(isPassiveUatExpiryProbe(probe, env, false, email), false);
  assert.equal(isPassiveUatExpiryProbe(probe, env, true, 'other@example.test'), false);
  assert.equal(isPassiveUatExpiryProbe({ ...probe, action: 'profile' }, env, true, email), false);
  assert.equal(isPassiveUatExpiryProbe({ ...probe, activity: true }, env, true, email), false);
});
