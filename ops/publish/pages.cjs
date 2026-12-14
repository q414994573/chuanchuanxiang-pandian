'use strict';
const {execFileSync}=require('node:child_process');
const project='ccx-standby-414994573';
const repo='q414994573/chuanchuanxiang-pandian';
const api='https://api.cloudflare.com/client/v4/accounts/';
async function current(){
 const response=await fetch('https://api.github.com/repos/'+repo+'/git/ref/heads/main',{
  redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+process.env.GH_TOKEN}});
 if(!response.ok|| (await response.json()).object?.sha!==process.env.GITHUB_SHA)throw Error('Superseded or inaccessible main. Stop.');
}
async function request(suffix='',method='GET'){
 const r=await fetch(api+process.env.CLOUDFLARE_ACCOUNT_ID+'/pages/projects/'+project+suffix,{
  method,redirect:'error',signal:AbortSignal.timeout(25000),
  headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN}});
 if(!r.ok)throw Error('Cloudflare Pages '+method+' status '+r.status);
 const result=await r.json();
 if(!result.success||!result.result)throw Error('Pages operation failed');
 return result.result;
}
function target(info,sha,old){
 const live=info.canonical_deployment;
 if(info.name!==project||!info.production_branch||live?.environment!=='production'||!/^[a-f0-9-]{36}$/.test(live.id))throw Error('Unknown production deployment');
 if(old&&(!/^[a-f0-9-]{36}$/.test(old)||old===live.id||live.deployment_trigger?.metadata?.commit_hash!==sha))throw Error('Production has changed or was never updated. No rollback.');
 return live.id;
}
async function publish(mode,out){
 const {GITHUB_SHA:sha,GITHUB_REF:ref,GITHUB_REPOSITORY:name,CLOUDFLARE_API_TOKEN:token,CLOUDFLARE_ACCOUNT_ID:id}=process.env;
 if(!token||!id||ref!=='refs/heads/main'||name!==repo||!/^[0-9a-f]{40}$/.test(sha))throw Error('Invalid deployment context');
 const info=await request();
 if(mode==='upload'){
  const old=target(info);
  console.log('Previous production deployment',old);
  await current();
  require('node:fs').appendFileSync(process.env.GITHUB_OUTPUT,'previous='+old+'\n');
  const env={...process.env,WRANGLER_SEND_METRICS:'false'};
  delete env.GH_TOKEN;
  execFileSync(__dirname+'/node_modules/.bin/wrangler',['pages','deploy',out,'--project-name',project,'--branch',info.production_branch,'--commit-hash',sha,'--commit-message','Verified storefront '+sha,'--no-bundle'],{stdio:'inherit',env});
 }else if(mode==='confirm'||mode==='rollback'){
  const old=process.env.PREVIOUS;
  if(!old)throw Error('No recovery point');
  const active=target(info,sha,old);
  if(mode==='confirm')console.log('Active production deployment',active);
  else{
   await request('/deployments/'+old+'/rollback','POST');
   if(target(await request())!==old)throw Error('Verify rollback in Pages');
   console.log('Restored',old);
  }
 }else throw Error('Unknown operation');
}
module.exports={target};
if(require.main===module)publish(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
