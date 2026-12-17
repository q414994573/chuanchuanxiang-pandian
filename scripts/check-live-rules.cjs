'use strict';
// Read-only. Run in an already authenticated Cloud Shell, before and after the
// catalogue rollout: node scripts/check-live-rules.cjs --expect=149 (or 150).
// No rules publishing, document access, credential files or raw source logging.
const {readFileSync}=require('node:fs');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {join}=require('node:path');
const hashes={
 149:'06a607d406c836e70640592e704e4a8ed60027eaf864da19a5440f82b944a5fe',
 150:'8e989f9e05a466e4e3dc0032285dd0a8c63afab6f140525d78916a38f93fd506',
 151:'66f6dadd044fb2b515601909e95a873e958d740c74091f53d305179cd2f334a7'
};
const digest=text=>createHash('sha256').update(text).digest('hex');
function expected(version) {
 if(![149,150,151].includes(version))throw Error('Choose a reviewed catalogue version 149, 150 or 151.');
 let target=readFileSync(join(__dirname,'..','firestore.release.rules'),'utf8');
 if(digest(target)!==hashes[151])throw Error('Unreviewed catalogue release file.');
 for(let n=151;n>version;n--){
  target=target.replace(new RegExp('\\(d\\.units\\.size\\(\\) == '+n+' && .*?\\) \\|\\| ','g'),'')
   .replace('request.resource.data.pos < '+n,'request.resource.data.pos < '+(n-1));
  if(digest(target)!==hashes[n-1])throw Error('Unreviewed change to the existing deployment profile.');
 }
 return target;
}
const project='projects/chuanchuanxiang-order';
const release=project+'/releases/cloud.firestore';
async function compare(version,read) {
 const file=expected(version);
 const before=await read(release);
 if(before.name!==release || !/^projects\/chuanchuanxiang-order\/rulesets\/[a-zA-Z0-9_-]+$/.test(before.rulesetName) || !before.updateTime)
  throw Error('Unexpected release metadata.');
 const rules=await read(before.rulesetName);
 const files=rules.source?.files;
 if(rules.name!==before.rulesetName || !Array.isArray(files) || files.length!==1 || typeof files[0]?.content!=='string')
  throw Error('Unexpected Firestore source.');
 const after=await read(release);
 if(before.name!==after.name || before.rulesetName!==after.rulesetName || before.updateTime!==after.updateTime)
  throw Error('Live release changed during verification.');
 const actual=files[0].content;
 if(actual!==file)throw Error('Live rules differ. Stop rollout. Actual SHA-256 '+digest(actual));
 return {catalogue:version,sha256:digest(actual),bytes:Buffer.byteLength(actual),updateTime:after.updateTime};
}
async function main(){
 const arg=process.argv[2];
 if(process.argv.length!==3||!/^--expect=(149|150|151)$/.test(arg))throw Error('Usage: node scripts/check-live-rules.cjs --expect=149|150|151');
 let token;
 try{token=execFileSync('gcloud',['auth','print-access-token','--quiet'],{
  encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:20000
 }).trim();}catch{throw Error('Google Cloud session unavailable.');}
 if(!token)throw Error('Google Cloud session unavailable.');
 const result=await compare(Number(arg.split('=')[1]),async name=>{
  let res;
  try{
   res=await fetch('https://firebaserules.googleapis.com/v1/'+name,{
    method:'GET',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+token}
   });
  }catch{throw Error('Firebase Rules API read failed.');}
  if(!res.ok)throw Error('Firebase Rules API HTTP '+res.status);
  try{return await res.json();}catch{throw Error('Invalid Firebase Rules response.');}
 });
 console.log('Verified active Firestore rules',JSON.stringify(result));
}
module.exports={compare,expected};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
