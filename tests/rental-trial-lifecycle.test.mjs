import test from 'node:test';
import assert from 'node:assert/strict';
import {rentalTrialScope,rentalTrialWindow,rentalTrialRecordValid,loadRentalTrialRecord,loadEligibleTrial} from '../server/trial-access.js';
import {trialAction} from '../server/trial-activation.js';
import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {createAppAccess,loadCurrentEntitlements,canonicalRequest} from '../server/app-access.js';
const user='47ac07bb-65a7-44c9-8cb7-9f5b7db6353a', org='012a9f5b-0078-4754-95b4-8ddc4412763d', other='11111111-1111-4111-8111-111111111111';
const until=Date.parse('2026-12-16T18:00:00+08:00'), duration=168*3600000, start=until-600000, expiry=start+duration;
const host='southerndotcom-website-git-fix-opsre-10e558-mohd-syaiful-nizam1.vercel.app', sha='a'.repeat(40);
const env={VERCEL_ENV:'preview',MYOPS_ENVIRONMENT:'staging',MYOPS_USE_ISOLATED_STAGING:'true',
 VITE_SUPABASE_URL:'https://wengxxiqwtosirealghx.supabase.co',MYOPS_ENFORCE_COMMERCIAL_PREVIEW:'true',
 VERCEL_GIT_COMMIT_REF:'fix/opsrental-scoped-logout-uat',VERCEL_BRANCH_URL:host,MYOPS_OPSRENTAL_UAT_PREVIEW_HOST:host,
 VERCEL_GIT_COMMIT_SHA:sha,MYOPS_OPSRENTAL_TRIAL_PREVIEW_SHA:sha,MYOPS_OPSRENTAL_TRIAL_CONTINUATION_UAT:'true',
 MYOPS_ENABLE_STAGING_TRIAL_ACCESS:'true',MYOPS_TRIAL_READY_APPS:'opsrental',MYOPS_OPSRENTAL_TRIAL_UAT_READY:'true',
 MYOPS_ORGANIZATION_BOUND_PRODUCTS:'opsrental',MYOPS_OPSRENTAL_UAT_USER_ID:user,MYOPS_OPSRENTAL_UAT_ORGANIZATION_ID:org,
 MYOPS_OPSRENTAL_UAT_UNTIL:new Date(until).toISOString(),MYOPS_APP_USER_REF_SECRET:'test-only-not-real-credential-000000',
 MYOPS_SERVICE_ROLE_KEY:'sb_secret_test_only_not_real',MYOPS_APP_URL_OPSRENTAL:'https://example.invalid'};
