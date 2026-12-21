'use strict';
// Run the same groups independently on CI or all in sequence locally.
// Only --publish can push, and it always runs every group first.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const args=process.argv.slice(2);
const groups=['build','business','cloud','chromium','webkit','cold'];
const publish=args.length===1&&args[0]==='--publish';
if(!publish&&args.some(x=>!groups.includes(x)))throw Error('Unknown check group');
process.chdir(path.join(__dirname,'..'));
function git(...opts){
 const r=spawnSync('git',opts,{encoding:'utf8'});
 if(r.status!==0)throw Error('Git check failed');
 return r.stdout.trim();
}
const rev=git('rev-parse','HEAD');
function fingerprint(){
 const hash=createHash('sha256');
 for(const name of git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(Boolean).sort()){
  if(!fs.existsSync(name))throw Error('Missing '+name);
  hash.update(name+'\0').update(createHash('sha256').update(fs.readFileSync(name)).digest());
 }
 return hash.digest('hex');
}
function clean(){
 if(git('status','--porcelain')||git('rev-parse','HEAD')!==rev)throw Error('Publish only a clean, unchanged commit');
}
if(publish)clean();
const start=fingerprint(),failures=[];
const output=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-reliability-'));
console.log('Source',rev,start,'Reports',output);
function check(program,params,env={}){
 const title=[program,...params].join(' ');
 const begin=Date.now();
 console.log('RUN',title);
 const result=spawnSync(program,params,{env:{...process.env,CI:'true',...env},stdio:'inherit',timeout:1200000});
 if(result.status!==0){failures.push(title);console.error('FAIL',title,result.error?.message||result.signal||result.status);}
 else console.log('OK',title,Date.now()-begin);
}
const npm=(...a)=>check('npm',a);
const emulate=(id,test,env={})=>check('node_modules/.bin/firebase',['emulators:exec','--only','firestore','--project','demo-'+id,'node '+test],env);
const browser=(engine,spec)=>{
 const dir=path.join(output,engine,path.basename(spec));fs.mkdirSync(dir,{recursive:true});
 check('node',[spec],{CCX_BROWSER_ENGINE:engine,CCX_BROWSER_OUTPUT:dir,CCX_FEEDBACK_OUTPUT:dir});
};
for(const group of publish||!args.length?groups:args){
 if(group==='build'){
  npm('run','build:candidate');
  check('node',['scripts/check-site-assets.cjs']);
  check('node',['scripts/phase3-rules.cjs']);
  check('node',['scripts/chat-rules.cjs']);
  if(start!==fingerprint())throw Error('Generated resources differ from the candidate');
 }else if(group==='business'){
  npm('test');
  npm('run','test:order-sequences');
  check('node',['--test','tests/order-audit/independent-v88.cjs','tests/order-audit/session-isolation-v88.cjs','tests/last-held.audit.cjs','tests/supplier-copies.audit.cjs']);
  npm('test','--prefix','notifications');
  npm('run','test:edge','--prefix','notifications');
 }else if(group==='cloud'){
  for(const name of ['rules','shared','shared-view','shared-transitions','supplier-rehearsal','order-receipts'])npm('run','test:'+name);
  for(const mode of ['',' --capacity'])emulate('ccx-catalog-versions','tests/catalog-versions.test.mjs'+mode);
  emulate('ccx-trace','tests/trace-accounts.mjs');
  emulate('strict-ccx','tests/strict-count.mjs');
  for(const profile of ['candidate','clock','proof'])emulate('ccx-phase3','tests/phase3-rules.mjs '+profile);
  for(const rules of ['firestore.rules','firestore.chat.rules'])emulate('ccx-order-notifications','notifications/three-account-flow.mjs',{CCX_RULES:rules});
  emulate('ccx-message-reads','tests/message-reads.mjs');
  for(const rules of ['firestore.rules','firestore.release.rules','firestore.chat.rules'])emulate('ccx-history','tests/history-vault.mjs',{CCX_RULES:rules});
 }else if(group==='cold')browser('webkit','tests/opening-cold.audit.cjs');
 else{
  const files=fs.readdirSync('tests').filter(f=>f.endsWith('.browser.cjs')).sort();
  if(!files.length)throw Error('Browser checks missing');
  // Each check belongs to exactly one part. Local and --publish runs always
  // cover all files unless a single browser group was explicitly requested.
  const part=process.env.CCX_MOBILE_PART;
  if(part&&(publish||args.length!==1))throw Error('Partial checks are limited to one browser group');
  const split=require('./mobile-parts.cjs');
  for(const spec of split([...files,'independent-v88.mobile.cjs'],part))browser(group,'tests/'+spec);
 }
}
if(failures.length)throw Error('Release blocked. '+JSON.stringify(failures));
if(start!==fingerprint()||git('rev-parse','HEAD')!==rev)throw Error('Source changed during checks');
console.log('PASS',start,publish||!args.length?'all groups':args);
if(publish){
 clean();
 git('push','origin',rev+':refs/heads/main');
 if(!git('ls-remote','origin','refs/heads/main').startsWith(rev+'\t'))throw Error('Published commit unverified');
}
