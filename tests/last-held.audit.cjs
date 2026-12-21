// Isolated, repeatable omission audit. Run from the project root with
// node tests/last-held.audit.cjs. No database, credentials or external recipients.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {client,Core}=require('./order-audit/fixture.cjs');
const files=['catalog-legacy.json','catalog-v137.json','catalog-v138.json','catalog-v142.json','catalog-v144.json','catalog-v146.json','catalog-v147.json','catalog-v149.json','catalog-v150.json','catalog-v151.json','current-order.json'];
const cats=['kr','cn','other','drinks'],drinks=new Set(['other:18','other:19','other:20','other:21','other:22']);
const cat=p=>drinks.has(p.id)?'drinks':p.cat;
const out={catalogs:[],lastHeld:0,confirmedEmpty:0,confirmedOrder:0,scopeLists:0,heldIdsCompared:0};
for(const [v,filename] of files.entries()){
 const src=JSON.parse(fs.readFileSync(path.join(__dirname,'..',filename))),{h}=client(v%2?'editor':'owner');
 h.ctx.auditSource=src;const blank=Core.create(src,'2026-12-07','count-last-held-audit');blank.scope=cats;blank.deferred={};blank.seen={};
 for(const p of src.products){const row=blank.items[p.id];row.unit=p.unit||(p.id==='cn:45'?'봉':'세트');Core.edit(blank,p.id,'decision','skip');blank.seen[p.id]=true;}
 h.ctx.baseAudit=blank;h.run("source=auditSource;order=null;sample=false;screen='count';query='';keypad=false;textMode=false;onlyMissing=true;moduleEnd=false;viewCat='kr';user={uid:'audit-member'};member={role:'owner'};peerEnabled=true;peerViewing=true;flushCloud=()=>{};peerApi={amend(){}};globalThis.rowIds=()=>Array.from(countRows().matchAll(/class=\"who\"[^>]*data-id=\"([^\"]+)\"/g),m=>m[1]);");
 out.catalogs.push(src.products.length);
 for(const [i,p] of src.products.entries()){
  h.ctx.auditId=p.id;h.ctx.auditQuantity=i%2?'2.005':'';
  h.run("draft=C.clone(baseAudit);onlyMissing=true;pos=draft.catalog.findIndex(x=>x.id===auditId);viewCat='kr';Core().edit(draft,auditId,'quantity',auditQuantity);draft.deferred[auditId]=true;draft.seen[auditId]=false;peerBase=peerLatest={localId:draft.id,orderId:draft.id,stage:'draft',revision:1,draft:C.clone(draft)};cloudConflict=false;");
  assert.deepEqual(Array.from(h.run('rowIds()')),[p.id]);
  assert.equal(h.run('firstGap()'),i);assert.equal(h.run('allSeen()'),false);assert.equal(h.run("draftDockContent().includes('data-act=\"confirm\"')"),false);
  // Rehydrate the saved state and confirm from the actual counting keypad.
  h.run("saveLocalEnvelope();draft=null;loadLocal();onlyMissing=true;openCount(pos,'qty');nextCell();");
  assert.equal(h.run('allSeen()'),true);assert.equal(h.run('heldCount()'),0);assert.deepEqual(Array.from(h.run('rowIds()')),[]);
  assert.equal(h.run("draftDockContent().includes('data-act=\"confirm\"')"),true);
  for(const category of cats){
   const expected='12/7 천천향 주문\n'+(i%2&&category===cat(p)?(p.id==='kr:59'?'고추장(1kg)':p.name)+' 2.005'+blank.items[p.id].unit:'这次不订');
   assert.equal(h.run('blockText('+JSON.stringify(category)+')'),expected,filename+' '+p.id+' '+category);
  }
  out.lastHeld++;if(i%2)out.confirmedOrder++;else out.confirmedEmpty++;
 }
 // Each supported nonempty category selection, including combinations which
 // omit the current navigation tab. Expected IDs come from source catalog rows.
 for(let mask=1;mask<16;mask++){
  const scope=cats.filter((_,j)=>mask&(1<<j));h.ctx.auditScope=scope;
  h.run("draft=Core().create(source,'2026-12-07','count-mask-audit');draft.scope=auditScope;draft.deferred={};onlyMissing=true;keypad=false;pos=0;viewCat='kr';for(const [i,p] of draft.catalog.entries())if(i%4!==1&&Core().inScope(draft,p))draft.deferred[p.id]=true;else Core().edit(draft,p.id,'decision','skip');");
  const expected=src.products.filter((p,i)=>i%4!==1&&scope.includes(cat(p))).map(p=>p.id);
  assert.deepEqual(Array.from(h.run('rowIds()')),expected);
  assert.equal(h.run('heldCount()'),expected.length);out.scopeLists++;out.heldIdsCompared+=expected.length;
 }
}
console.log(JSON.stringify({...out,mismatches:0}));