const row={id:other,user_id:user,organization_id:org,started_at:new Date(start).toISOString(),expires_at:new Date(expiry).toISOString(),status:'active',policy_version:1};
function client(initial=row,changes={}){
 let trial=initial;const calls=[];
 const records={myops_memberships:[{organization_id:org,user_id:user,role:'admin',status:'active'}],
 myops_app_grants:[{organization_id:org,user_id:user,product_slug:'opsrental'}],myops_organizations:[{id:org,owner_user_id:user}],
 myops_products:[{slug:'opsrental',launch_status:'live'}],myops_subscriptions:[],myops_lifetime_entitlements:[],...changes};
 return {calls,from(table){let data=table==='myops_trials'?(trial?[trial]:[]):(records[table]??[]); const q={
 select(){return q},eq(k,v){data=data.filter(r=>r[k]===v);return q},in(k,v){data=data.filter(r=>v.includes(r[k]));return q},
 limit(n){data=data.slice(0,n);return q},maybeSingle(){return Promise.resolve({data:data[0]??null,error:null})},
 then(fn){return Promise.resolve({data,error:null}).then(fn)}};return q;},
 async rpc(name,args){calls.push(name);if(name==='myops_trial_state')return {data:trial??{status:'not_started'}};
 if(name==='myops_start_trial'){trial=row;return {data:trial}};if(name==='myops_check_app_rate_limit')return {data:true};
 if(name==='myops_issue_org_app_ticket')return {data:{status:'issued'}};throw new Error(name);}};
}
test('admission is 30 minutes; continuation bounded and no early admission',()=>{
 assert.equal(rentalTrialWindow(env,until-1800001),false);assert.equal(rentalTrialWindow(env,until-1800000),true);
 assert.equal(rentalTrialWindow(env,until-1),true);assert.equal(rentalTrialWindow(env,until),false);
 assert.equal(rentalTrialScope(env,expiry),true);assert.equal(rentalTrialScope(env,until+duration+900000),false);
});
test('exact fixture/branch/config and production denial',()=>{
 for(const [key,val] of Object.entries({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'other',VERCEL_BRANCH_URL:'other',
 VERCEL_GIT_COMMIT_SHA:'b'.repeat(40),MYOPS_OPSRENTAL_TRIAL_CONTINUATION_UAT:'false',MYOPS_ENABLE_STAGING_TRIAL_ACCESS:'false',
 VITE_SUPABASE_URL:'https://wrong.supabase.co',MYOPS_OPSRENTAL_UAT_UNTIL:'invalid',MYOPS_TRIAL_READY_APPS:'opsrental,opsflow'}))
 assert.equal(rentalTrialScope({...env,[key]:val},start),false,key);
 assert.equal(rentalTrialScope(env,start,other),false);assert.equal(rentalTrialScope(env,start,user,other),false);
});
test('stored genuine row required, exact 168h, policy v1, no backdating',async()=>{
 for(const bad of [null,{...row,expires_at:new Date(expiry+1).toISOString()},{...row,policy_version:2},
 {...row,started_at:new Date(until).toISOString(),expires_at:new Date(until+duration).toISOString()},
 {...row,organization_id:other},{...row,user_id:other},{...row,status:'unknown'}])
 assert.equal(rentalTrialRecordValid(bad,env,user,until+1),false);
 assert.equal(await loadEligibleTrial(client(null),user,until+1,env),null);
 assert.equal((await loadEligibleTrial(client(),user,expiry-1,env)).id,row.id);
 assert.equal(await loadEligibleTrial(client(),user,expiry,env),null);
 assert.equal((await loadRentalTrialRecord(client(),user,expiry,env)).id,row.id);
});
test('revoked grant, ownership, role, live catalog, multiple members deny',async()=>{
 for(const changes of [{myops_app_grants:[]},{myops_organizations:[]},{myops_memberships:[{organization_id:org,user_id:user,role:'staff',status:'active'}]},
 {myops_memberships:[{organization_id:org,user_id:user,role:'admin',status:'active'},{organization_id:org,user_id:other,role:'staff',status:'active'}]},
 {myops_products:[{slug:'opsrental',launch_status:'coming_soon'}]}])
 assert.equal(await loadRentalTrialRecord(client(row,changes),user,until+1,env),null);
});
test('status/start: one admission, no restart, post-admission status, no new start',async()=>{
 const c=client(null);const action=(action,now)=>trialAction({client:c,userId:user,loginSessionId:other,action,body:action==='trial_start'?{action,confirm:true}:{action},env,now});
 assert.equal((await action('trial_status',start)).body.canStart,true);
 assert.equal((await action('trial_start',start)).status,200);
 assert.equal((await action('trial_start',start+1)).status,409);
 assert.equal((await action('trial_start',until+1)).status,403);
 assert.equal((await action('trial_status',until+1)).body.canStart,false);
 assert.equal(c.calls.filter(x=>x==='myops_start_trial').length,1);
});
test('portal access derives from stored active trial; no generic paid widening',async()=>{
 assert.equal((await loadCurrentEntitlements(client(),user,expiry-1,env)).opsrental,'active');
 assert.equal((await loadCurrentEntitlements(client(),user,expiry,env)).opsrental,'coming_soon');
 assert.equal((await loadCurrentEntitlements(client(null),user,until+1,env)).opsrental,'coming_soon');
 assert.equal((await loadCurrentEntitlements(client(),user,until+1,{...env,MYOPS_ENABLE_STAGING_TRIAL_ACCESS:'false'})).opsrental,'coming_soon');
});
test('bound ticket issue after admission and expiry rejection',async()=>{
 const issue=async (now,c=client(),orgId=org)=>createAppAccess({env,now:()=>now,adminFactory:()=>c}).issueTicket({userId:user,product:'opsrental',loginSessionId:other,organizationId:orgId,rentalUat:true});
 const active=await issue(until+1);assert.equal(active?.status,200);
 assert.equal((await issue(expiry)).status,403);
 assert.equal((await issue(until+1,client(null))).status,403);
 assert.equal((await issue(until+1,client(),other)).status,403);
});

