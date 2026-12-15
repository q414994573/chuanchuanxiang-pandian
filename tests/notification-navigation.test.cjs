'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {client}=require('./order-audit/fixture.cjs');
const base='https://fixture.invalid/shop/ordering/', tag='count-entry-06/approved-06';
const worker=fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8');
async function tap(specs,notificationTag=tag){
 const log=[],handlers={};
 const pages=specs.map(({path='',visible=false,focused=false,closing=false,nested=false},i)=>({
  url:new URL(path,base).href,visibilityState:visible?'visible':'hidden',focused,frameType:nested?'nested':'top-level',
  async focus(){log.push('focus '+i);if(closing)throw Error('closed');},postMessage(m){log.push([i,m.type,m.tag]);}
 }));
 vm.runInNewContext(worker,{URL,self:{registration:{scope:base},addEventListener:(n,f)=>handlers[n]=f},
  clients:{matchAll:async()=>pages,openWindow:async url=>log.push(url)}});
 let done;handlers.notificationclick({notification:{tag:notificationTag,close(){}},waitUntil:p=>done=p});await done;return log;
}
test('notification tap reuses visible shop ahead of background, nested and unrelated pages',async()=>{
 assert.deepEqual(await tap([{path:'../'},{},{visible:true,nested:true},{path:'index.html?x=1',visible:true,focused:true}]),[[3,'ccx-order-notice',tag]]);
 assert.deepEqual(await tap([{visible:true},{visible:true,focused:true}]),[[1,'ccx-order-notice',tag]]);
 assert.deepEqual(await tap([{closing:true},{}]),['focus 0','focus 1',[1,'ccx-order-notice',tag]]);
});
test('cold tap opens the ordering scope, and only a valid order notice carries a destination',async()=>{
 assert.deepEqual(await tap([{path:'https://another.invalid/shop/ordering/'},{path:'assets/'}]),[base+'?notice='+encodeURIComponent(tag)]);
 for(const bad of ['ccx-local-display-test','count-x/../../test',null]){
  assert.deepEqual(await tap([],bad),[base]);assert.deepEqual(await tap([{}],bad),['focus 0']);
 }
});
async function app(){
 const {h}=client('editor');h.ctx.apiReads=[];h.ctx.performance={now:()=>1};
 h.run('('+require('./order-audit/business-days.cjs').toString()+')();remote=mon;bizDay=mon.order.date');
 await h.run('openSharedSession(sessionEpoch)');await new Promise(r=>setImmediate(r));return h;
}
test('existing order rechecks in place, while an unfinished quantity defers navigation',async()=>{
 const h=await app();h.run("screen='order';globalThis.renders=0;render=()=>renders++;");
 assert.equal(h.run("openNotifiedCurrent('count-entry-07/approved-07')"),true);
 await new Promise(r=>setImmediate(r));assert.equal(h.ctx.renders,0);
 h.run("screen='count';keypad=true;editRaw='1.';editId='other:20';");
 assert.equal(h.run("openNotifiedCurrent('count-entry-07/approved-07')"),false);
 assert.deepEqual([...h.run('[screen,keypad,editRaw,editId]')],['count',true,'1.','other:20']);
 h.run("peerReceive({...mon.head,revision:mon.head.revision+1},true)");
 assert.equal(h.run("editRaw"),'1.');assert.equal(h.run('keypad'),true);
});
test('old notification reads its exact revision without replacing the current order',async()=>{
 const h=await app();
 h.run("api.readRevision=async(id,mutation)=>{if(id!==sun.order.id||mutation!==sun.order.mutationId)throw Error('wrong revision');return sun.order}");
 assert.equal(h.run("openNotifiedCurrent('count-entry-06/approved-06')"),false);
 const preview=await h.run("readNotifiedRevision('count-entry-06/approved-06')");
 assert.match(preview,/2026-12-06 · 历史定稿记录（只读）/);assert.match(preview,/코카콜라 2박스/);
 assert.equal(h.run('order.id'),'count-entry-07');
});

test('amendment tap reads the exact two saved revisions after newer changes',async()=>{
 const h=await app();
 h.run(`
  const old=C.clone(mon.order), next=C.clone(mon.order);
  old.revision=3;next.revision=4;next.mutationId='save-four';
  const ids=Object.keys(next.units).slice(0,6);
  ids.forEach((id,i)=>{old.quantities[id]=i===0?0:1000;next.quantities[id]=i===1?0:2000+i;});
  api.readRevision=async(id,mutation)=>{if(id!==mon.order.id||mutation!==next.mutationId)throw Error('wrong save');return next};
  api.previousRevision=async(id,n)=>{if(id!==mon.order.id||n!==4)throw Error('wrong predecessor');return old};
 `);
 const result=await h.run("readNotifiedRevision(mon.order.id+'/amend-save-four')");
 assert.match(result,/改单记录（只读）.*\n第 3 版 → 第 4 版 · 测试提交 · 共 6 项/);
 const details=result.split('\n').slice(3);
 assert.equal(details.length,6);for(const line of details)assert.equal(line.split(' → ').length-1,1);
 assert.match(result,/不订 → 2/);assert.match(result,/ → 不订/);
 assert.equal(h.run("order.mutationId"),'approved-07');
 h.run("order.revision=5");
 const older=await h.run("readNotifiedRevision(mon.order.id+'/amend-save-four')");
 assert.match(older,/历史改单（只读）.*\n第 3 版 → 第 4 版/);
 assert.deepEqual(older.split('\n').slice(3),details);
 assert.equal(h.run('order.revision'),5);
 h.run("old.id='another-order'");
 await assert.rejects(h.run("readNotifiedRevision(mon.order.id+'/amend-save-four')"),/无法核对这次改单/);
 h.run("old.id=mon.order.id;delete old.quantities[ids[0]]");
 await assert.rejects(h.run("readNotifiedRevision(mon.order.id+'/amend-save-four')"),/无法核对这次改单/);
});
