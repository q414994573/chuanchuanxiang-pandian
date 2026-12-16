'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs'),days=require('./order-audit/business-days.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function shop(role){
 const {h}=client(role);h.ctx.apiReads=[];h.ctx.performance={now:()=>1000};
 h.run('('+days.toString()+')("14","15");releaseLocked=false;remote=mon;bizDay=mon.order.date');
 h.run(`
 mon.order.updatedAt=Date.parse('2026-12-15T12:21:00Z');
 sun.order.updatedAt=Date.parse('2026-12-14T12:19:00Z');
 const listed=()=>({records:[C.clone(mon.order),C.clone(sun.order)],hasMore:false});
 let reads=0;
 api.listPage=async()=>{reads++;return listed()};
 function amend(){
  mon.order.revision++;mon.order.mutationId='new-change';
  mon.order.updatedAt+=60000;mon.order.quantities['other:20']=9000;
  mon.head.revision++;mon.head.mutationId=mon.order.mutationId;
  mon.head.updatedAt=mon.order.updatedAt;arrival(C.clone(mon.head));
 }
 `);
 await h.run('openSharedSession(sessionEpoch)');await tick();return h;
}
const latest=h=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act:'latest-order'}}:null}});
for(const role of ['owner','editor']){
 test(role+' lookup row and title follow the verified current revision without reordering other orders',async()=>{
  const h=await shop(role);
  h.run("screen='more'");await h.run('loadList()');
  assert.match(h.run('latestText()'),/21:21/);assert.match(h.run('directoryHtml()'),/21:21 更新 · 已定稿 · 第 1 版/);
  h.run('amend()');
  assert.doesNotMatch(h.run('latestText()+directoryHtml()'),/21:21/);
  await tick();
  assert.match(h.run('latestText()'),/21:22/);
  assert.match(h.run('directoryHtml()'),/21:22 更新 · 已定稿 · 第 2 版.*2026-12-14 · 21:19 更新 · 已定稿 · 第 1 版/);
  assert.equal(h.run('reads'),2);assert.equal(h.run('screen'),'more');
 });
 test(role+' latest-order tap takes precedence over a slower More list preload',async()=>{
  const h=await shop(role);
  await h.run('openOrder(sun.order.id)');
  h.run("screen='more';const wait=[];api.listPage=()=>new Promise(r=>wait.push(()=>r(listed())))");
  const background=h.run('loadList()'),tap=latest(h);
  assert.equal(h.run('wait.length'),2);
  h.run('wait[0]()');await tick();
  h.run('wait.slice(1).forEach(done=>done())');await Promise.all([background,tap]);await tick();
  assert.equal(h.run('screen'),'order');assert.equal(h.run('order?.id'),h.run('mon.order.id'));
  assert.equal(h.run('wait.length'),2);
 });
 test(role+' current order opened from history uses the newer watch when its read returns late',async()=>{
  const h=await shop(role);
  await h.run('openOrder(sun.order.id)');
  h.run('const old=C.clone(mon.head);peerApi.read=()=>new Promise(r=>globalThis.finish=()=>r(old))');
  const pending=h.run('peerOpenCurrent()');await tick();
  h.run('amend();finish()');await pending;await tick();
  assert.equal(h.run('order?.id'),h.run('mon.order.id'));
  assert.equal(h.run('order.revision'),2);assert.equal(h.run("order.quantities['other:20']"),9000);
  assert.equal(h.run('peerBase?.revision'),h.run('mon.head.revision'));
 });
}
