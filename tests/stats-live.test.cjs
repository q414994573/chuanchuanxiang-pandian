'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {open,report}=require('../redesign-preview/order-stats.cjs');
const {filterRows}=require('../redesign-preview/stats-filters.cjs');
const {render}=require('../redesign-preview/stats-rank.cjs');

const products=[{id:'kr:21',name:'꽃빵',cat:'kr',alias:'花卷',unit:'봉'}],day='2026-12-15';
function row(revision,n,date=day,unit='봉',scope=['kr']){
 return {id:'count-'+date,date,revision,mutationId:'save'+revision,orderStage:'finalized',
  quantities:{'kr:21':n*1000},units:{'kr:21':unit},snapshot:JSON.stringify({catalog:products,date,scope})};
}
const head=(n,stage='finalized')=>({orderId:'count-'+day,stage,date:day,revision:n,mutationId:'save'+n});
const tick=()=>new Promise(r=>setImmediate(r));
async function fixture(t){
 const requests=[],before=global.document,now=Date.now;
 t.after(()=>{Date.now=now;if(before===undefined)delete global.document;else global.document=before;});
 Date.now=()=>Date.parse('2026-12-16T08:00:00Z');
 class Node{
  constructor(){this.style={};this.dataset={};this.innerHTML='';}
  append(){}setAttribute(){}focus(){}remove(){}removeEventListener(){}
  replaceChildren(){this.innerHTML='';}
  addEventListener(name,cb){this['on'+name]=cb;}
  attachShadow(){return ui;}
  showModal(){this.open=true;}
  set innerHTML(v){this.text=v;this.nodes={};}
  get innerHTML(){return this.text;}
  querySelector(q){
   if(q==='#ccx-order-stats'||q==='body > .banner')return null;
   const node=this.nodes[q]??=new Node();
   if(q==='#stats-update'&&node.hidden===undefined)node.hidden=/id="stats-update"[^>]*hidden/.test(this.text);
   return node;
  }
  querySelectorAll(){return [];}
 }
 const ui=new Node(),box=new Node();
 global.document=Object.assign(new Node(),{body:new Node(),hidden:false,createElement:tag=>tag==='dialog'?box:new Node()});
 const get=q=>ui.querySelector(q),text=(q='#rows')=>get(q).innerHTML.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
 async function go(action){
  ui.onclick({target:{closest:()=>({dataset:typeof action==='string'?{go:action}:action,tagName:'BUTTON'})},stopPropagation(){}});
  await tick();
 }
 const api={read:()=>[row(1,1)],statistics(a,b){requests.push([a,b]);return this.read(a,b);}};
 const state={api,requests,get,go,text,box};
 open({api,products,valid:()=>true,head:head(1),subscribe:fn=>{state.notify=fn;return ()=>{state.notify=null;};}});
 await tick();
 return state;
}

test('statistics: overlapping comparison windows use the same revision for every shared day',async t=>{
 const {api,requests,go,get,text}=await fixture(t);
 await go({tab:'compare'});
 await go('compareDates');
 get('[name=from]').value='2026-12-13';get('[name=to]').value='2026-12-16';
 requests.length=0;
 api.read=()=>requests.length===1?[row(2,3)]:[row(3,6)];
 await go('apply');
 assert.deepEqual(requests,[['2026-12-13','2026-12-16']]);
 assert.match(text(),/持平 本期 3봉 对比期 3봉/);
 // Compare Dec 13-15 with Dec 15-16. The 15th must appear in both,
 // the 14th in the primary range only, and the 16th only in the reference.
 api.read=(a,b)=>[row(1,2,'2026-12-14'),row(2,3),row(1,7,'2026-12-16')].filter(o=>a<=o.date&&o.date<=b);
 await go('custom');get('[name=from]').value='2026-12-13';get('[name=to]').value=day;await go('apply');
 await go('compareDates');get('[name=from]').value=day;get('[name=to]').value='2026-12-16';
 requests.length=0;await go('apply');
 assert.deepEqual(requests,[['2026-12-13','2026-12-16']]);
 assert.match(text(),/−50% 本期 5봉 对比期 10봉/);
});

