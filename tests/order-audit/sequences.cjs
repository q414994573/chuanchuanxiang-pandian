'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./fixture.cjs');
const settled=()=>new Promise(resolve=>setImmediate(resolve));
for(const role of ['owner','editor']){
 test(role+' / unreadable journal containing a real pending addition must not quietly enable supplier copy',async()=>{
  const {h,journal,copies}=client(role);
  h.run("setAmendment('cn:9','7','箱')");
  assert.ok(journal.size);
  const read=h.ctx.sessionStorage.getItem;
  h.ctx.sessionStorage.getItem=()=>{throw Error('temporarily unavailable');};
  h.run('amendment=null;loadAmendment(order)');
  let message='';try{await h.run("supplierExport('cn')");}catch(e){message=e.message;}
  h.ctx.sessionStorage.getItem=read;
  assert.equal(copies.length,0,'an unread journal allowed a supplier message: '+copies[0]?.split('\n').find(x=>x.includes('鸡精')));
  assert.match(message,/本机|读取|核对/);
 });
 test(role+' / late history for the same order must never replace the newer history',async()=>{
  const {h}=client(role);
  h.run(`globalThis.pendingHistory=[];api.history=()=>new Promise(r=>pendingHistory.push(r));
   globalThis.firstOrder=C.clone(order);globalThis.nextOrder={...C.clone(order),revision:order.revision+1,mutationId:'next-order'};
   api.read=async()=>firstOrder;globalThis.firstOpen=openOrder(order.id);`);
  await settled();assert.equal(h.run('pendingHistory.length'),1);
  h.run(`api.read=async()=>nextOrder;peerLatest={...peerLatest,revision:2,mutationId:'next-order'};globalThis.nextOpen=openOrder(order.id)`);
  await settled();assert.equal(h.run('pendingHistory.length'),2);
  h.run("pendingHistory[1]([nextOrder,firstOrder])");await h.run('nextOpen');
  h.run("pendingHistory[0]([firstOrder])");await h.run('firstOpen');
  assert.equal(h.run('history[0].revision'),h.run('order.revision'),'visible history reverted after a late reply');
 });
 test(role+' / returning to the count page during a background read must keep the count page open',async()=>{
  const {h}=client(role);
  h.run(`globalThis.next={...C.clone(order),revision:order.revision+1,mutationId:'peer-saved'};
   api.read=()=>new Promise(resolve=>globalThis.finishRemote=resolve);
   peerReceive({...peerBase,revision:peerBase.revision+1,mutationId:next.mutationId});
   screen='count';viewCat='cn';query='鸡精';finishRemote(next)`);
  await settled();
  assert.deepEqual([h.run('screen'),h.run('query')],['count','鸡精'],'a remote save moved the operator away from the product being checked');
 });
 test(role+' / unseen local edits stay isolated across account and order switches',async()=>{
  const {h}=client(role);
  h.run(`setAmendment('cn:9','7','箱');globalThis.userA=user;globalThis.orderA=order;user={uid:'other-account'};loadAmendment(order)`);
  assert.equal(h.run('amendLocked()'),false);
  h.run(`user=userA;order={...order,id:'count-other-audit'};loadAmendment(order)`);
  assert.equal(h.run('amendLocked()'),false);
  h.run(`order=orderA;loadAmendment(order)`);assert.equal(h.run("amendment.changes['cn:9'].raw"),'7');
  await assert.rejects(h.run("supplierExport('cn')"));
 });
 test(role+' / a unit-only peer change conflicts even if both phones show the same numeral',async()=>{
  const {h,copies}=client(role);
  h.run(`order.quantities['cn:45']=2000;order.units['cn:45']='봉';orderBase=C.clone(order);
   setAmendment('cn:45','3','봉');order.units['cn:45']='박스';beginOrderSession(order);`);
  assert.ok(h.run("amendConflict('cn:45',amendment.changes['cn:45'])"));
  for(const group of ['cn','kr','drinks','other'])await assert.rejects(h.run("supplierExport('"+group+"')"));
  assert.equal(copies.length,0);assert.match(h.run('amendmentSummary()'),/2박스/);
 });
}

