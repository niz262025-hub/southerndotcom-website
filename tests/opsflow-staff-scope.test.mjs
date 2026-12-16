import test from 'node:test';
import assert from 'node:assert/strict';
import {opsflowUatEntitled,opsflowStaffProvisioningAllowed} from '../server/opsflow-scoped-uat.js';
import {financeUatUser as userId,financeUatOrganization as organizationId} from '../server/finance-scoped-uat.js';
const now=Date.parse('2026-12-16T14:30:00+08:00'),sha='a'.repeat(40);
const scope={userId,organizationId,product:'opsflow',now};
const env={VERCEL_ENV:'preview',MYOPS_ENVIRONMENT:'staging',MYOPS_USE_ISOLATED_STAGING:'true',
 VERCEL_GIT_COMMIT_REF:'uat/opsflow-staging-extra-signing',
 VERCEL_BRANCH_URL:'southerndotcom-website-git-uat-opsfl-e7e4f9-mohd-syaiful-nizam1.vercel.app',
 VERCEL_GIT_COMMIT_SHA:sha,MYOPS_OPSFLOW_UAT_PREVIEW_SHA:sha,
 MYOPS_APP_URL_OPSFLOW:'https://opsflow-staging-git-uat-opsflow-stag-57dcfc-mohd-syaiful-nizam1.vercel.app',
 MYOPS_OPSFLOW_SCOPED_UAT_ENABLED:'true',MYOPS_OPSFLOW_UAT_START:'2026-12-16T14:00:00+08:00',
 MYOPS_OPSFLOW_UAT_END:'2026-12-16T15:00:00+08:00',MYOPS_OPSFLOW_UAT_STAFF_PROVISIONING:'true',
 MYOPS_OPSFLOW_UAT_PROVISION_USER_ID:userId,MYOPS_OPSFLOW_UAT_PROVISION_ORGANIZATION_ID:organizationId};
const rows={catalog:[{slug:'opsflow',launch_status:'live'}],membership:[{organization_id:organizationId,role:'staff'}],
 grants:[{organization_id:organizationId,product_slug:'opsflow'}],profile:{account_type:'personal'}};
test('existing Central staff scope and active grant verified',()=>assert.equal(opsflowUatEntitled(env,scope,rows),true));
test('admin/owner/manager role or missing grant cannot authorize staff claim',()=>{
 for(const role of ['admin','manager','owner','cashier'])assert.equal(opsflowUatEntitled(env,scope,{...rows,membership:[{organization_id:organizationId,role}]}),false);
 assert.equal(opsflowUatEntitled(env,scope,{...rows,grants:[]}),false);
});
test('provisioning claim requires exact active scope plus explicit flag',()=>{
 assert.equal(opsflowStaffProvisioningAllowed(env,scope,{uat_workspace_role:'staff'}),true);
 for(const claim of [null,{}, {uat_workspace_role:'admin'}, {uat_workspace_role:'manager'}])
 assert.equal(opsflowStaffProvisioningAllowed(env,scope,claim),false);
 for(const [key,value] of Object.entries({MYOPS_OPSFLOW_UAT_STAFF_PROVISIONING:'false',VERCEL_ENV:'production',
 MYOPS_OPSFLOW_UAT_PROVISION_ORGANIZATION_ID:'wrong',MYOPS_OPSFLOW_UAT_PREVIEW_SHA:'b'.repeat(40),
 MYOPS_OPSFLOW_UAT_END:'2026-12-16T14:29:00+08:00'}))
 assert.equal(opsflowStaffProvisioningAllowed({...env,[key]:value},scope,{uat_workspace_role:'staff'}),false,key);
 assert.equal(opsflowStaffProvisioningAllowed(env,{...scope,product:'opsp'},{uat_workspace_role:'staff'}),false);
});
