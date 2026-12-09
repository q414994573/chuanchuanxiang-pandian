const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const Core=require('../count-core.js'),source=require('../current-order.json');
const existing=fs.readFileSync(require.resolve('./redesign-interactions.test.cjs'),'utf8');
const body=existing.slice(existing.indexOf('function harness('),existing.indexOf("test('production mode"));
const harness=Function('require','Core','source',`const fs=require('node:fs'),vm=require('node:vm');${body};return harness;`)(require,Core,source);
function setup(role,cat){
 const h=harness(true);h.run(`peerEnabled=true;peerApi={};member={role:'${role}'};screen='count';viewCat='${cat}';peerBase={localId:draft.id,stage:'draft',revision:1,draft:C.clone(draft)};peerLatest=peerBase;flushCloud=()=>{};globalThis.first=draft.catalog.findIndex(p=>Flow.catOf(p)===viewCat);globalThis.id=draft.catalog[first].id;globalThis.target=first+2;openCount(first);`);return h;
}
for(const role of ['owner','editor'])for(const cat of ['kr','cn','other','drinks']){
 test(`${role}/${cat}: untouched product stays unseen when tapping two rows ahead`,()=>{
  const h=setup(role,cat);h.run('openCount(target)');assert.equal(h.run('seen(id)'),false);assert.equal(h.run('draft.items[id].quantity'),'');assert.equal(h.run('pos'),h.run('target'));
 });
 test(`${role}/${cat}: quantity entry is seen without Next and survives direct tap`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'qty');typeKey('2');openCount(target);`);assert.equal(h.run('seen(id)'),true);assert.equal(h.run('draft.items[id].quantity'),'2');assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items[h.run('id')].quantity,'2');
 });
 test(`${role}/${cat}: pending product remains deferred after editing and direct tap`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'qty');typeKey('2');deferActive();openCount(first,'qty');typeKey('3');openCount(target);`);assert.equal(h.run('seen(id)'),false);assert.equal(h.run('draft.deferred[id]'),true);assert.equal(h.run('draft.items[id].quantity'),'3');
 });
 test(`${role}/${cat}: leaving quantity with Next resolves deferred without losing value`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'qty');typeKey('2');deferActive();openCount(first,'qty');nextCell();`);assert.equal(h.run('seen(id)'),true);assert.equal(h.run('draft.deferred[id]'),undefined);assert.equal(h.run('draft.items[id].quantity'),'2');
 });
 test(`${role}/${cat}: explicit blank quantity Next marks skipped goods seen`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'qty');nextCell();`);assert.equal(h.run('seen(id)'),true);assert.equal(h.run('draft.items[id].quantity'),'');assert.equal(h.run('draft.items[id].stock'),'');
 });
 test(`${role}/${cat}: incomplete decimal blocks Next and preserves pending digits`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'qty');typeKey('.');nextCell();`);assert.equal(h.run('pos'),h.run('first'));assert.equal(h.run('draft.items[id].quantity'),'0.');assert.equal(h.run('seen(id)'),false);assert.match(h.run('lastToast'),/没写完/);
 });
 if(cat==='kr'||cat==='cn')test(`${role}/${cat}: stock-only zero counts seen, does not invent an order`,()=>{
  const h=setup(role,cat);h.run(`openCount(first,'stock');typeKey('0');openCount(target);`);assert.equal(h.run('seen(id)'),true);assert.equal(h.run('draft.items[id].stock'),'0');assert.equal(h.run('draft.items[id].quantity'),'');
 });
}
for(const role of ['owner','editor'])for(const cat of ['kr','cn','other','drinks']){
 function start(){
  const h=setup(role,cat);h.run("closePad();draft.scope=[viewCat];openCount(first,'qty')");return h;
 }
 test(role+'/'+cat+' scoped Next resolves deferred without replacing a positive quantity',()=>{
  const h=start();h.run("typeKey('2');deferActive();openCount(first,'qty');closePad()");
  assert.equal(h.run('deferred(id)'),true);assert.equal(h.run('seen(id)'),false);
  h.run("openCount(first,'qty');nextCell()");assert.equal(h.run('seen(id)'),true);
  assert.equal(h.run("draft.items[id].decision+'/'+draft.items[id].quantity"),'order/2');
 });
 test(role+'/'+cat+' scoped gap navigation and refresh leave a blank choice undecided',()=>{
  const h=start();h.run("deferActive();openCount(first,'qty');productNavigationAction({dataset:{act:'next-gap'}})();closePad()");
  const saved=JSON.parse(h.saved.get(h.run('KEY'))).draft,id=h.run('id');assert.equal(saved.deferred[id],true);assert.equal(saved.items[id].decision,'pending');
  h.run("openCount(first,'qty');nextCell()");assert.equal(h.run('draft.items[id].decision'),'skip');assert.equal(h.run('deferred(id)'),false);
 });
 test(role+'/'+cat+' unfinished decimal, invalid amount or missing unit never become a skip',()=>{
  const h=start();h.run("typeKey('.');nextCell()");assert.equal(h.run('pos'),h.run('first'));assert.equal(h.run('draft.items[id].quantity'),'0.');
  assert.equal(h.run('seen(id)'),false);h.run("Core().edit(draft,id,'quantity','9000000');nextCell()");
  assert.equal(h.run('pos'),h.run('first'));assert.equal(h.run('seen(id)'),false);
  h.run("Core().edit(draft,id,'quantity','5');Core().edit(draft,id,'unit','');nextCell()");
  assert.equal(h.run('seen(id)'),false);assert.equal(h.run('pos'),h.run('first'));assert.equal(h.run('draft.items[id].quantity'),'5');
 });
 test(role+'/'+cat+' blank Next respects sync conflict and does not count outside current scope',()=>{
  const h=start();h.run("cloudConflict=true");assert.throws(()=>h.run("nextCell()"),/同步/);
  assert.equal(h.run('draft.items[id].decision'),'pending');h.run("cloudConflict=false;pos=draft.catalog.findIndex(p=>!Core().inScope(draft,p));nextCell()");
  assert.equal(h.run("draft.items[draft.catalog[pos].id].decision"),'pending');
 });
}
for(const role of ['owner','editor'])test(role+' scoped order search Next commits a blank product, while a direct row switch does not',()=>{
 const h=setup(role,'drinks');
 h.run("closePad();draft.scope=['drinks'];screen='order';orderCat='drinks';query='콜라';globalThis.found=orderNavigationCells();globalThis.one=found[0].id;globalThis.two=found[1].id;openOrderKey(one);openOrderKey(two);");
 assert.equal(h.run('seen(one)'),false);
 h.run('openOrderKey(one);advanceOrder()');
 assert.equal(h.run('draft.items[one].decision'),'skip');assert.equal(h.run('seen(one)'),true);assert.equal(h.run('editId'),h.run('two'));
});
// This oracle follows the operator's decisions. It does not use the app's
// progress, quantity formatting, merge or summary routines to predict a result.
for(const role of ['owner','editor'])for(const route of ['count','order-search']){
 const actions=['next','hold','enter','erase-and-leave','open-and-leave'];
 for(const a of actions)for(const b of actions)test('shelf oracle '+[role,route,a,b].join('/'),()=>{
  const h=setup(role,'drinks'),isCount=route==='count';
  h.run("closePad();draft.scope=['drinks'];screen="+JSON.stringify(isCount?'count':'order')+";query='콜라';orderCat='drinks';globalThis.i=draft.catalog.findIndex(p=>p.id==='other:20');globalThis.one=draft.catalog[i].id;");
  let decision='pending',held=false,q='';
  for(const op of [a,b]){
   h.run(isCount?'openCount(i,"qty")':'openOrderKey(one)');
   const key=k=>(isCount?'typeKey':'typeOrderKey')+'('+JSON.stringify(k)+')',next=isCount?'nextCell()':'advanceOrder()';
   if(op==='next'){h.run(next);decision=q?'order':'skip';held=false;}
   if(op==='hold'){h.run('deferActive()');held=true;}
   if(op==='enter'){h.run(key('4')+';'+next);decision='order';q='4';held=false;}
   if(op==='erase-and-leave'){h.run(key('4')+';'+key('del')+';closePad()');decision='pending';q='';}
   if(op==='open-and-leave')h.run('closePad()');
   const actual=JSON.parse(h.run('JSON.stringify([draft.items[one].decision,draft.items[one].quantity,deferred(one),seen(one)])'));
   assert.deepEqual(actual,[decision,q,held,decision!=='pending'&&!held]);
   assert.equal(h.run("seenIn('drinks')"),decision!=='pending'&&!held?1:0);
   assert.equal(h.run('catalog().length'),5);
  }
 });
}
for(const role of ['owner','editor'])test(role+' legacy draft gathers cross-category holds and preserves stock/quantity navigation',()=>{
 const h=setup(role,'kr');h.run("closePad();globalThis.ids=['kr:43','cn:9','other:20'];draft.seen=Object.fromEntries(draft.catalog.map(p=>[p.id,true]));draft.deferred=Object.fromEntries(ids.map(id=>[id,true]));toggleReview();");
 assert.deepEqual(Array.from(h.run("Array.from(countRows().matchAll(/class=\"who\"[^>]*data-id=\"([^\"]+)\"/g),m=>m[1])")),['kr:43','cn:9','other:20']);
 h.run("openCount(draft.catalog.findIndex(p=>p.id==='kr:43'),'stock');nextCell()");
 assert.equal(h.run("draft.catalog[pos].id"),'kr:43');assert.equal(h.run('field'),'qty');assert.equal(h.run("deferred('kr:43')"),true);
 h.run('nextCell()');assert.equal(h.run("deferred('kr:43')"),false);assert.equal(h.run("seen('kr:43')"),true);assert.equal(h.run('heldCount()'),2);
});
