import { test } from 'node:test';
import assert from 'node:assert/strict';
import { opsflowUatGrantActive, opsflowUatEntitled } from '../server/opsflow-scoped-uat.js';
import { financeUatUser, financeUatOrganization } from '../server/finance-scoped-uat.js';

const now = Date.parse('2026-12-16T12:30:00+08:00');
const env = {
  VERCEL_ENV: 'preview', MYOPS_ENVIRONMENT: 'staging', MYOPS_USE_ISOLATED_STAGING: 'true',
  VERCEL_GIT_COMMIT_REF: 'uat/opsflow-staging-extra-signing',
  VERCEL_BRANCH_URL: 'southerndotcom-website-git-uat-opsfl-e7e4f9-mohd-syaiful-nizam1.vercel.app',
  VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40), MYOPS_OPSFLOW_UAT_PREVIEW_SHA: 'a'.repeat(40),
  MYOPS_APP_URL_OPSFLOW: 'https://opsflow-staging-git-uat-opsflow-stag-57dcfc-mohd-syaiful-nizam1.vercel.app',
  MYOPS_OPSFLOW_SCOPED_UAT_ENABLED: 'true',
  MYOPS_OPSFLOW_UAT_START: '2026-12-16T12:00:00+08:00',
  MYOPS_OPSFLOW_UAT_END: '2026-12-17T01:30:00+08:00',
};
const scope = { userId: financeUatUser, organizationId: financeUatOrganization, product: 'opsflow', now };
const snapshot = {
  catalog: [{slug:'opsflow',launch_status:'live'}],
  membership: [{organization_id:financeUatOrganization,role:'staff'}],
  grants: [{organization_id:financeUatOrganization,product_slug:'opsflow'}],
  profile: {account_type:'personal'},
};
test('approved scope with matching membership, grant and catalog', () => {
  assert.equal(opsflowUatGrantActive(env, scope, now), true);
  assert.equal(opsflowUatEntitled(env, scope, snapshot), true);
});
for (const [name, override] of [
  ['production',{VERCEL_ENV:'production'}], ['wrong branch',{VERCEL_GIT_COMMIT_REF:'main'}],
  ['wrong host',{VERCEL_BRANCH_URL:'other.vercel.app'}], ['wrong sha',{VERCEL_GIT_COMMIT_SHA:'b'.repeat(40)}],
  ['missing sha',{MYOPS_OPSFLOW_UAT_PREVIEW_SHA:''}], ['not isolated',{MYOPS_USE_ISOLATED_STAGING:'false'}],
  ['disabled',{MYOPS_OPSFLOW_SCOPED_UAT_ENABLED:'false'}], ['wrong destination',{MYOPS_APP_URL_OPSFLOW:'https://other.vercel.app'}],
  ['expired',{MYOPS_OPSFLOW_UAT_END:'2026-12-16T12:29:00+08:00'}],
  ['not started',{MYOPS_OPSFLOW_UAT_START:'2026-12-16T12:31:00+08:00'}],
  ['past key expiry',{MYOPS_OPSFLOW_UAT_END:'2026-12-17T01:36:00+08:00'}],
  ['unbounded',{MYOPS_OPSFLOW_UAT_END:''}],
]) test(name,()=>assert.equal(opsflowUatGrantActive({...env,...override},scope,now),false));
for (const [name, override] of [
  ['wrong user',{userId:'other'}], ['wrong organization',{organizationId:'other'}], ['wrong product',{product:'opsp'}],
]) test(name,()=>assert.equal(opsflowUatGrantActive(env,{...scope,...override},now),false));
for (const [name, override] of [
  ['wrong account',{profile:{account_type:'business'}}], ['missing membership',{membership:[]}],
  ['wrong role',{membership:[{organization_id:financeUatOrganization,role:'admin'}]}],
  ['missing grant',{grants:[]}], ['unreleased catalog',{catalog:[{slug:'opsflow',launch_status:'coming_soon'}]}],
]) test(name,()=>assert.equal(opsflowUatEntitled(env,scope,{...snapshot,...override}),false));