test('real offline Ed25519 signed redeem and entitlement continuation, trial-expiry revocation and nonce replay',async()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const c=client();const original=c.rpc.bind(c);let clock=until+1,redeemed=false,revoked=false;
 const nonces=new Set(),touches=[];
 c.rpc=async(name,args)=>{
  switch(name){
   case 'myops_get_app_client':return {data:{enabled:true,product_slug:'opsrental',public_key_current:publicKey.export({type:'spki',format:'pem'})}};
   case 'myops_record_app_nonce':{const h=args.p_nonce_hash;if(nonces.has(h))return {data:false};nonces.add(h);return {data:true};}
   case 'myops_redeem_org_app_ticket':if(redeemed)return {data:{status:'denied'}};redeemed=true;return {data:{status:'redeemed',product_slug:'opsrental',user_id:user,session_id:other,organization_id:org}};
   case 'myops_validate_org_app_session':touches.push(args.p_touch);return {data:{active:!revoked,user_id:user,organization_id:org}};
   case 'myops_revoke_app_session':revoked=true;assert.equal(args.p_reason,'entitlement_revoked');return {data:true};
   default:return original(name,args);
  }
 };
 const api=createAppAccess({env,now:()=>clock,adminFactory:()=>c});
 function req(endpoint,body,nonce=randomBytes(16).toString('hex')){
   const timestamp=String(clock),message=canonicalRequest('POST','/api/app/'+endpoint,'opsrental','current',timestamp,nonce,body);
   return {method:'POST',body,headers:{host,'content-type':'application/json','x-myops-app-id':'opsrental','x-myops-key-version':'current',
    'x-myops-timestamp':timestamp,'x-myops-nonce':nonce,'x-myops-signature':sign(null,Buffer.from(message),privateKey).toString('base64url')}};
 }
 async function send(endpoint,request){const res={setHeader(){},status(n){this.statusCode=n;return this},json(v){this.body=v;return this}};
  await api[endpoint](request,res);return res;}
 const redeemedResponse=await send('redeem',req('redeem',{ticket:'x'.repeat(43)}));
 assert.equal(redeemedResponse.statusCode,200);
 assert.equal((await send('redeem',req('redeem',{ticket:'x'.repeat(43)}))).statusCode,401);
 const body={session_id:other,product:'opsrental',organization_id:org,activity:false};
 const passive=req('entitlement',body);
 const entitled=await send('entitlement',passive);
 assert.equal(entitled.statusCode,200);assert.equal(entitled.body.access_mode,'trial');assert.equal(entitled.body.trial.expires_at,row.expires_at);
 assert.deepEqual(touches,[false]);
 assert.equal((await send('entitlement',passive)).statusCode,401);
 assert.equal((await send('entitlement',req('entitlement',{...body,organization_id:user}))).statusCode,403);
 assert.equal((await send('entitlement',req('entitlement',{...body,activity:true}))).statusCode,200);
 assert.equal(touches.at(-1),true);
 clock=expiry;
 assert.equal((await send('entitlement',req('entitlement',body))).statusCode,403);assert.equal(revoked,true);assert.equal(touches.at(-1),false);
});
