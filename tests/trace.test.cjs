'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Core=require('../count-core.js'),source=require('../current-order.json');
const {merge,trace:T}=require('../redesign-preview/shared-draft.cjs');
const start=()=>({...Core.create(source,'2026-12-11','demo'),scope:['kr'],seen:{}});
test('parallel handoff uses committed deltas; a view and a finalization never take ownership',()=>{
 const d=start(),a=Core.clone(d),b=Core.clone(d);
 Core.edit(a,'kr:7','decision','skip');T.hint(a,'kr:7','yu','next');
 Core.edit(b,'kr:4','quantity','1');
 const first=merge(d,a,d);T.record(d,first,Core,'yu','于姐','save',a);
 const second=merge(d,b,first);T.record(first,second,Core,'dw','大伟','save',b);
 const view=Core.clone(second);T.record(second,view,Core,'boss','老板娘');
 assert.deepEqual(view,second);
 const final=Core.clone(second);T.record(second,final,Core,'boss','老板娘','finalize');
 const rows=T.events(final);
 assert.deepEqual(rows.map(e=>e.k),['直接下一项','换人操作','填写订货','确认整单']);
 assert.equal(rows[0].n,'于姐');assert(!rows[1].left.includes('kr:7'));assert(rows[1].left.includes('kr:4'));assert(!rows[1].left.includes('cn:45'));
 assert.equal(rows[2].n,'大伟');assert.equal(rows[3].id,undefined);
 const changed=Core.clone(final);Core.edit(changed,'kr:4','quantity','3');T.record(final,changed,Core,'boss','老板娘','amend');
 assert.equal(T.events(changed).at(-1).k,'定稿后修改');assert.equal(T.events(changed).length,5);
});
test('legacy draft, explicit skip, deferred, cancellation, foreign account hint and changed order',()=>{
 let d=start();assert.deepEqual(T.events(d),[]);
 for(const [action,value,expected] of [['quantity','2','填写订货'],['quantity','','清空数量'],['decision','skip','确认不订'],['hold',true,'标为待定']]){
  const next=Core.clone(d);
  if(action==='hold')next.deferred={'kr:7':true};else Core.edit(next,'kr:7',action,value);
  T.hint(next,'kr:7','other','next');T.record(d,next,Core,'yu','于姐','save',next);
  assert.equal(T.events(next).at(-1).k,expected);d=next;
 }
 d.id='different';assert.deepEqual(T.events(d),[]);
});
test('bounded history preserves most recent operation and declares truncation',()=>{
 const d=start();d.trace={id:d.id,events:Array(1000).fill({u:'dw',n:'大伟',k:'填写订货',t:1,id:'kr:4',b:'1봉'})};
 const next=Core.clone(d);Core.edit(next,'kr:7','quantity','1');T.record(d,next,Core,'yu','于姐');
 assert(next.trace.partial);assert(T.events(next).length<=800);assert.equal(T.events(next).at(-1).id,'kr:7');
 assert(Buffer.byteLength(JSON.stringify(next.trace))<=100000);
});
const fs=require('node:fs');
const ui=fs.readFileSync(require.resolve('./redesign-interactions.test.cjs'),'utf8');
const harness=Function('require','Core','source',"const fs=require('node:fs'),vm=require('node:vm');"+ui.slice(ui.indexOf('function harness('),ui.indexOf("test('production mode"))+';return harness;')(require,Core,source);
for(const erase of [true,false])test('actual next shortcut: '+(erase?'erased quantity':'blank item'),()=>{
 const h=harness();
 h.run("member={name:'于姐',role:'editor'};user={uid:'yu'};screen='count';viewCat='kr';draft.scope=['kr'];openCount(draft.catalog.findIndex(p=>p.id==='kr:7'),'qty');");
 if(erase)h.run("writeCell('2');writeCell('');");
 h.run("nextCell()");
 const local=h.run('draft');
 assert.equal(local.items['kr:7'].decision,'skip');
 const next=Core.clone(local);T.record(start(),next,Core,'yu','于姐','save',local);
 assert.equal(T.events(next)[0].k,erase?'删空后不订':'直接下一项');
});
test('trace only appears for signed-in shared users',()=>{
 const h=harness();
 h.run("member={name:'大伟',role:'owner'};user={uid:'dw'};peerEnabled=true;");
 assert.match(h.run('moreHtml()'),/data-act="trace-open"/);
 assert.doesNotMatch(h.run('moreHtml()'),/data-pane="log"/);
 assert.doesNotMatch(h.run('member=null;user=null;moreHtml()'),/data-act="trace-open"/);
});
