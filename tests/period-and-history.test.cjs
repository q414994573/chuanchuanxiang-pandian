'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {client}=require('./order-audit/fixture.cjs');
const period=require('../redesign-preview/period.cjs'),T=require('../redesign-preview/trace.cjs');
const {message}=require('../redesign-preview/action-sheet.cjs');
const {createHash}=require('node:crypto');
for(const method of ["typeOrderKey('0')",'readPlain()'])test(method+' clears a pending order when there is no draft',()=>{
 const {h}=client();
 h.run(`draft=undefined;buildSample('boss');sample=false;member={role:'owner'};order.orderStage='pending';
 order.quantities['kr:7']=baseQty['kr:7']=2000;openOrderKey('kr:7');globalThis.redraw=0;
 render=()=>redraw++;document.querySelector=s=>s==='input.plain'?{value:'0'}:null;`);
 if(method.startsWith('type')){
  h.run(method);assert.equal(h.run("order.quantities['kr:7']"),2000);
  h.run("typeOrderKey('del');redraw=0");
 }
 h.run(method);
 assert.equal(h.run("order.quantities['kr:7']"),0);assert.equal(h.run('editRaw'),'');
 assert.ok(h.run('dirtyCount()')>0);
 assert.match(h.run('lastToast'),/留空/);
 if(method.startsWith('type'))assert.equal(h.run('redraw'),1);
});
test('invalid dates cannot enter either period',()=>{
 for(const s of ['2026-02-30','junk',null,'2026-13-01','20261213','2026-12-13T00:00Z']){
  assert.equal(period.legacy(s)||period.official(s),false);
 }
 assert(period.legacy('2026-12-12'));assert(period.official('2026-12-13'));assert(period.official('2027-01-01'));
});
function order(id,revision,amount=1250,unit='봉',date='2026-12-13',scope=['kr']){
 return {id,date,revision,mutationId:id+'-'+revision,orderStage:'finalized',updatedAt:'2027-01-01T03:00:00Z',
  snapshot:JSON.stringify({date,catalog:[{id:'kr:3',cat:'kr'},{id:'other:18',cat:'other'}],scope}),
  quantities:{'kr:3':amount,'other:18':1000},units:{'kr:3':unit,'other:18':'瓶'}};
}
test('one latest finalized result per order, shop day, product and unit, with no cross-category leakage',()=>{
 const records=[order('a',2),order('a',2),order('a',1,9000),order('b',1,500),order('c',1,2000,'箱'),
  order('old',9,5000,'봉','2026-12-12'),order('test-1',2),order('d',1,0),order('e',1),{...order('e',2),orderStage:'pending'},
  order('f',1,3000,'봉','2026-12-13',['drinks']),order('g',1,500,'봉','2027-01-01')];
 const totals=period.totals(records,'2026-12');
 assert.deepEqual(totals,[{id:'kr:3',unit:'봉',quantity:1750,orders:2},{id:'kr:3',unit:'箱',quantity:2000,orders:1},{id:'other:18',unit:'瓶',quantity:1000,orders:1}]);
 assert.deepEqual(period.totals(records.reverse(),'2026-12').sort((a,b)=>a.quantity-b.quantity),totals.sort((a,b)=>a.quantity-b.quantity));
 assert.equal(period.totals(records,'2027-01')[0].quantity,500);
 for(const bad of [order('a',2,-5),order('a',1,1.25),order('a',1,1250,'')])assert.throws(()=>period.totals([bad],'2026-12'));
 assert.throws(()=>period.totals([order('a',2),{...order('a',2),mutationId:'conflict'}],'2026-12'));
});
test('signed out state hides handles and scope operations, even with cached content',()=>{
 const {h}=client();h.run("member=null;user=null;order=null;draft.scope=['kr'];setup84={adjust:true}");
 assert.doesNotMatch(h.run('moreHtml()'),/fixturea|fixtureb|fixturec|scope-adjust|scope-start|seal-old/);
});
test('old order visible by date only, remains read-only even as the last shared order',async()=>{
 const {h}=client();h.run(`api.sealHistory=()=>{};shopEpoch=sessionEpoch;api.onDate=async()=>[order];
 api.listPage=async()=>({records:[order],hasMore:false});`);
 assert.equal(h.run('archivedOrder()'),true);assert.equal(h.run('canAmend()'),false);assert.equal(h.run('historicalShopOrder()'),true);
 await assert.rejects(h.run("changeOrderStage('pending')"),/查阅/);
 assert.equal(await h.run('checkLatest()'),null);await h.run('findOrders()');assert.equal(h.run('directoryRecords.length'),0);
 await h.run('findOrders(order.date)');assert.equal(h.run('directoryRecords.length'),1);assert.match(h.run('directoryHtml()'),/旧单存档/);
 assert.match(h.run('moreHtml()'),/scope-new/);
 h.run("peerLatest.date=order.date='2026-12-13'");assert.equal(h.run('archivedOrder()'),false);
 assert.equal(h.run('canAmend()'),false,'unverified time must be read-only');
 h.run("clockAnchor={epoch:sessionEpoch,ms:Date.parse('2026-12-13T20:00:00+09:00'),tick:clockTick(),slack:0}");
 assert.equal(h.run('canAmend()'),true);
});
for(const change of ['sessionEpoch++','localSerial++','peerLatest.revision++','order.revision++','editRaw="7"','draft.contentVersion++']){
 test('stale button is rejected after '+change,async()=>{
  const {h}=client();const choice=h.run("sheetRequest=()=>new Promise(r=>globalThis.pick=r);ask('继续','确定','核对')");
  h.run(change+';pick(true)');assert.equal(await choice,null);assert.match(h.run('lastToast'),/已变化/);
 });
}
test('no browser prompt calls in the ordering application',()=>{
 for(const name of ['preview.js','trace-view.cjs','action-sheet.cjs'])assert.doesNotMatch(fs.readFileSync('redesign-preview/'+name,'utf8'),/\b(?:confirm|alert|prompt)\s*\(/);
 for(const raw of ['Cannot read properties of undefined','Firebase: Error (auth/invalid-credential)','Error: network failed','permission-denied'])assert.doesNotMatch(message(new Error(raw)),/[a-z]{5}/i);
});
test('no partial count on missing, mismatched or cyclic pages',async()=>{
 const d={id:'a',trace:{id:'a',events:[],previous:'prev-0123456'}};
 for(const page of [d,null,{id:'b',trace:{id:'b',events:[]}},{id:'a',trace:{id:'a',events:[{}]}}])await assert.rejects(T.expand(d,async()=>page));
});
test('release rules keep the original live predicates and include only the reviewed additions',()=>{
 // Enforce both release pins. Strip exactly the reviewed catalogue extension,
 // then verify the history additions against their original immutable baseline.
 const {expected}=require('../scripts/check-live-rules.cjs');
 assert.equal(fs.readFileSync('firestore.release.rules','utf8'),expected(150));
 const live=expected(149),add=fs.readFileSync('scripts/history.rules.inc','utf8');
 assert.equal(live.split(add).length,2);
 const guard="    && (group != 'orders' || resource.data.date >= '2026-12-13' && request.resource.data.date >= '2026-12-13')\n";
 assert.equal(live.split(guard).length,2);
 assert.ok(live.includes("   allow update: if permitted() && shape(request.resource.data,group)\n"+guard));
 assert.equal(createHash('sha256').update(live.replace(add,'').replace(guard,'')).digest('hex'),'24c6ba6d539992c18ad7c51f5741c29a621fc3ed4c699a14b385b84e99b33dc8');
});
