import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScopedUatProducts } from '../server/app-access.js';
import { financeUatUser, financeUatOrganization } from '../server/finance-scoped-uat.js';

const now = Date.parse('2026-12-16T12:30:00+08:00');
const env = {
  VERCEL_ENV:'preview', MYOPS_ENVIRONMENT:'staging', MYOPS_USE_ISOLATED_STAGING:'true',
  VERCEL_GIT_COMMIT_REF:'uat/opsflow-staging-extra-signing',
  VERCEL_BRANCH_URL:'southerndotcom-website-git-uat-opsfl-e7e4f9-mohd-syaiful-nizam1.vercel.app',
  VERCEL_GIT_COMMIT_SHA:'a'.repeat(40), MYOPS_OPSFLOW_UAT_PREVIEW_SHA:'a'.repeat(40),
  MYOPS_APP_URL_OPSFLOW:'https://opsflow-staging-git-uat-opsflow-stag-57dcfc-mohd-syaiful-nizam1.vercel.app',
  MYOPS_OPSFLOW_SCOPED_UAT_ENABLED:'true',
  MYOPS_OPSFLOW_UAT_START:'2026-12-16T12:00:00+08:00',
  MYOPS_OPSFLOW_UAT_END:'2026-12-17T01:30:00+08:00',
};
function client(role='staff', grant=true) {
  const tables = {
    myops_products:[{slug:'opsflow',launch_status:'live'}],
    myops_memberships:[{user_id:financeUatUser,organization_id:financeUatOrganization,role,status:'active'}],
    myops_subscriptions:[],
    myops_app_grants:grant?[{user_id:financeUatUser,organization_id:financeUatOrganization,product_slug:'opsflow'}]:[],
    myops_profiles:[{user_id:financeUatUser,account_type:'personal'}],
  };
  return { from(name) {
    let rows = tables[name] || [];
    const q = {
      select() { return q; },
      eq(key,value) { rows = rows.filter(row => row[key] === value); return q; },
      limit(n) { rows = rows.slice(0,n); return q; },
      maybeSingle() { return Promise.resolve({data:rows[0] || null,error:null}); },
      then(ok,bad) { return Promise.resolve({data:rows,error:null}).then(ok,bad); },
    };
    return q;
  } };
}
test('only the scoped OpsFlow product is returned', async () => {
  assert.deepEqual(await loadScopedUatProducts(client(),financeUatUser,now,env),{opsflow:'active'});
});
for (const [name, fixture, user, time, config] of [
  ['wrong role',client('admin'),financeUatUser,now,env],
  ['missing grant',client('staff',false),financeUatUser,now,env],
  ['wrong user',client(),'other',now,env],
  ['production',client(),financeUatUser,now,{...env,VERCEL_ENV:'production'}],
  ['expired',client(),financeUatUser,Date.parse('2026-12-17T01:31:00+08:00'),env],
]) test(name+' denied', async () => {
  assert.deepEqual(await loadScopedUatProducts(fixture,user,time,config),{});
});
