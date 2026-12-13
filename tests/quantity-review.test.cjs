'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const review=require('../redesign-preview/quantity-review.cjs');
const {client,source}=require('./order-audit/fixture.cjs');
const p=source.products.find(p=>p.id==='kr:7');
for(const [a,b,expected] of [[2,10,true],[5,30,true],[3,20,true],[6,2,true],[2,6,true],[3,8,false],[1.5,'1.50',false],['0.50','0.5',false],[0.1,0.3,true],[0,3,false],[10,null,false],['abc',9,false]]){
 test('compare quantity '+a+' to '+b,()=>assert.equal(review.typoRisk(a,b),expected));
}
function record(date,qty,unit='단',scope=['kr']){
 return {id:'count-'+date,date,orderStage:'finalized',snapshot:JSON.stringify({catalog:[p],date,scope}),quantities:{[p.id]:qty},units:{[p.id]:unit}};
}
test('latest earlier positive finalized amount in matching unit, period and scope only',()=>{
 const dates=['2026-12-12','2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21'];
 const d={date:dates[8],items:{[p.id]:{quantity:'10',decision:'order',unit:'단'}}};
 const orders=[record(dates[0],3000),record(dates[1],1000),record(dates[2],2000),record(dates[3],5000,'包'),record(dates[4],6000,'단',['cn']),record(dates[5],0),
 {...record(dates[6],6000),orderStage:'pending'},{...record(dates[7],7000),id:'test-ignored'},record(dates[8],8000),record(dates[9],9000)];
 const refs=review.index(orders.reverse(),d.date);
 assert.equal(review.previous(refs,d,p.id).amount,2000);
 assert.equal(review.draftRisk(refs,d,p).from,'2단');
 d.deferred={[p.id]:true};assert.equal(review.draftRisk(refs,d,p),null);
 d.deferred={};d.items[p.id].unit='箱';assert.equal(review.draftRisk(refs,d,p),null);
 assert.equal(review.index(orders,'2026-12-13').size,0);
});
for(const [to,flag] of [['10',true],['20',true],['0',true],['3',false],['2.00',false]]){
 test('amendment uses actual order regardless of unrelated old archive '+to,()=>{
  const {h}=client();h.ctx.raw=to;h.run("archiveAmounts={'cn:9':[null,200]};setAmendment('cn:9',raw,'箱')");
  assert.equal(h.run('risks().length'),+flag);
  assert.equal(h.run("confirmedAmount('cn:9').amount"),2000);
 });
}
for(const choice of ['cancel','accept','changed','late-edit']){
 test('batch anomaly confirmation '+choice,async()=>{
  const {h}=client();h.run("globalThis.sent=0;peerApi.amend=async()=>{sent++;throw Error('offline')};sheetRequest=o=>new Promise(resolve=>{globalThis.answer=resolve;globalThis.prompted=o.body});setAmendment('cn:9','10','箱')");
  const task=h.run('saveAmendments()');assert.match(h.run('prompted'),/2箱 → 10箱/);
  if(choice==='changed')h.run('peerLatest.revision++');
  if(choice==='late-edit')h.run("setAmendment('cn:9','11','箱')");
  h.run('answer('+String(choice!=='cancel')+')');await task;
  assert.equal(h.run('sent'),+(choice==='accept'));assert.equal(h.run('amendmentEntries().length'),1);
 });
}
test('same cloud draft seen under archive uses its real update time and a single identity',()=>{
 const {h}=client();
 h.run("draft.date='2026-12-13';draft.status='draft';draft.savedAt=null;peerLatest={stage:'draft',date:draft.date,localId:draft.id,updatedAt:'2026-12-13T03:04:00Z'};order.date='2026-12-11';peerViewing=false");
 const s=h.run('moreHtml()');
 assert.match(s,/当前共同盘货.*2026年12月13日（周日） · 草稿 · .*12:04 更新/);
 assert.match(s,/正在查看另一份订单 · 2026-12-11/);
 assert.equal((s.match(/data-act="peer-current"/g)||[]).length,1);
 assert.doesNotMatch(s,/另有一份未提交盘货|return-draft/);
 h.run("peerLatest.localId='another'");assert.doesNotMatch(h.run('moreHtml()'),/return-draft/);
});
test('public static site is closed over the offline manifest and contains only runtime assets',()=>{
 const files=require('../scripts/site-files.cjs');
 const body=fs.readFileSync('ordering/phone-service.js','utf8');
 const shell=JSON.parse(body.match(/const shellManifest=(.*);/)[1]);
 for(const file of Object.keys(shell.digests))assert(files.includes(path.posix.join('ordering',file.split('?')[0])),file);
 for(const file of files){assert(fs.existsSync(file));assert.doesNotMatch(file,/docs|backup|test|archive|\.rules|\.cjs/);}
 assert(files.includes('catalog-legacy.json'));assert(fs.statSync('ordering/assets/emblem-small.png').size<10000);
});
for(const [id,word] of [['kr:64','白萝卜'],['other:8','竹签'],['other:23','连卷袋'],['other:24','连卷袋']]){
 test('visible bilingual label and matching search '+id,()=>{
  const row=source.products.find(p=>p.id===id);
  assert(require('../redesign-preview/search.cjs').matches(row,word));
  const title=require('../redesign-preview/product-labels.cjs').title(row,s=>s,true);
  assert(title.includes(word));assert(title.includes('lang="ko"'));
 });
}
test('CI runs the full set of browser tests exactly once per engine and never drops new tests',()=>{
 const split=require('../scripts/mobile-parts.cjs');
 const files=fs.readdirSync('tests').filter(f=>f.endsWith('.browser.cjs')).concat('independent-v88.mobile.cjs','future.browser.cjs');
 const matrix=fs.readFileSync('.github/workflows/reliability.yml','utf8').match(/part: \[(.+)\]/)[1].split(', ');
 assert.deepEqual(matrix.flatMap(part=>split(files,part)).sort(),files.slice().sort());
 assert.deepEqual(split(files),files);
 assert.throws(()=>split(files,'unrecognized'));
});
