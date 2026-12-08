'use strict';
// Isolated audit of the published client. All identities, documents, clocks,
// clipboard and native share targets are synthetic. Never connects to Firebase.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {client}=require('./fixture.cjs'),days=require('./business-days.cjs');
const settle=()=>new Promise(r=>setImmediate(r)),expected='12/7 천천향 주문\n코카콜라 5박스';
const productionStore=fs.readFileSync(require.resolve('../../cloud/store.js'),'utf8').replace(/^import .*;$/gm,'').replace('export function store','function store');
const decode=vm.runInNewContext(productionStore+'\ndecode');
async function boot(role,configure){
 const {h,copies}=client(role);h.ctx.location.href='https://example.test/ordering/';h.ctx.location.search='';h.ctx.apiReads=[];h.ctx.performance={now:()=>1000};
 h.run('('+days.toString()+')();remote=mon;bizDay=mon.order.date');
 if(configure)configure(h);await h.run('openSharedSession(sessionEpoch)');await settle();return {h,copies};
}
const copy=h=>h.run("supplierExport('drinks')");
async function blocked(h,copies){let message;try{await copy(h)}catch(e){message=e.message}assert.ok(message&&copies.length===0,'expected zero handoffs, actual '+JSON.stringify(copies));}
function waiting(h){h.run('globalThis.finish=[];peerApi.read=()=>new Promise(r=>finish.push(r));wakeNeeded=true');return h.run('recheckOnReturn()');}
const subscriptions="globalThis.sub=[];peerApi.watch=(data,fail,cache)=>{sub.push({data,fail,cache});return ()=>{};};peerSubscribe(sessionEpoch)";
for(const role of ['owner','editor']){
 test(role+' stale-foreground: a second background/return must not release the first read',async()=>{
  const {h,copies}=await boot(role);const pending=waiting(h);
  h.run("globalThis.firstHead=C.clone(mon.head);mon.head=C.clone(mon.head);mon.head.stage='draft';mon.head.revision++;mon.head.draft.status='draft';wakeNeeded=true;recheckOnReturn();finish[0](firstHead)");
  await settle();await blocked(h,copies);
  if(h.run('finish.length')>1)h.run('finish[1](mon.head)');await pending;
 });
 test(role+' cached-after-read: newer cache-only signal outranks an earlier read still waiting for its clock',async()=>{
  const {h,copies}=await boot(role);h.run(subscriptions+";fetch=()=>new Promise(r=>globalThis.releaseClock=r);wakeNeeded=true");
  const task=h.run('recheckOnReturn()');await settle();h.run("sub[0].cache();releaseClock({ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 03:00:00 GMT':'0'}})");
  await task;await blocked(h,copies);h.run('sub[0].data(mon.head)');await copy(h);assert.deepEqual(copies,[expected]);
 });
 test(role+' slow wake after a newer live reopen cannot deliver the former final',async()=>{
  const {h,copies}=await boot(role);const pending=waiting(h);h.run("globalThis.reopened=C.clone(mon.head);reopened.stage='draft';reopened.revision++;reopened.draft.status='draft';arrival(reopened);finish[0](mon.head)");await pending;await settle();await blocked(h,copies);
 });
 test(role+' repeated same foreground event without a new background cycle shares one read',async()=>{
  const {h,copies}=await boot(role);const task=waiting(h);h.run('recheckOnReturn();recheckOnReturn()');assert.equal(h.run('finish.length'),1);h.run('finish[0](mon.head)');await task;await copy(h);assert.deepEqual(copies,[expected]);
 });
 for(const [name,change] of [
  ['missing ID with entry removed from both parallel tables', (ids,v,u,i)=>{ids.splice(i,1);v.splice(i,1);delete u['other:20']}],
  ['document contains an empty quantity token',(ids,v,u,i)=>{v[i]=''}],
  ['positive quantity lacks its order unit',(ids,v,u,i)=>{u['other:20']=''}],
  ['parallel table lengths disagree',(ids,v)=>{v.pop()}]
 ]){
 test(role+' damaged legacy detail: '+name+' must not produce a supplier handoff',async()=>{
  const {h,copies}=await boot(role,h=>{const order=h.run('C.clone(mon.order)'),units={...order.units},ids=Object.keys(units).sort(),v=ids.map(k=>String(order.quantities[k])),i=ids.indexOf('other:20');change(ids,v,units,i);
   const wire={...order,units,quantities:v.join(',')};h.ctx.getDetail=()=>decode(wire);h.run("api.read=async()=>getDetail()");
  });await blocked(h,copies);
 });
 }
 for(const [name,utc,day] of [['month','2026-01-31','2026-02-01'],['leap-day','2028-02-28','2028-02-29'],['after-leap','2028-02-29','2028-03-01'],['year','2026-12-31','2027-01-01']]){
 test(role+' Korean midnight '+name+': before, ambiguous and after using a monotonic clock',async()=>{
  const {h}=await boot(role);let tick=500;h.ctx.performance.now=()=>tick;h.ctx.stamp=Date.parse(utc+'T14:59:58Z');
  h.run('clockAnchor={epoch:sessionEpoch,ms:stamp,tick:500,slack:1000}');assert.equal(h.run('verifiedDay()'),utc);
  tick+=1000;assert.equal(h.run('verifiedDay()'),'');tick+=1000;assert.equal(h.run('verifiedDay()'),day);
 });}
 test(role+' restoring a shorter monotonic clock or an expired 6-hour lease never authorizes copy',async()=>{
  const {h,copies}=await boot(role);for(const delta of [-1,21600001]){h.ctx.performance.now=()=>1000+delta;await blocked(h,copies);}
 });
 test(role+' repeated identical server events do not add detail reads or duplicate exports',async()=>{
  const {h,copies}=await boot(role);const n=h.ctx.apiReads.length;h.run('for(let i=0;i<25;i++)arrival(C.clone(mon.head));');await settle();assert.equal(h.ctx.apiReads.length,n);await copy(h);assert.deepEqual(copies,[expected]);
 });
 test(role+' cancelling the native share after switching screens cannot silently copy any text',async()=>{
  const {h,copies}=await boot(role);let reject;h.ctx.navigator.share=()=>new Promise((_,r)=>reject=r);
  const pending=h.run("supplierExport('drinks',true)");h.run("screen='more'");reject(Object.assign(Error('cancel'),{name:'AbortError'}));await pending;assert.deepEqual(copies,[]);
 });
 test(role+' a preview made before a different category is selected cannot deliver either category',async()=>{
  const {h,copies}=await boot(role);h.run("supplierPreview('drinks');orderCat='kr'");await assert.rejects(h.run('deliverPrepared(false)'));assert.deepEqual(copies,[]);
 });
 test(role+' a failed share after reopening never invokes the fallback clipboard',async()=>{
  const {h,copies}=await boot(role);let reject;h.ctx.navigator.share=()=>new Promise((_,r)=>reject=r);const op=h.run("supplierExport('drinks',true)");
  h.run("globalThis.reopened=C.clone(mon.head);reopened.stage='draft';reopened.revision++;reopened.draft.status='draft';arrival(reopened)");reject(Error('simulated unavailability'));await assert.rejects(op);assert.deepEqual(copies,[]);
 });
}
