import test from 'node:test';
import assert from 'node:assert/strict';
import { allowsUatExpiry } from '../server/uat-expiry.js';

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
