'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const root='https://q414994573.github.io/chuanchuanxiang-pandian/',backup='https://ccx-standby-414994573.pages.dev/';
const hash=b=>createHash('sha256').update(b).digest('hex');
function expectations(main,standby){
 const rows=[];
 const add=(base,url,file)=>rows.push({url:base+url,sha:hash(fs.readFileSync(path.join(base===root?main:standby,file)))});
 for(const file of [...require('../scripts/site-files.cjs'),'ordering/rescue.html']){
  add(root,file.replace(/index\.html$/,''),file);
  if(file==='ordering/index.html')add(root,file,file);
 }
 const manifest=JSON.parse(fs.readFileSync(path.join(main,'ordering/phone-service.js'),'utf8').match(/^const shellManifest=(.*);$/m)[1]);
 for(const [ref,sha] of Object.entries(manifest.digests))if(ref.includes('?'))rows.push({url:new URL(ref,root+'ordering/').href,sha});
 for(const file of ['index.html','ordering/index.html','ordering/firebase-config.json','assets/storefront.jpg','redesign-preview/logo.jpg','catalog-legacy.json','ordering/assets/icons/apple-touch-v67.png'])add(backup,file.replace(/index\.html$/,''),file);
 for(const file of require('../scripts/intro-files.cjs')){
  const sha=hash(fs.readFileSync(path.join(main,file)));
  if(hash(fs.readFileSync(path.join(standby,file)))!==sha)throw Error('Different opening on standby: '+file);
  rows.push({url:backup+file,sha});
 }
 for(const sha of new Set(Object.values(manifest.digests)))rows.push({url:backup+'recovery/'+sha+'.bin',sha,mirror:true});
 rows.push({url:backup+'bridge/health'});
 return rows;
}
async function check(row,get=fetch){
 const r=await get(row.url,{redirect:'error',signal:AbortSignal.timeout(18000),cache:'no-store'});
 if(r.status!==200)throw Error('HTTP '+r.status);
 if(row.mirror&&!['*',new URL(root).origin].includes(r.headers.get('access-control-allow-origin')))throw Error('Mirror CORS unavailable');
 const b=Buffer.from(await r.arrayBuffer());
 if(!b.length||!b.toString('utf8').trim())throw Error('empty response');
 if(row.sha&&hash(b)!==row.sha)throw Error('content mismatch expected='+row.sha.slice(0,16)+' received='+hash(b).slice(0,16));
 if(!row.sha&&JSON.parse(b.toString()).version!=='order10')throw Error('unexpected API version');
 const mime=r.headers.get('content-type')||'',p=new URL(row.url).pathname;
 if(p.endsWith('.mp4')&&!/^video\/mp4(?:\s*;|$)/i.test(mime))throw Error('unexpected video content type');
 if((p.endsWith('/')||p.endsWith('.html'))&&!mime.includes('text/html')||p.endsWith('.js')&&!/javascript|ecmascript/.test(mime)||p.endsWith('.css')&&!mime.includes('text/css'))throw Error('unexpected content type');
}
async function run(rows,get=fetch,wait=ms=>new Promise(ok=>setTimeout(ok,ms))){
 const failed=[];
 async function task(){
  while(rows.length){
   const row=rows.shift();
   for(let i=0;i<3;i++){
    try{await check(row,get);break;}
    catch(err){if(i===2)failed.push(row.url+' '+err.message);else await wait(6000*(i+1));}
   }
  }
 }
 await Promise.all(Array.from({length:8},task));return failed;
}
module.exports={expectations,check,run};
if(require.main===module)(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-watch-'));
 try{
  const main=path.join(tmp,'main'),standby=path.join(tmp,'standby');
  require('node:child_process').execFileSync(process.execPath,['scripts/site-files.cjs',main]);
  require('./standby.cjs')(standby);
  const rows=expectations(main,standby),total=rows.length;
  const groups=[['primary',root],['standby',backup]];
  const failed=(await Promise.all(groups.map(async ([label,base])=>{
   const group=rows.filter(r=>r.url.startsWith(base)),count=group.length;
   if(!count)throw Error('Missing '+label+' checks');
   const errors=await run(group);
   console.log(new Date().toISOString(),label,count-errors.length+'/'+count);
   return errors;
  }))).flat();
  for(const reason of failed)console.error('::error::'+reason);
  console.log(new Date().toISOString(),total-failed.length+'/'+total,'public checks');
  if(failed.length)process.exitCode=1;
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
})();
