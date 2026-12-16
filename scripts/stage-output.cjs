// Disposable candidate preparation only. This branch must not be merged.
'use strict';
if(process.env.GITHUB_REF!=='refs/heads/release/prep-catalog-1217')throw Error('staging only');
const fs=require('node:fs'),{execFileSync:run}=require('node:child_process');
const cmd=(file,...args)=>run(file,args,{stdio:'inherit'});
if(process.argv[2]==='build'){
 cmd('npm','run','build:candidate');
 cmd('node','scripts/phase3-rules.cjs','--write');
 cmd('node','scripts/check-site-assets.cjs');
 const allowed=['redesign-preview/preview.bundle.js','ordering/index.html','ordering/phone-service.js',
 'firestore.rules','firestore.strict.rules','firestore.phase3.rules','notifications/dist/worker.js'];
 const paths=run('git',['diff','--name-only'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
 for(const p of paths){
  if(!allowed.includes(p))throw Error('Review change in '+p);
  const sha=run('git',['hash-object',p],{encoding:'utf8'}).trim();
  const chunks=fs.readFileSync(p).toString('base64').match(/.{1,6000}/g);
  chunks.forEach((s,i)=>console.log('CCX_ASSET',p,sha,i,chunks.length,s));
 }
 console.log('CCX_DONE',paths.length);
 cmd('node','--test','tests/notice-cleanup.test.cjs','tests/trace-scope-history.test.cjs');
 cmd('npm','test','--prefix','notifications');
}else{
 cmd('npm','run','build:preview');
 cmd('node','scripts/shell.cjs');
 cmd('node','scripts/release-check.cjs',...process.argv.slice(2));
}
