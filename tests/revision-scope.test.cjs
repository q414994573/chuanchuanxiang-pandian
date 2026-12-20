'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client,Core,source}=require('./order-audit/fixture.cjs');
const C=require('../cloud/core.cjs');
const Flow=require('../redesign-preview/count-flow.cjs');
const Time=require('../redesign-preview/display-time.cjs');
const cats=Flow.CATS.map(([id])=>id);
const start=Date.parse('2026-12-15T20:37:00+09:00');
function saved(scope,amounts,revision){
 const d=Core.create(source,'2026-12-15','count-scope-revisions');
 d.scope=scope;
 for(const p of d.catalog){
  if(!Core.inScope(d,p))continue;
  if(amounts[p.id])Core.edit(d,p.id,'quantity',String(amounts[p.id]));
  Core.finish(d,p.id,!amounts[p.id]);
 }
 d.status='reviewed';
 return {...C.submission(d,Core,source),id:d.id,revision,orderStage:'finalized',mutationId:'save-scope-'+revision,
  updatedAt:new Date(start+revision*60000).toISOString(),
  updatedBy:revision===1?'editor':'someone-else',updatedByName:revision===1?'于姐':'大伟'};
}
function attach(original,current){
 const {h}=client('editor');
 h.ctx.list=[current,{...original,revision:2,mutationId:'save-scope-2',updatedAt:new Date(start+120000).toISOString(),orderStage:'pending'},original];
 h.run(`
 releaseLocked=false;window.localStorage=localStorage;
 clockAnchor={epoch:sessionEpoch,source:'server',ms:Date.parse('2026-12-15T21:00:00+09:00'),tick:clockTick(),wall:Date.now(),slack:0};
 draft=JSON.parse(list[0].snapshot);
 peerLatest=peerBase={orderId:list[0].id,localId:draft.id,stage:'finalized',date:draft.date,revision:55,mutationId:list[0].mutationId,draft:C.clone(draft)};
 acceptOrder(list[0]);history=list;screen='order';orderCat=draft.scope[0];syncThread();
 function reveal(part){orderThread.see(list[0].mutationId,part);}
 `);
 return h;
}
function complete(h){
 assert.equal(h.run('orderThread.unread().length'),0);
 assert.equal(h.run('bossChanges().length'),0);
 assert.match(h.run('yellowBanner()'),/data-act="order-thread"/);
 assert.doesNotMatch(h.run('yellowBanner()'),/order-summary|thread-retry|知道了/);
}
for(const cat of cats)test('removed category changes are visible only in the summary and history / '+cat,()=>{
 const p=source.products.find(p=>Flow.catOf(p)===cat&&p.unit);
 const before=saved(cats,{[p.id]:2},1),after=saved(cats.filter(c=>c!==cat),{},3);
 const h=attach(before,after);
 h.ctx.cat=cat;h.ctx.productId=p.id;
 assert.equal(h.run('bossChanges()[0].id'),p.id);
 assert.ok(h.run('yellowBanner()').includes('移出'+Flow.NAMES[cat]+'（原订 1 样）'));
 assert.doesNotMatch(h.run('yellowBanner()'),/只看(?:本版|未确认)变动/);
 assert.equal(h.run('product(productId)'),undefined);
 assert.equal(h.run('orderedCount(cat)'),0);
 assert.match(h.run('blockText(cat)'),/这次不订$/);
 const html=h.run('Time.historyHtml(rawCatalog(),history,true)');
 assert.ok(html.includes('2'+p.unit+' → 移出本单范围'));
 assert.doesNotMatch(html,/本次不订/);
 assert.equal(html.match(/data-cloud="restore"/g).length,3);
 assert.deepEqual(Array.from(h.run('orderThread.unread()[0].parts')),[p.id,'scope']);
 h.run("reveal('scope')");
 assert.equal(h.run("orderThread.unread().length"),1,'reading a scope alone does not read the removed product');
 h.run('reveal(productId)');complete(h);
});
test('adding an uncovered category is distinct from a cancellation and coexists with ordinary edits',()=>{
 const h=attach(saved(['kr','drinks'],{'kr:21':1,'other:20':3},1),saved(['kr','cn'],{'kr:21':2,'cn:4':4},3));
 const banner=h.run('yellowBanner()'),html=h.run('Time.historyHtml(rawCatalog(),history,false)');
 assert.match(banner,/新增中国食品（现订 1 样）/);
 assert.match(banner,/移出饮料（原订 1 样）/);
 assert.match(banner,/order-summary/);
 assert.doesNotMatch(banner,/只看(?:本版|未确认)变动|知道了/);
 assert.match(html,/未覆盖 → 4봉/);assert.match(html,/3박스 → 移出本单范围/);assert.match(html,/1봉 → 2봉/);
 assert.doesNotMatch(html,/本次不订|data-cloud="restore"/);
 assert.equal(h.run("bossChanges().find(c=>c.id==='cn:4').previous"),'未覆盖');
 assert.equal(h.run("bossChanges().find(c=>c.id==='other:20').next"),'移出本单范围');
 assert.equal(h.run("bossChanges().find(c=>c.id==='kr:21').previous"),'1봉');
 assert.match(h.run("blockText('kr')"),/꽃빵 2봉/);
 assert.equal(h.run("rowsOf('cn').active[0].id"),'cn:4');
 h.run("reveal('cn:4');reveal('kr:21');reveal('other:20')");
 assert.equal(h.run('orderThread.unread().length'),1);
 h.run("reveal('scope')");complete(h);
});
test('scope-only changes can be read even with no positive quantities',()=>{
 const h=attach(saved(cats,{},1),saved(['kr'],{},3));
 assert.match(h.run('yellowBanner()'),/盘货范围有变化.*移出中国食品（原订 0 样）/);
 assert.deepEqual(Array.from(h.run('orderThread.unread()[0].parts')),['scope']);
 h.run("reveal('scope')");complete(h);
});
test('legacy snapshots, missing revisions and incomplete data do not fabricate a scope change',()=>{
 const a=saved(cats,{'cn:4':2},1),b=saved(['kr'],{},3);
 const h=attach(a,b);
 assert.equal(Time.scopeChange({...a,snapshot:''},b),null);
 assert.equal(Time.scopeChange({...a,snapshot:'{}'},b),null);
 assert.equal(Time.scopeChange({...a,id:'count-different'},b),null);
 assert.match(Time.historyHtml([], [b,a],false),/中间版本不完整/);
 assert.doesNotMatch(Time.historyHtml([], [b,a],false),/移出/);
 h.run("history=C.clone(history);delete history[1].quantities['cn:4']");
 assert.match(h.run('yellowBanner()'),/thread-retry/);
 assert.doesNotMatch(h.run('yellowBanner()'),/order-summary|移出|新增/);
 assert.equal(h.run('bossChanges().length'),0);
});
