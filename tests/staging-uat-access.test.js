import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingUatContext, loadStagingUatGrant, loadStagingUatGrantForUser } from '../server/staging-uat-access.js';

const env = { VERCEL_ENV:'preview', MYOPS_ENVIRONMENT:'staging', MYOPS_USE_ISOLATED_STAGING:'true',
  VERCEL_BRANCH_URL:'southerndotcom-website-git-fix-stagi-3dae88-mohd-syaiful-nizam1.vercel.app',
  MYOPS_ORGANIZATION_BOUND_PRODUCTS:'opsflow' };
const now = Date.parse('2026-12-21T07:00:00Z');
function db(overrides = {}) {
  const tables = {
    myops_staging_uat_grants: [{id:'grant',user_id:'a',organization_id:'org',product_slug:'opsflow',environment:'staging',starts_at:'2026-12-21T06:00:00.000Z',expires_at:'2026-12-21T08:00:00.000Z',revoked_at:null}],
    myops_memberships: [{user_id:'a',organization_id:'org',status:'active'}],
    myops_products: [{slug:'opsflow',launch_status:'live'}], ...overrides
  };
  return {from(name) {
    let rows = [...(tables[name] || [])], limit = Infinity;
    const q = { select(){return q;}, eq(k,v){rows=rows.filter(r=>r[k]===v);return q;},
      is(k,v){return q.eq(k,v);}, lte(k,v){rows=rows.filter(r=>r[k]<=v);return q;},
      gt(k,v){rows=rows.filter(r=>r[k]>v);return q;},limit(n){limit=n;return q;},
      maybeSingle(){return Promise.resolve({data:rows.length===1?rows[0]:null,error:rows.length>1?true:null});},
      then(resolve){return Promise.resolve({data:rows.slice(0,limit),error:null}).then(resolve);} };
    return q;
  }};
}
test('only isolated designated Preview and OpsFlow', () => {
  assert.equal(stagingUatContext(env,'opsflow'),true);
  for(const e of [{...env,VERCEL_ENV:'production'},{...env,MYOPS_USE_ISOLATED_STAGING:'false'},
    {...env,VERCEL_BRANCH_URL:'other.vercel.app'},{...env,MYOPS_ENVIRONMENT:'production'}])
    assert.equal(stagingUatContext(e,'opsflow'),false);
  assert.equal(stagingUatContext(env,'opsfinance'),false);
});
test('requires exact user, organization, live product and active membership', async () => {
  assert.equal((await loadStagingUatGrant(db(),'a','org','opsflow',now,env)).access_mode,'uat');
  assert.equal(await loadStagingUatGrant(db(),'b','org','opsflow',now,env),null);
  assert.equal(await loadStagingUatGrant(db(),'a','other','opsflow',now,env),null);
  assert.equal(await loadStagingUatGrant(db({myops_memberships:[]}),'a','org','opsflow',now,env),null);
  assert.equal(await loadStagingUatGrant(db({myops_products:[{slug:'opsflow',launch_status:'coming_soon'}]}),'a','org','opsflow',now,env),null);
});
test('expiry, revocation and ambiguous membership deny access', async () => {
  assert.equal(await loadStagingUatGrant(db(),'a','org','opsflow',Date.parse('2026-12-21T08:00:00.000Z'),env),null);
  assert.equal(await loadStagingUatGrant(db({myops_staging_uat_grants:[{user_id:'a',organization_id:'org',product_slug:'opsflow',environment:'staging',starts_at:'2026-12-21T06:00:00.000Z',expires_at:'2026-12-21T08:00:00.000Z',revoked_at:'2026-12-21T06:30:00.000Z'}]}),'a','org','opsflow',now,env),null);
  assert.equal(await loadStagingUatGrantForUser(db({myops_memberships:[{user_id:'a',organization_id:'org',status:'active'},{user_id:'a',organization_id:'other',status:'active'}]}),'a',now,env),null);
});
