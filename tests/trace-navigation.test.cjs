'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const open=require('../redesign-preview/trace-view.cjs'),Core=require('../count-core.js');
const product={id:'kr:21',cat:'kr',name:'花卷',unit:'봉'};
const today='2026-12-15',yesterday='2026-12-14';
function head(id,date,amount,revision,who='甲'){
 const item={decision:'order',quantity:String(amount),unit:product.unit};
 const t=Date.parse(date+'T12:21:00Z')+revision;
 const change={t,u:who,n:who,k:'定稿后修改',id:product.id,a:'未盘',b:amount+'봉'};
 const draft={id,date,scope:['kr'],catalog:[product],items:{[product.id]:item},status:'reviewed',trace:{id,events:[change]}};
 return {draft,orderId:id,stage:'finalized',revision,mutationId:'m'+revision,date,updatedAt:t};
}
const first=head('count-current',today,1,60),second=head('count-current',today,3,61,'乙');
const prior=head('count-prior',yesterday,4,57),other=head('count-other',today,6,58);
function order(r){
 return {id:r.orderId,revision:r===second?2:1,mutationId:r.mutationId,date:r.date,orderStage:'finalized',
  updatedAt:r.updatedAt,snapshot:JSON.stringify(r.draft),units:{[product.id]:product.unit},
  quantities:{[product.id]:Number(r.draft.items[product.id].quantity)*1000}};
}
function dialog(t,{onDate,read,record=first,archived=false}={}){
 const node=()=>({selectedIndex:0,value:'',options:[{},{}],selectedOptions:[{}],replaceChildren(){}});
 const [date,search,picker,person,status,out]=Array.from({length:6},node);
 const parts={article:out};
 const modal={setAttribute(){},addEventListener(){},showModal(){this.open=true;},
  querySelector:s=>parts[s]??(parts[s]=node()),
  querySelectorAll:s=>s==='input'?[date,search]:s==='select'?[picker,person,status]:[]};
 const prev=global.document;
 global.document={createElement:()=>modal,body:{style:{},append(){}}};
 t.after(()=>{if(prev===undefined)delete global.document;else global.document=prev;});
 let notify;
 open({Core,record,archived,api:{onDate,history:async()=>[]},peerApi:{read},subscribe:fn=>{notify=fn;}});
 return {notify,stamp:()=>parts['[data-tr-time]']?.textContent,text:()=>out.innerHTML.replace(/<[^>]+>/g,' ').replace(/\s+/g,' '),
  selection:()=>parts['#tr-which'].hidden?'':parts['#tr-which'].textContent,
  date:day=>{date.value=day;return date.onchange();},
  pick:index=>{picker.selectedIndex=index;picker.onchange();},
  latest:()=>modal.onclick({target:{closest:()=>({dataset:{tr:'latest'}})}})};
}
test('returning from another date shows the amended quantity and actor without an extra read',async t=>{
 let reads=0;
 const view=dialog(t,{onDate:async d=>[order(d===today?second:prior)],read:async()=>{reads++;return second;}});
 await view.date(yesterday);view.notify(second);
 assert.match(view.text(),/4봉/);
 await view.date(today);
 assert.match(view.text(),/3봉 乙/);
 assert.equal(reads,0);
});
test('a second order chosen on the same day stays selected while the current one changes',async t=>{
 const view=dialog(t,{onDate:async()=>[order(first),order(other)]});
 await view.date(today);view.pick(1);view.notify(second);
 assert.match(view.text(),/6봉/);
 view.pick(0);assert.match(view.text(),/3봉 乙/);
});
test('a slow current read cannot undo a newer shared update while the picker is loading',async t=>{
 const pending=Promise.withResolvers();
 const view=dialog(t,{read:()=>pending.promise});
 const done=view.latest();view.notify(second);pending.resolve(first);await done;
 assert.match(view.text(),/3봉 乙/);
});
test('a date query ahead of the listener reconciles the shared head once',async t=>{
 let reads=0;
 const view=dialog(t,{onDate:async()=>[order(second)],read:async()=>{reads++;return second;}});
 await view.date(today);
 assert.match(view.text(),/3봉 乙/);
 assert.equal(reads,1);
});
test('an older date response cannot switch the selection back during reconciliation',async t=>{
 const pending=Promise.withResolvers();
 const view=dialog(t,{onDate:async d=>[order(d===today?second:prior)],read:()=>pending.promise});
 const done=view.date(today);await new Promise(resolve=>setImmediate(resolve));
 await view.date(yesterday);pending.resolve(second);await done;
 assert.match(view.text(),/4봉/);
});
test('an archived selection remains still until the user explicitly opens the current order',async t=>{
 const view=dialog(t,{record:prior,archived:true,read:async()=>second});
 view.notify(second);
 assert.match(view.text(),/4봉/);
 await view.latest();
 assert.match(view.text(),/3봉 乙/);
});
test('an old date response cannot cover a newer update already in the subscription',async t=>{
 const pending=Promise.withResolvers();
 const view=dialog(t,{onDate:()=>pending.promise});
 const done=view.date(today);view.notify(second);pending.resolve([order(first)]);await done;
 assert.match(view.text(),/3봉 乙/);
});
test('a newer order document and a still-stale head prompt a retry instead of showing old values',async t=>{
 const view=dialog(t,{onDate:async()=>[order(second)],read:async()=>first});
 await view.date(today);
 assert.match(view.text(),/版本尚未对上/);
 assert.doesNotMatch(view.text(),/1봉/);
});
test('starting a different order keeps the selection and marks it as superseded',async t=>{
 const next=head('count-next',today,7,62);
 const view=dialog(t,{read:async()=>next});
 view.notify(next);
 assert.match(view.text(),/1봉/);
 assert.match(view.selection(),/已换单/);
 await view.latest();
 assert.match(view.text(),/7봉/);
 assert.equal(view.selection(),'');
});
test('same save accepts a newer server stamp across midnight and ignores older responses',t=>{
 const view=dialog(t);
 view.notify({...first,updatedAt:'2026-12-15T15:07:28Z'});
 assert.equal(view.stamp(),'12-16 00:07 更新');
 view.notify(first);
 view.notify({...first,updatedAt:null});
 assert.equal(view.stamp(),'12-16 00:07 更新');
});
