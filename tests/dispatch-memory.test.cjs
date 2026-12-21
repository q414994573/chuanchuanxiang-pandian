'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const Dispatch=require('../redesign-preview/dispatch-memory.cjs');
function setup(role='editor'){
 const {h,copies}=client(role),shares=[];
 h.ctx.navigator.share=async({text})=>{shares.push(text);};
 h.run(`
  order.quantities['kr:67']=1000;orderBase=C.clone(order);baseQty={...order.quantities};
  globalThis.nextSlip=(edits={},units={})=>{
   const next=C.clone(order);
   Object.assign(next.quantities,edits);Object.assign(next.units,units);
   next.mutationId='updated-'+(++next.revision);
   peerLatest={...peerLatest,mutationId:next.mutationId,revision:peerLatest.revision+1};
   order=next;orderBase=C.clone(next);baseQty={...order.quantities};baseUnits={...order.units};
  };
 `);
 return {h,copies,shares,summary:()=>h.run('dispatchSummaryHtml()'),
  details:(cat='kr')=>h.run('dispatchCategoryHtml("'+cat+'")'),
  receipts:()=>[...h.saved].filter(([k])=>k.includes(Dispatch.keyPrefix)).map(([,raw])=>JSON.parse(raw))};
}
for(const role of ['owner','editor'])for(const mode of ['copy','share'])for(const preview of [false,true]){
 test(role+' '+mode+' '+(preview?'from preview':'direct')+' tracks actual supplier lines, independent of other categories and reads',async()=>{
  const {h,copies,shares,summary,details,receipts}=setup(role),sharing=mode==='share';
  const invoke=()=>h.run(preview?'supplierPreview("kr");deliverPrepared('+sharing+')':'supplierExport("kr",'+sharing+')');
  const pending=invoke();
  assert.equal((sharing?shares:copies)[0],h.run('blockText("kr")'));
  assert.equal(receipts().length,0);
  await pending;
  assert.equal(receipts().length,1);assert.equal(receipts()[0].route,mode);
  assert.doesNotMatch(JSON.stringify(receipts()),/snapshot|stockEdits|quantityHistory|sentTo/);
  assert.match(details(),/网页无法确认对方是否收到/);
  assert.doesNotMatch(summary(),/dispatch-review/);
  h.run('nextSlip({"cn:9":4000})');assert.doesNotMatch(summary(),/dispatch-review/);
  h.run('nextSlip({"kr:67":0,"kr:49":1000});history=[];yellowOnly=false');
  assert.match(summary(),/dispatch-review/);assert.match(summary(),sharing?/分享/:/复制/);
  assert.match(details(),/물티슈.*1박스 → 不订/);assert.match(details(),/팽이.*不订 → 1박스/);
  assert.doesNotMatch(details('cn'),/dispatch-detail/);
  const restored=setup(role);
  for(const [k,v] of h.saved)restored.h.saved.set(k,v);
  restored.h.run('nextSlip({"cn:9":4000});nextSlip({"kr:67":0,"kr:49":1000})');
  assert.match(restored.summary(),/dispatch-review/);
  h.run('user={uid:"other-client"}');assert.doesNotMatch(summary(),/dispatch-review/);
  h.run('user={uid:role}');assert.match(summary(),/dispatch-review/);
  await invoke();assert.doesNotMatch(summary(),/dispatch-review/);
  assert.equal(receipts().length,1);assert.equal(receipts()[0].revision,3);
  assert.doesNotMatch((sharing?shares:copies)[1],/물티슈/);
  assert.match((sharing?shares:copies)[1],/팽이 1박스/);
 });
}
test('both channels are independent even if the original slipped text matched',async()=>{
 const {h,details,summary}=setup();
 await h.run('supplierExport("cn")');await h.run('supplierExport("cn",true)');
 h.run('nextSlip({"cn:9":2500})');
 assert.match(summary(),/复制、分享/);
 assert.equal(details('cn').split('2箱 → 2.5箱').length-1,1);
 await h.run('supplierExport("cn")');
 assert.match(summary(),/分享/);assert.doesNotMatch(summary(),/复制/);
 h.run('nextSlip({"cn:9":2000})');
 assert.match(summary(),/复制/);assert.doesNotMatch(summary(),/分享/);
});
test('while the share sheet is open the original version must stay attached to the original payload',async()=>{
 const {h,details,summary,receipts}=setup();
 const p=h.run('navigator.share=()=>new Promise(r=>globalThis.finishDispatch=r);supplierExport("kr",true)');
 assert.equal(receipts().length,0);
 h.run('nextSlip({"kr:67":0});finishDispatch()');await p;
 assert.equal(receipts()[0].revision,1);assert.equal(receipts()[0].headRevision,1);assert.match(summary(),/分享/);
 assert.match(details(),/물티슈.*1박스 → 不订/);
 assert.match(h.run('lastToast'),/第 1 版.*有更新/);
});
test('delayed old completion cannot overwrite a later handoff of the current version',async()=>{
 const {h,summary,receipts}=setup();
 const p=h.run('navigator.share=()=>new Promise(r=>globalThis.finishDispatch=r);supplierExport("kr",true)');
 await h.run('nextSlip({"kr:67":0});navigator.share=async()=>{};supplierExport("kr",true)');
 h.run('finishDispatch()');await p;
 assert.equal(receipts()[0].revision,2);assert.doesNotMatch(summary(),/dispatch-review/);
});
test('cancelling a newer share cannot clear the previous warning or touch the clipboard',async()=>{
 const {h,copies,summary,receipts}=setup();
 await h.run('supplierExport("cn",true)');
 h.run('nextSlip({"cn:9":3200})');
 h.ctx.navigator.share=async()=>{throw Object.assign(Error('cancel'),{name:'AbortError'});};
 await h.run('supplierPreview("cn");deliverPrepared(true)');
 assert.match(summary(),/分享/);assert.deepEqual(copies,[]);assert.equal(receipts()[0].revision,1);
});
for(const fallback of ['missing','failed']){
 test('only an actual copy is recorded when sharing is '+fallback,async()=>{
  const {h,copies,summary,receipts}=setup();
  if(fallback==='missing')delete h.ctx.navigator.share;
  else h.ctx.navigator.share=async()=>{throw Error('unsupported');};
  await h.run('supplierExport("cn",true)');
  assert.equal(copies.length,1);assert.equal(receipts()[0].route,'copy');
  assert.match(h.run('lastToast'),/分享未完成.*复制/);
  h.run('nextSlip({"cn:9":1000})');assert.doesNotMatch(summary(),/分享/);assert.match(summary(),/复制/);
 });
}
test('offline fallback in non-shop mode reports the actual clipboard route and keeps the share warning',async()=>{
 const {h,copies,summary}=setup();
 await h.run('supplierExport("cn",true)');
 h.run('nextSlip({"cn:9":1000})');
 h.ctx.navigator.onLine=false;delete h.ctx.navigator.share;
 await h.run('supplierPreview("cn");deliverPrepared(true)');
 assert.match(h.run('lastToast'),/离线.*分享未完成.*已改为复制/);
 assert.equal(copies.length,1);assert.match(summary(),/分享/);assert.doesNotMatch(summary(),/复制/);
});
for(const context of ['sessionEpoch++;user={uid:"different"}','order.id="new-order"','order=null;peerLatest=null']){
 test('delayed system response after '+context+' stays isolated',async()=>{
  const {h,receipts}=setup();
  const p=h.run('navigator.share=()=>new Promise(r=>globalThis.finishDispatch=r);supplierExport("kr",true)');
  h.run(context+';finishDispatch()');await p;assert.deepEqual(receipts(),[]);
 });
}
test('copy failure cannot grant a successful receipt',async()=>{
 const {h,receipts}=setup();
 h.ctx.navigator.clipboard.writeText=async()=>{throw Error('denied');};
 h.document.createElement=()=>({select(){},remove(){}});h.document.body.appendChild=()=>{};h.document.execCommand=()=>false;
 await assert.rejects(h.run('supplierExport("kr")'),/复制失败/);assert.deepEqual(receipts(),[]);
});
test('storage failure retains the local comparison without retrying the share',async()=>{
 const {h,summary,details,shares}=setup();
 h.run('localStorage.setItem=()=>{throw Error("quota")};');
 await h.run('supplierExport("kr",true)');assert.equal(shares.length,1);
 assert.match(h.run('lastToast'),/仅在此页/);
 h.run('nextSlip({"kr:67":0})');assert.match(summary(),/分享/);assert.match(details(),/仅本页/);
});
test('a local edit reads only the accepted quantity and cannot clear a warning before saving',async()=>{
 const {h,summary,details}=setup();
 await h.run('supplierExport("cn",true)');
 h.run('nextSlip({"cn:9":4200});setAmendment("cn:9","2",order.units["cn:9"])');
 assert.match(summary(),/分享/);assert.match(details('cn'),/2箱 → 4.2箱/);
 await assert.rejects(h.run('supplierExport("cn",true)'),/保存/);assert.match(summary(),/分享/);
});
test('an empty slip is a real baseline and later additions and removed categories are visible',async()=>{
 const {h,copies,details,summary}=setup();
 await h.run('nextSlip({"other:18":0});supplierExport("drinks")');
 assert.match(copies[0],/这次不订/);
 h.run('nextSlip({"other:20":1000})');assert.match(details('drinks'),/不订 → 1박스/);
 await h.run('supplierExport("drinks",true);');
 h.run('nextSlip({"other:20":0});order.snapshot=JSON.stringify({...JSON.parse(order.snapshot),scope:["kr"]});orderBase=C.clone(order)');
 assert.match(summary(),/饮料/);assert.match(details(),/饮料已移出本单/);
});
test('unit changes, returning to the previous slip, and safe rendering of local names',async()=>{
 const {h,details,summary}=setup();
 await h.run('nextSlip({"cn:45":1000},{"cn:45":"봉"});supplierExport("cn",true)');
 h.run('nextSlip({},{"cn:45":"박스"})');
 assert.match(details('cn'),/1봉 → 1박스/);
 h.run('nextSlip({},{"cn:45":"봉"})');assert.doesNotMatch(summary(),/dispatch-review/);
 const [k,v]=[...h.saved].find(([key])=>key.includes(Dispatch.keyPrefix));
 const x=JSON.parse(v);x.rows[0].name='<img onerror="alert(1)">';h.saved.set(k,JSON.stringify(x));
 assert.match(details('cn'),/&lt;img/);assert.doesNotMatch(details('cn'),/<img/);
 h.saved.set(k,'{');assert.doesNotThrow(summary);
});
test('application links and sample orders never create a supplier handoff',async()=>{
 const {h,receipts}=setup();
 await h.run('preparedExport={kind:"link",epoch:sessionEpoch,id:order.id,revision:order.revision,text:"https://example.invalid/"};deliverPrepared(true)');
 await h.run('buildSample("boss");supplierExport("kr",true)');assert.deepEqual(receipts(),[]);
});
for(const route of ['copy','share'])for(const legacy of [false,true]){
 test(route+' on a new order survives a clock rollback ('+(legacy?'legacy':'shared')+' baseline)',async()=>{
  const {h,summary,receipts}=setup(),run=()=>h.run('supplierExport("kr",'+(route==='share')+')');
  await run();
  const [key]=[...h.saved.keys()].filter(k=>k.includes(Dispatch.keyPrefix));
  const old={...receipts()[0],id:'count-old',revision:7,at:Date.now()+86400000};
  if(legacy)delete old.headRevision;
  else old.date='2026-01-01';
  h.saved.set(key,JSON.stringify(old));
  h.run('peerLatest.revision=40');
  await run();
  const actual=receipts()[0];
  assert.equal(actual.id,h.run('order.id'));assert.equal(actual.revision,1);
  assert.equal(actual.headRevision,40);assert.equal(actual.route,route);
  assert.doesNotMatch(summary(),/dispatch-review/);
  h.run('nextSlip({"kr:67":0})');assert.match(summary(),/dispatch-review/);
 });
}
test('a late share in a second tab cannot replace a newer order from the same business day',async()=>{
 const old=setup(),fresh=setup();
 old.h.ctx.localStorage=fresh.h.ctx.localStorage;
 const pending=old.h.run('navigator.share=()=>new Promise(r=>globalThis.finishDispatch=r);supplierExport("kr",true)');
 await fresh.h.run('order.id=peerLatest.orderId="count-next";orderBase=C.clone(order);peerLatest.revision=42;supplierExport("kr",true)');
 old.h.run('finishDispatch()');await pending;
 assert.equal(fresh.receipts()[0].id,'count-next');
 assert.match(old.h.run('lastToast'),/较新/);
 fresh.h.run('nextSlip({"kr:67":0})');assert.match(fresh.summary(),/分享/);
});
test('transient and durable receipts follow the same shared order sequence',async()=>{
 const {h,summary,details}=setup();
 await h.run('supplierExport("kr")');
 const [key,raw]=[...h.saved].find(([k])=>k.includes(Dispatch.keyPrefix));
 const old={...JSON.parse(raw),id:'count-old',at:Date.now()+86400000};
 h.saved.set(key,JSON.stringify(old));
 await h.run('peerLatest.revision=10;localStorage.setItem=()=>{throw Error("quota")};supplierExport("kr")');
 h.run('nextSlip({"kr:67":0})');
 assert.match(summary(),/复制/);assert.match(details(),/仅本页/);
 h.saved.set(key,JSON.stringify({...old,id:'count-other',headRevision:20,at:1}));
 assert.doesNotMatch(summary(),/dispatch-review/);
});
test('without a shared head, a same-day handoff cannot erase another tab’s newer slip',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
 const page=Dispatch.create(()=>storage),other=Dispatch.create(()=>storage);
 const ctx={namespace:'test',uid:'a',id:'old',revision:5,date:'2026-12-21'};
 const next={...ctx,id:'fresh',revision:1};
 page.begin(ctx,'kr');other.begin(next,'kr');assert.equal(map.size,0);
 assert.equal(other.remember(next,'kr','copy',[]),true);
 assert.equal(page.remember(ctx,'kr','copy',[]),'superseded');
 assert.equal(JSON.parse([...map.values()][0]).id,'fresh');
 assert.equal(page.remember(ctx,'kr','share',[]),true);
});
