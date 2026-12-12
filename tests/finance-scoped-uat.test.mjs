import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financeUatBranch, financeUatEntitled, financeUatGrantActive, financeUatOrganization, financeUatUser } from '../server/finance-scoped-uat.js';

const host = 'central-finance-uat.vercel.app';
const env = {
  VERCEL_ENV: 'preview', MYOPS_ENVIRONMENT: 'staging', MYOPS_USE_ISOLATED_STAGING: 'true',
  VERCEL_GIT_COMMIT_REF: financeUatBranch, VERCEL_BRANCH_URL: host,
  MYOPS_FINANCE_SCOPED_UAT_PREVIEW_HOST: host,
};
const scope = { userId: financeUatUser, organizationId: financeUatOrganization, product: 'opsfinance' };

test('requires the exact scope without a temporary entitlement window', () => {
  for (const product of ['opsfinance', 'opsp', 'opshr', 'opsrental', 'opsflow']) {
    assert.equal(financeUatGrantActive(env, { ...scope, product }), true);
  }
  for (const override of [{ userId: 'other' }, { organizationId: 'other' }, { product: 'opswms' }]) {
    assert.equal(financeUatGrantActive(env, { ...scope, ...override }), false);
  }
  for (const override of [{ VERCEL_ENV: 'production' }, { MYOPS_ENVIRONMENT: 'production' },
    { MYOPS_USE_ISOLATED_STAGING: 'false' }, { VERCEL_GIT_COMMIT_REF: 'main' },
    { VERCEL_BRANCH_URL: 'other.vercel.app' }]) {
    assert.equal(financeUatGrantActive({ ...env, ...override }, scope), false);
  }
});

test('requires trusted Personal profile, active staff membership, Finance grant and live catalog', () => {
  const rows = {
    profile: { account_type: 'personal' },
    membership: [{ organization_id: financeUatOrganization, role: 'staff' }],
    grants: [{ organization_id: financeUatOrganization, product_slug: 'opsfinance' }],
    catalog: [{ slug: 'opsfinance', launch_status: 'live' }],
  };
  assert.equal(financeUatEntitled(env, scope, rows), true);
  for (const override of [{ profile: { account_type: 'business' } }, { membership: [] }, { grants: [] },
    { catalog: [{ slug: 'opsfinance', launch_status: 'coming_soon' }] }]) {
    assert.equal(financeUatEntitled(env, scope, { ...rows, ...override }), false);
  }
});
