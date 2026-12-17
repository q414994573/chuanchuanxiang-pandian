'use strict';
// Test the actual deployable directory, without contacting Firebase or starting a deploy.
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync,mkdtempSync,rmSync}=require('node:fs');
const path=require('node:path'),{tmpdir}=require('node:os');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),temp=mkdtempSync(path.join(tmpdir(),'ccx-preflight-'));
after(()=>rmSync(temp,{recursive:true,force:true}));
function stage(name){
 const out=path.join(temp,name);
 execFileSync(process.execPath,['scripts/site-files.cjs',out],{cwd:root});
 return out;
}
const staged=stage('site'),files=require('../scripts/site-files.cjs');
const read=p=>readFileSync(path.join(staged,p));
const sha=x=>createHash('sha256').update(x).digest('hex');
const shell=JSON.parse(read('ordering/phone-service.js').toString().match(/^const shellManifest=(.*);$/m)[1]);
const origin='https://ccx.invalid/restaurant/';

test('public build is reproducible and contains only the declared site files',()=>{
 const second=stage('repeated');
 for(const out of [staged,second]){
  const entries=readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>!e.isDirectory());
  assert.deepEqual(entries.map(e=>path.relative(out,path.join(e.parentPath,e.name))).sort(),[...files,'ordering/rescue.html'].sort());
  for(const entry of entries)assert(entry.isFile());
 }
 for(const p of files){
  assert.equal(sha(read(p)),sha(readFileSync(path.join(second,p))),p);
  assert.equal(sha(read(p)),sha(readFileSync(path.join(root,p))),p);
  assert.doesNotMatch(p,/(^|\/)(docs|tests|validator|notifications|scripts|node_modules|\.git)(\/|$)|\.rules$|\.env|\.pem$|\.log$/i);
 }
});
test('offline shell matches staged bytes and is scoped to the deployment subdirectory',()=>{
 assert.equal(shell.version,sha(JSON.stringify(shell.digests)).slice(0,16));
 const cached=new Set();
 for(const [ref,digest] of Object.entries(shell.digests)){
  const url=new URL(ref,origin+'ordering/');
  assert(url.href.startsWith(origin));
  const p=decodeURIComponent(url.pathname.slice(new URL(origin).pathname.length));
  assert(files.includes(p),p);assert.equal(sha(read(p)),digest,p);
  cached.add(p);
 }
 for(const p of ['ordering/index.html','ordering/firebase-config.json','redesign-preview/preview.bundle.js','current-order.json'])assert(cached.has(p),p);
 for(const p of ['assets/storefront.jpg','redesign-preview/logo.jpg']){
  assert(!cached.has(p),p);assert.deepEqual([...read(p).subarray(0,3)],[255,216,255]);
 }
});
test('only the five agreed openings in both resolutions are public, optional, identical and checked on both sites',async()=>{
 const videos=[...'abcde'].map(id=>'ordering/intro/'+id+'.mp4');
 const masters=videos.map(p=>p.replace('/intro/','/intro/hd/'));
 const hd=JSON.parse(read('ordering/index.html').toString().match(/^ const hdManifest=(.*);$/m)[1]);
 const {check}=require('../scripts/check-site-assets.cjs');
 const {check:probe,expectations}=require('../ops/check-sites.cjs');
 const out=path.join(temp,'movie-standby');require('../ops/standby.cjs')(out);
 const rows=expectations(staged,out).filter(row=>row.url.endsWith('.mp4'));
 const movies=JSON.parse(read('ordering/phone-service.js').toString().match(/^const introManifest=(.*);$/m)[1]);
 assert.deepEqual(Object.keys(movies),videos.map(p=>p.replace('ordering/','./')));
 assert.equal(new Set(Object.values(movies).map(v=>v.sha)).size,5);
 assert.doesNotMatch(JSON.stringify(shell),/intro\/|\.mp4/);
 assert.deepEqual(files.filter(p=>p.endsWith('.mp4')),[...videos,...masters]);
 assert.throws(()=>check(files.concat('ordering/intro/f.mp4')),/Unknown opening asset/);
 assert.equal(rows.length,20);
 for(const p of [...videos,...masters]){
  assert.throws(()=>check(files.filter(f=>f!==p)),/unpublished resource/);
  const bytes=read(p),hash=sha(bytes);
  assert.equal(bytes.toString('ascii',4,8),'ftyp');
  assert(bytes.indexOf('moov')>0&&bytes.indexOf('moov')<bytes.indexOf('mdat'));
  if(masters.includes(p)){
   assert(bytes.length<2*1024*1024);
   assert.deepEqual(hd[p.at(-5)],{sha:hash,size:bytes.length});
   const avc=bytes.indexOf('avc1',bytes.indexOf('stsd'));
   assert(avc>0);assert.equal(bytes.readUInt16BE(avc+28),1080);assert.equal(bytes.readUInt16BE(avc+30),2640);
  }else{
   assert(bytes.length<=360*1024);
   assert.deepEqual(movies[p.replace('ordering/','./')],{sha:hash,size:bytes.length});
  }
  assert.equal(sha(readFileSync(path.join(out,p))),hash);
  const pair=rows.filter(r=>r.url.endsWith('/'+p));
  assert.equal(new Set(pair.map(r=>new URL(r.url).origin)).size,2);
  for(const row of pair){
   assert.equal(row.sha,hash);
   const serve=(body,type)=>async()=>new Response(body,{headers:{'Content-Type':type}});
   await probe(row,serve(bytes,'video/mp4'));
   await assert.rejects(probe(row,serve(bytes,'text/html')),/unexpected video content type/);
   await assert.rejects(probe(row,serve(bytes.subarray(10),'video/mp4')),/content mismatch/);
  }
 }
});
test('shared ordering keeps normal validation, proof rehearsal remains isolated',()=>{
 const config=JSON.parse(read('ordering/firebase-config.json'));
 assert.equal(config.enabled,true);assert.equal(config.sharedCounts,true);assert.equal(config.verifyFinalOrders,true);
 const rules=readFileSync(path.join(root,'firestore.phase3.rules'),'utf8');
 assert.equal(rules,require('../scripts/phase3-rules.cjs').generate());
 assert.doesNotMatch(rules,/countChecks\/|testClock\//);
 assert.match(rules,/let local=request\.time\+/);
 assert.match(require('../scripts/phase3-rules.cjs').generate({proof:true}),/countChecks\//);
});

test('single-file recovery uses the same public assets and production mode',()=>{
 const rescue=read('ordering/rescue.html').toString();
 assert.equal(rescue,require('../scripts/recovery-page.cjs')(staged));
 assert.equal(rescue,readFileSync(path.join(stage('alternate'),'ordering/rescue.html'),'utf8'));
 assert.match(rescue,/data-order-mode="production"/);
 assert.doesNotMatch(rescue,/<script[^>]* src=|<link rel="stylesheet"/i);
 for(const p of ['count-core.js','redesign-preview/preview.bundle.js','ordering/phone-push.js'])assert(rescue.includes(read(p).toString()));
 for(const p of ['ordering/firebase-config.json','current-order.json','redesign-preview/aliases.json'])assert(rescue.includes(JSON.stringify(read(p).toString()).replace(/</g,'\\u003c')));
});

test('emergency and standby entry points distinguish local work from synced progress',()=>{
 const main=read('ordering/index.html').toString();
 const rescue=read('ordering/rescue.html').toString();
 assert.ok(main.includes('沿用本机资料')&&main.includes('href="./rescue.html">打开主站应急入口'));
 assert.ok(rescue.includes('这里是主站应急入口')&&rescue.includes('href="./">返回主站常用入口'));
 for(const page of [main,rescue]){
  assert.ok(page.includes('需要单独登录')&&page.includes('未同步输入仍在原入口'));
 }
 const out=path.join(temp,'mirror');require('../ops/standby.cjs')(out);
 const mirror=readFileSync(path.join(out,'ordering/index.html'),'utf8');
 assert.ok(mirror.includes('这里是独立备用站')&&mirror.includes('单独登录'));
 assert.ok(mirror.includes('href="https://q414994573.github.io/chuanchuanxiang-pandian/ordering/">返回主站常用入口'));
 assert.doesNotMatch(mirror,/这里是主站应急入口|id="ccx-independent"/);
});
