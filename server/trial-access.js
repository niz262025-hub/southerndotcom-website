import { projectForEnvironment, STAGING_PROJECT } from './project.js';
import { commercialGateApplies, isCommerciallyReleased } from './commercial-availability.js';
import { effectiveTrialState } from './subscription-plans.js';
export function trialAppsForEnvironment(env={}) {
 if(projectForEnvironment(env)!==STAGING_PROJECT||env.VITE_SUPABASE_URL!==STAGING_PROJECT||env.VERCEL_ENV!=='preview'||env.MYOPS_ENVIRONMENT!=='staging'||env.MYOPS_ENABLE_STAGING_TRIAL_ACCESS!=='true') return [];
 // Finance admission is explicitly gated for integrated staging UAT.
 return [...new Set(String(env.MYOPS_TRIAL_READY_APPS||'').split(',').map(x=>x.trim()))]
  .filter(x => !commercialGateApplies(env) || isCommerciallyReleased(env, x))
  .filter(x=>x==='opsflow'||(x==='opsfinance'&&env.MYOPS_FINANCE_TRIAL_UAT_READY==='true')||(x==='opsp'&&env.MYOPS_OPSPS_TRIAL_UAT_READY==='true'));
}
export async function loadEligibleTrial(client,userId,now,env={}) {
 if(!trialAppsForEnvironment(env).length) {
  const rental = await loadRentalTrialRecord(client,userId,now,env);
  return rental && effectiveTrialState(rental,now)==='active' ? rental : null;
 }
 const result=await client.from('myops_trials').select('id,user_id,organization_id,started_at,expires_at,status,policy_version').eq('user_id',userId).maybeSingle();
 if(result.error) throw new Error('Trial access unavailable');
 const trial=result.data;
 if(!trial||trial.user_id!==userId||trial.policy_version!==1||effectiveTrialState(trial,now)!=='active') return null;
 if(trial.organization_id) {
  const [org,members]=await Promise.all([
   client.from('myops_organizations').select('id').eq('id',trial.organization_id).eq('owner_user_id',userId).maybeSingle(),
   client.from('myops_memberships').select('user_id,role').eq('organization_id',trial.organization_id).eq('status','active')]);
  if(org.error||members.error) throw new Error('Trial company unavailable');
  if(!org.data||members.data?.length!==1||members.data[0].user_id!==userId||members.data[0].role!=='admin') return null;
 }
 return trial;
}

const ADMISSION_MS=30*60_000, TRIAL_MS=168*60*60_000, STATUS_GRACE_MS=15*60_000;
export function rentalTrialScope(env, now, userId=env.MYOPS_OPSRENTAL_UAT_USER_ID, organizationId=env.MYOPS_OPSRENTAL_UAT_ORGANIZATION_ID) {
 const until=Date.parse(env.MYOPS_OPSRENTAL_UAT_UNTIL);
 return projectForEnvironment(env)===STAGING_PROJECT && env.VITE_SUPABASE_URL===STAGING_PROJECT
  && commercialGateApplies(env) && env.VERCEL_GIT_COMMIT_REF==='fix/opsrental-scoped-logout-uat'
  && env.VERCEL_BRANCH_URL==='southerndotcom-website-git-fix-opsre-10e558-mohd-syaiful-nizam1.vercel.app'
  && env.VERCEL_BRANCH_URL===env.MYOPS_OPSRENTAL_UAT_PREVIEW_HOST
  && env.MYOPS_OPSRENTAL_TRIAL_CONTINUATION_UAT==='true'
  && /^[0-9a-f]{40}$/.test(env.MYOPS_OPSRENTAL_TRIAL_PREVIEW_SHA||'')
  && env.VERCEL_GIT_COMMIT_SHA===env.MYOPS_OPSRENTAL_TRIAL_PREVIEW_SHA
  && env.MYOPS_ENABLE_STAGING_TRIAL_ACCESS==='true' && env.MYOPS_TRIAL_READY_APPS==='opsrental'
  && env.MYOPS_OPSRENTAL_TRIAL_UAT_READY==='true'
  && (env.MYOPS_ORGANIZATION_BOUND_PRODUCTS||'').split(',').map(x=>x.trim()).includes('opsrental')
  && env.MYOPS_OPSRENTAL_UAT_USER_ID==='47ac07bb-65a7-44c9-8cb7-9f5b7db6353a'
  && env.MYOPS_OPSRENTAL_UAT_ORGANIZATION_ID==='012a9f5b-0078-4754-95b4-8ddc4412763d'
  && userId===env.MYOPS_OPSRENTAL_UAT_USER_ID && organizationId===env.MYOPS_OPSRENTAL_UAT_ORGANIZATION_ID
  && Number.isFinite(until) && now>=until-ADMISSION_MS && now<until+TRIAL_MS+STATUS_GRACE_MS;
}
export function rentalTrialWindow(env, now) {
 return rentalTrialScope(env,now) && now<Date.parse(env.MYOPS_OPSRENTAL_UAT_UNTIL);
}
export function rentalTrialRecordValid(trial,env,userId,now) {
 if (!trial || !rentalTrialScope(env,now,userId,trial.organization_id)
   || trial.user_id!==userId || trial.policy_version!==1 || !trial.id) return false;
 const start=Date.parse(trial.started_at), end=Date.parse(trial.expires_at), until=Date.parse(env.MYOPS_OPSRENTAL_UAT_UNTIL);
 return Number.isFinite(start) && Number.isFinite(end) && start>=until-ADMISSION_MS && start<until
   && end-start===TRIAL_MS && start<=now && ['active','expired','upgraded'].includes(trial.status);
}
export async function loadRentalTrialRecord(client,userId,now,env={}) {
 if(!await rentalTrialMember(client,env,userId,now)) return null;
 const result=await client.from('myops_trials').select('id,user_id,organization_id,started_at,expires_at,status,policy_version').eq('user_id',userId).maybeSingle();
 if(result.error) throw new Error('Trial access unavailable');
 return rentalTrialRecordValid(result.data,env,userId,now) ? result.data : null;
}
export async function rentalTrialMember(client,env,userId,now) {
 if(!rentalTrialScope(env,now,userId)) return false;
 const org=env.MYOPS_OPSRENTAL_UAT_ORGANIZATION_ID;
 const [members,grant,owner,product]=await Promise.all([
  client.from('myops_memberships').select('user_id,role').eq('organization_id',org).eq('status','active').limit(2),
  client.from('myops_app_grants').select('product_slug').eq('organization_id',org).eq('user_id',userId).eq('product_slug','opsrental').maybeSingle(),
  client.from('myops_organizations').select('id').eq('owner_user_id',userId).limit(2),
  client.from('myops_products').select('launch_status').eq('slug','opsrental').maybeSingle()
 ]);
 return ![members,grant,owner,product].some(r=>r.error) && members.data?.length===1
  && members.data[0].user_id===userId && members.data[0].role==='admin'
  && grant.data?.product_slug==='opsrental' && owner.data?.length===1 && owner.data[0].id===org
  && product.data?.launch_status==='live';
}