for(const transition of ['unchanged','changed-local','changed-cloud','changed-account']){
 test('clipboard fallback after initial API rejection / '+transition,async()=>{
  const {h}=client();let rejectClipboard,selected='',written='';
  h.ctx.navigator.clipboard.writeText=()=>new Promise((_,reject)=>{rejectClipboard=reject;});
  h.document.createElement=()=>({value:'',select(){selected=this.value;},remove(){}});
  h.document.body.appendChild=()=>{};
  h.document.execCommand=()=>{written=selected;return true;};
  const copying=h.run("supplierExport('cn')");assert.equal(typeof rejectClipboard,'function');
  if(transition==='changed-local')h.run("setAmendment('cn:9','7','箱')");
  if(transition==='changed-cloud')h.run("peerLatest={...peerLatest,revision:2,mutationId:'new-head'}");
  if(transition==='changed-account')h.run("sessionEpoch++;user=null;order=null;member=null");
  rejectClipboard(Error('simulated native clipboard failure'));
  try{await copying;}catch{}
  if(transition==='unchanged')assert.match(written,/鸡精 2箱/);
  else assert.equal(written,'','a second clipboard operation wrote an obsolete order');
 });
}

for(const [orderDate,now,expected] of [
 ['2026-11-29','2026-11-29T15:01:00Z','11/29'],['2026-12-31','2026-12-31T15:01:00Z','12/31']
]){
 test('Korean midnight / opened on '+orderDate+' and copied the next day',async()=>{
  const {h,copies}=client();const epoch=Date.parse(now);
  h.ctx.Date=class extends Date{constructor(...args){super(...(args.length?args:[epoch]));}static now(){return epoch;}};
  h.ctx.orderDate=orderDate;
  h.run('order.date=orderDate;orderBase=C.clone(order)');
  assert.notEqual(h.run('today()'),orderDate);
  for(const cat of ['kr','cn','other','drinks']){
   await h.run("supplierExport('"+cat+"')");assert.equal(copies.at(-1).split('\n')[0],expected+' 천천향 주문');
  }
 });
}

test('an unread journal can become readable again without losing the confirmed order or the pending row',async()=>{
 const {h,journal}=client();h.run("setAmendment('cn:9','7','箱')");
 const key=h.run('amendment.key'),saved=journal.get(key);
 journal.set(key,'{');h.run('amendment=null;loadAmendment(order)');
 assert.equal(h.run('amendLocked()'),true);
 assert.match(h.run('amendmentSummary()'),/重新读取/);
 journal.set(key,saved);
 h.run('amendment=null;loadAmendment(order);reconcileAmendment(order)');
 assert.equal(h.run("order.quantities['cn:9']"),2000);
 assert.equal(h.run("amendment.changes['cn:9'].raw"),'7');
 await assert.rejects(h.run("supplierExport('cn')"));
});
test('retry after page reload retains the original request identity; an intentional new quantity gets its own identity',async()=>{
 const {h}=client();const requests=[];
 h.ctx.recordFailed=(id,changes,token)=>{requests.push(token);throw Error('no reply');};
 h.run("peerApi.amend=recordFailed;setAmendment('cn:9','4','箱')");
 await h.run('saveAmendments()');
 h.run('amendment=null;loadAmendment(order)');await h.run('saveAmendments()');
 h.run("setAmendment('cn:9','5','箱')");await h.run('saveAmendments()');
 assert.equal(requests.length,3);assert.equal(requests[1],requests[0]);assert.notEqual(requests[2],requests[0]);
});
test('an unsaved row from the previous journal format remains editable after an upgrade',()=>{
 const {h,journal}=client();
 journal.set(h.run('amendment.key'),JSON.stringify({'cn:9':{base:{amount:2000,unit:'箱'},raw:'7',unit:'箱'}}));
 h.run('amendment=null;loadAmendment(order)');
 assert.equal(h.run("amendment.changes['cn:9'].raw"),'7');
 h.run("setAmendment('cn:9','2','箱')");assert.equal(h.run('amendLocked()'),false);
});