test('statistics: a newer final or reopen flags the open report without disrupting filters or starting another read',async t=>{
 const state=await fixture(t),{api,requests,go,get,text,notify,box}=state;
 assert.match(text(),/1봉/);
 notify(head(1));assert.equal(get('#stats-update').hidden,true);
 await go('filters');const sheet=get('#shade');
 api.read=()=>[row(2,3)];notify(head(2));
 assert.equal(get('#shade'),sheet);assert.match(sheet.innerHTML,/组合筛选/);
 assert.equal(get('#stats-update').hidden,false);
 await go('cancel');await go({tab:'rank'});await go({tab:'products'});
 assert.equal(get('#stats-update').hidden,false);
 assert.equal(requests.length,1);await go('refreshStats');
 assert.match(text(),/3봉/);assert.equal(get('#stats-update').hidden,true);
 await go({index:0});assert.match(text('.detail'),/第 2 版 3봉/);
 notify(head(3,'draft'));assert.equal(get('#stats-update').hidden,false);
 api.read=()=>[];await go('refreshStats');
 assert.equal(get('#total').textContent,'无定稿');
 notify(head(4,'draft'));assert.equal(get('#stats-update').hidden,true);
 box.onclose();assert.equal(state.notify,null);
});

test('statistics: returning to an unfinished sheet defers revalidation through apply and cancel',async t=>{
 const {requests,api,go,get,text}=await fixture(t);
 const resume=()=>{document.hidden=true;document.onvisibilitychange();document.hidden=false;document.onvisibilitychange();};
 await go('filters');api.read=()=>[row(2,3)];
 const sheet=get('#shade');resume();await tick();
 assert.equal(get('#shade'),sheet);assert.equal(requests.length,1);
 await go('apply');assert.match(text(),/3봉/);assert.equal(requests.length,2);
 await go('custom');get('[name=from]').value=day;api.read=()=>[row(3,6)];
 resume();await tick();assert.equal(get('[name=from]').value,day);
 await go('cancel');assert.match(text(),/6봉/);assert.equal(requests.length,3);
});

for(const [panel,type,property,before,edited] of [
 ['cats','checkbox','checked',false,true],
 ['filters','number','value','','0'],
 ['filters','select-one','value','包','箱'],
 ['custom','date','value','2026-12-15','2026-12-16']
])test('statistics: an implicit close keeps a changed '+type+' until cancelled or reverted',async t=>{
 const {go,get,box,requests}=await fixture(t);
 const sheet=get('#shade'),control={type,[property]:before};
 sheet.querySelectorAll=selector=>selector==='input,select'?[control]:[];
 await go(panel);
 const pending=sheet.innerHTML;
 const back=()=>{
  let prevented=false;
  box.oncancel({preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
 };
 control[property]=edited;
 back();
 assert.equal(sheet.innerHTML,pending);
 assert.match(get('#shade .unsaved').textContent,/应用.*取消/);
 assert.equal(get('#base').inert,true);
 assert.equal(control[property],edited);
 control[property]=before;
 if(type==='number'){
  control.validity={badInput:true};back();
  assert.equal(sheet.innerHTML,pending);
  control.validity.badInput=false;
 }
 back();
 assert.equal(sheet.innerHTML,'');
 assert.equal(get('#base').inert,false);
 await go(panel);
 control[property]=edited;
 await go('cancel');
 assert.equal(sheet.innerHTML,'');
 assert.equal(requests.length,1);
});

test('statistics: a later refresh wins even if the previous read completes last',async t=>{
 const {api,go,text}=await fixture(t);
 let done;api.read=()=>new Promise(r=>{done=r;});
 await go('refresh');api.read=()=>[row(3,6)];await go('refresh');
 assert.match(text(),/6봉/);done([row(2,3)]);await tick();
 assert.match(text(),/6봉/);assert.doesNotMatch(text(),/3봉/);
});

test('statistics: covered zero after mixed units is a decline only under all units',()=>{
 const prior=report([row(1,1,'2026-12-13','박스'),row(1,2,'2026-12-14')],products,'2026-12-13','2026-12-14');
 const now=o=>report([o],products,day,day);
 const down=(o,unit='')=>filterRows(now(o),prior,{unit,trend:'down'});
 const rows=down(row(2,0));
 assert.equal(rows.length,1);
 assert.match(render({tab:'rank',rank:'decline',prior,rows}),/上榜 1 样 · 2 项/);
 assert.equal(down(row(2,0),'봉').length,0);
 assert.equal(down(row(2,0,day,'봉',['cn'])).length,0);
 assert.equal(down(row(2,1,day,'박스')).length,0);
 assert.equal(filterRows(now(row(2,0)),prior,{trend:'up'}).length,0);
});
