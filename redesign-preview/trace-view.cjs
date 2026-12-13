'use strict';
const Sheet=require('./action-sheet.cjs');
const Period=require('./period.cjs');
const {events,state,expand}=require('./trace.cjs');
const Result=require('./item-result.cjs');
const {label,filterTrace,firstSigner,ownerOf}=require('./trace-filter.cjs');
const {textQuantity}=require('../cloud/core.cjs');
const Time=require('./display-time.cjs');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function unpack(o){
 const d=JSON.parse(o.snapshot||o.body);
 if(o.quantities)for(const p of d.catalog){
  const r=d.items[p.id],v=o.quantities[p.id];
  if(v==null)continue;
  // Preserve an equivalent saved spelling (e.g. 1.50) for the trace comparison.
  const same=v>0&&Result.current(d,p.id)==='已订'&&Math.round(Number(r.quantity)*1000)===v;
  if(!same)r.quantity=textQuantity(v);
  r.decision=v?'order':'skip';r.unit=o.units?.[p.id]||'';
 }
 return d;
}
module.exports=function open({api,peerApi,record,Core,trigger,feedback,archived=false,opened=null,subscribe,canRestore=()=>false,restore}){
 // Reuse the app's device preferences and gesture guard. Never play on a redraw.
 if(trigger)feedback?.(trigger);
 const modal=document.createElement('dialog');
 modal.className='ccx-trace';modal.setAttribute('aria-label','盘货轨迹');
 modal.innerHTML=`<header><button data-tr="back">‹ 返回</button><b>盘货轨迹</b><button data-tr="latest">当前单</button></header>
 <main><section class="tr-filter"><div><input aria-label="订单日期" type="date"><select aria-label="选择盘货"></select></div>
 <div class="tr-fields"><input type="search" placeholder="搜商品名或别名，如 大葱" aria-label="搜索商品">
 <div><select aria-label="操作人"></select><select aria-label="订货状态"><option>全部状态</option><option>已订</option><option>不订</option><option>待定</option><option>未盘</option><option>有变动</option></select></div></div>
 <nav>${['商品','时间轴','交接记录','核查清单','订单版本'].map((x,i)=>`<button data-tr="tab" data-i="${i}">${x}</button>`).join('')}</nav><div class="tr-categories" role="group" aria-label="商品分类" hidden></div></section>
 <article aria-live="polite"></article></main>`;
 const $=s=>modal.querySelector(s),[date,search]=modal.querySelectorAll('input'),[picker,person,status]=modal.querySelectorAll('select'),out=$('article');
 let retryLatest=false,docs=[],d,tab=0,expanded='',request=0,historyId='',cursor,rows,scroll=0;
 const orders=new WeakMap(),signers=new Map(),checking=new Set();
 const bar=$('.tr-categories');
 let category='';
 const pages=new Map(),views=new WeakMap(),pending=new WeakSet(),failed=new WeakSet();
 const visible=()=>views.get(d)||d;
 function readPage(key){
  if(!pages.has(key))pages.set(key,Promise.resolve().then(()=>peerApi.readTracePage(key))
   .catch(err=>{pages.delete(key);throw err;}));
  return pages.get(key);
 }
 async function loadPages(source){
  pending.add(source);
  try{views.set(source,await expand(source,readPage));}
  catch{failed.add(source);pages.clear();}
  finally{pending.delete(source);}
  if(modal.open&&source===d){people(person.value);if(tab!==4)draw();}
 }

 const time=t=>Time.show(t,d.date);
 function selectedTime(){
  const current=orders.get(d)||(d===record?.draft?record:null);
  return current?.updatedAt===null&&current===record&&!archived?'更新时间同步中':Time.update(current);
 }
 function stamp(){return '<span data-tr-time>'+esc(selectedTime())+'</span>';}
 function orderMeta(){
  return orders.get(d)||((d===record?.draft&&record.orderId)?{id:record.orderId}:null);
 }
 function drawCategories(groups,selected){
  bar.hidden=!groups.length;
  if(!groups.length){bar.replaceChildren();return;}
  if(bar.childElementCount!==groups.length||groups.some(([id],i)=>bar.children[i]?.dataset.cat!==id)){
   bar.innerHTML=groups.map(([id])=>`<button type="button" data-tr="cat" data-cat="${esc(id)}"></button>`).join('');
  }
  groups.forEach(([id,title,n],i)=>{
   const b=bar.children[i];
   b.setAttribute('aria-pressed',String(id===selected));
   b.innerHTML=esc(title)+'<small>'+n+'</small>';
  });
 }
 function signerText(id){
  if(!id)return '定稿人未记录';
  if(signers.has(id))return signers.get(id)?'首次定稿人 '+signers.get(id):'首次定稿人未记录';
  if(!checking.has(id)){
   checking.add(id);
   // For old orders without item traces, fetch only revision 1 once per dialog.
   Promise.resolve().then(()=>api.history(id,1)).then(list=>{
    if(!signers.has(id))signers.set(id,firstSigner(list));
   }).catch(()=>{}).finally(()=>{
    const target=$('[data-first-signer]');
    if(modal.open&&target&&orderMeta()?.id===id)target.textContent=signerText(id);
   });
   return '正在核对首次定稿人…';
  }
  return '暂无法核实首次定稿人';
 }
 let versions=[],versionId='';
 function fromOrder(o){
  const x=unpack(o);x.date=o.date||x.date;
  x.status=o.orderStage==='finalized'?'reviewed':'draft';
  orders.set(x,{id:o.id,revision:o.revision,date:x.date,updatedAt:o.updatedAt,createdAt:o.createdAt});
  return x;
 }
 async function showVersions(){
  const token=++request;
  versions=[];versionId='';
  const meta=orderMeta();
  if(!meta||!meta.id){out.textContent='这份草稿还没有订单版本。';return;}
  out.textContent='正在读取订单版本…';
  try{
   const list=await api.history(meta.id,meta.revision??Number.MAX_SAFE_INTEGER);
   // A draft save replaces the local object but does not change this order's versions.
   if(token!==request||tab!==4||orderMeta()?.id!==meta.id)return;
   if(!list.length){out.textContent='暂无已提交的订单版本。';return;}
   versions=list;versionId=meta.id;
   const signer=firstSigner(list);if(signer)signers.set(meta.id,signer);
   const labeled=list.map((v,i)=>{
    const prev=list[i+1],final=v.orderStage==='finalized';
    const action=final?(prev?.orderStage==='finalized'?'定稿后修改':v.revision===1?'首次定稿':prev?'确认定稿':'已定稿'):prev?.orderStage==='finalized'?'重新修改':'保存订单';
    return {...v,updatedByName:(v.updatedByName||'授权用户')+' · '+action};
   });
   out.innerHTML='<p>共 '+list.length+' 个版本 · 最新在前 · 韩国时间 · '+stamp()+'</p>'+Time.historyHtml(d.catalog,labeled,canRestore(versionId)).replaceAll('data-cloud="restore"','data-tr="restore"');
  }catch{
   if(token===request&&tab===4&&orderMeta()?.id===meta.id)out.innerHTML='<p>暂时读不到订单版本，请检查网络。</p><button data-tr="versions">重试</button>';
  }
 }
 const overflow=document.body.style.overflow;
 document.body.style.overflow='hidden';document.body.append(modal);
 let unsubscribe;
 modal.onclose=()=>{unsubscribe?.();request++;document.body.style.overflow=overflow;modal.remove();};
 // Safari may paint the first dialog button's focus ring even after a tap.
 // Keep native focus and restore its indicator before any keyboard navigation.
 if(trigger?.detail>0||trigger?.pointerType){
  const backButton=$('[data-tr="back"]');
  backButton.style.outline='none';
  const restoreRing=()=>backButton.style.removeProperty('outline');
  modal.addEventListener('keydown',restoreRing,{once:true,capture:true});
  backButton.addEventListener('blur',restoreRing,{once:true});
 }
 modal.showModal();
 const option=(x,v)=>`<option value="${esc(v)}">${esc(x)}</option>`;
 function people(previous=''){
  const opts=new Map(d?events(visible()).map(e=>[e.u,e.n]):[]);
  // A truncated trace must not silently broaden a selected person's filter.
  if(previous&&!opts.has(previous))opts.set(previous,person.selectedOptions[0]?.text||'已选人员');
  person.innerHTML=option('全部人员','')+[...opts].map(([u,n])=>option(n,u)).join('');
  person.value=previous;
 }
 function select(){
  d=docs[picker.selectedIndex];expanded='';category='';$('main').scrollTop=0;search.value='';status.selectedIndex=0;
  people();
  draw();
 }
 function set(list){
  docs=list;picker.innerHTML=list.map((x,i)=>option((x.status==='reviewed'?'已定稿':archived&&x===record?.draft?'已保留草稿':'盘货中')+(list.length>1?' · 第'+(i+1)+'单':''),i)).join('');
  select();
 }
 function draw(){
  if(historyId)return;
  modal.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)));
  $('.tr-fields').hidden=tab===4;
  status.disabled=tab===2;
  if(!d||tab===4)drawCategories([]);
  if(!d){if(!picker.options.length&&out.querySelector('[data-tr=retry]'))return;out.textContent='这一天没有可查看的盘货记录';return;}
  if(tab===4)return showVersions();
  if(d.trace?.previous&&!views.has(d)){
   drawCategories([]);
   if(failed.has(d)){
    out.innerHTML='<p>早期轨迹未读全，暂不显示数字。</p><button data-tr="retry-pages">重新读取</button>';return;
   }
   out.textContent='正在核对完整轨迹…';
   if(!pending.has(d))void loadPages(d);
   return;
  }
  const {categories,selected,rows:filtered,timeline,names,total,final}=filterTrace(visible(),Core,{
   tab,category,query:search.value,user:person.value,userName:person.selectedOptions[0]?.text,
   status:status.selectedIndex>0?status.value:''
  });
  drawCategories(categories,selected);
  const event=e=>`<div class="tr-event"><b>${esc(e.n)} · ${esc(e.k)}</b><small>${esc(time(e.t))}</small>${e.id?`<p>${esc(e.a)} → ${esc(e.b)}</p>`:''}</div>`;
  const hand=e=>`<section><b>${esc(e.from)} → ${esc(e.n)}</b><small>${esc(time(e.t))}</small><p>首次操作前还剩 ${e.left.length} 项（整单，含待定）</p>${e.left.map(id=>esc(names.get(id)||id)).join('、')}</section>`;
  const signer=d.status!=='reviewed'?(archived&&d===record?.draft?'已保留草稿':'盘货中'):
   final?.n?'定稿人 '+esc(final.n)+' '+esc(time(final.t)):`<span data-first-signer>${esc(signerText(orderMeta()?.id))}</span>`;
  const count=tab===2?'交接 '+timeline.length+' 次':tab===1?'当时操作 · '+filtered.length+' 样 · '+timeline.filter(e=>e.id).length+' 条商品记录':(person.value?'最后操作 · ':'')+'匹配 '+filtered.length+' 样';
  const missingTrail=Period.legacy(d.date)&&!events(visible()).some(e=>e.id);
  const summary=(missingTrail?'<p class="trace-note">这份旧单没有保存逐项盘货轨迹。已保存的定稿和改单记录可在「订单版本」查看。</p>':'')+`<p>${count} · 整单 ${total} 样 · ${signer} · 韩国时间 · ${stamp()}</p>${Period.legacy(d.date)?'<p>旧单存档 · 不纳入正式统计</p>':''}${visible().trace?.partial?'<p>部分早期记录未保留</p>':''}`;
  let html='';
  if(tab===1||tab===2){
   html=timeline.map(e=>e.left?hand(e):`<section>${esc(names.get(e.id))}${event(e)}</section>`).join('');
  }else for(const {p,list,value:v,flags,current,owner:last} of filtered){
   const shown=current==='未盘'&&v!=='未盘'?'未盘 · 待核对':current==='待定'?'待定':v;
   html+=`<section><button class="tr-row" data-tr="item" data-id="${esc(p.id)}" aria-expanded="${expanded===p.id}"><strong>${esc(label(p))}</strong><b>${esc(shown)}</b>${missingTrail?'':`<span>${last?esc(last.n)+' · '+esc(last.k)+' · '+esc(time(last.t)):'操作人未记录'}</span><small>${list.length} 条 ${expanded===p.id?'⌃':'⌄'}</small>`}</button>
    ${tab===3?'<p>'+flags.join(' · ')+'</p>':''}
    ${expanded===p.id?(list.map(event).join('')||'<p>没有已保存的逐项记录</p>')+`<button data-tr="history" data-id="${esc(p.id)}">商品历史 ›</button>`:''}</section>`;
  }
  out.innerHTML=summary+(html||(missingTrail?'':'<p>没有符合条件的记录</p>'))+'<p>只显示已保存的操作。换人操作按保存顺序判断。</p>';
 }
 async function load(latest){
  // The date input still shows the previous order while current is offline.
  retryLatest=latest;
  const token=++request;d=null;drawCategories([]);picker.innerHTML='';out.textContent='读取中…';
  try{
   const current=latest&&peerApi?.read?await peerApi.read():record;
   if(token===request&&latest&&!current?.draft){out.textContent='';set([]);return;}
   if(token!==request)return;
   if(latest&&current?.draft){archived=false;record=current;date.value=current.draft.date;set([current.draft]);return;}
   const data=await api.onDate(date.value);
   if(token!==request)return;
   const list=data.map(fromOrder);
   if(record?.draft?.date===date.value)set([record.draft,...list.filter(x=>x.id!==record.draft.id)]);
   else set(list);
  }catch{if(token===request)out.innerHTML='<p>暂时读不到盘货，请检查网络。</p><button data-tr="retry">重试</button>';}
 }
 async function history(id,more=false){
  if(!more){scroll=$('main').scrollTop;cursor=null;rows=new Map();historyId=id;$('.tr-filter').hidden=true;$('main').scrollTop=0;}
  const token=++request;
  const title=`<section><b>${esc(label(d.catalog.find(p=>p.id===id)))}</b><p>商品历史 · 已定稿订单</p></section>`;
  out.innerHTML=title+'读取中…';
  try{
   const page=await api.listPage(cursor);
   if(token!==request)return;
   for(const o of page.records){
    if(o.orderStage!=='finalized')continue;
    const raw=unpack(o);
    if(Period.official(d.date)&&!Period.official(o.date||raw.date))continue;
    const x=await expand(raw,readPage);
    if(token!==request)return;
    const p=x.catalog.find(p=>p.id===id);
    if(!p||!Core.inScope(x,p))continue;
    const v=state(x,id),last=ownerOf(x,id,events(x).filter(e=>e.id===id),v);
    const day=o.date||x.date;
    rows.set(o.id,`<section><b>${esc(day)} · ${esc(v)}</b><p>整单 · ${esc(Time.update({...o,date:day}))}</p><p>最后操作 · ${last?esc(last.n)+' · '+esc(Time.show(last.t,day)):'未记录'}</p></section>`);
   }
   cursor=page.cursor;
   out.innerHTML=title+([...rows.values()].join('')||'暂无记录')+(page.hasMore?'<button data-tr="more">加载更早订单</button>':'');
  }catch{if(token===request)out.innerHTML=title+'读取失败 <button data-tr="more">重试</button>';}
 }
 function back(){
  if(!historyId){modal.close();return;}
  request++;historyId='';$('.tr-filter').hidden=false;draw();$('main').scrollTop=scroll;
 }
 modal.oncancel=e=>{e.preventDefault();back();};
 modal.onclick=async e=>{
  const b=e.target.closest('[data-tr]');if(!b||b.disabled)return;
  feedback?.(e);
  const {tr,id,i}=b.dataset;
  if(tr==='back')return back();
  if(tr==='latest'){if(historyId)back();return load(true);}
  if(tr==='retry-pages'){failed.delete(d);draw();return;}
  if(tr==='retry')return load(retryLatest);
  if(tr==='history')return history(id);
  if(tr==='more')return history(historyId,true);
  if(tr==='versions')return showVersions();
  if(tr==='restore'){
   const v=versions.find(x=>x.revision===Number(b.dataset.revision));
   if(!v||!canRestore(versionId)){out.textContent='订单状态已变化，请重新打开订单。';return;}
   const source=d,selectedId=versionId;
   if(!await Sheet.show({title:'载入第 '+v.revision+' 版',body:'将这一版的数量和订货单位载入为待保存修改，核对后再保存。',action:'载入这一版',feedback}))return;
   if(!modal.open||source!==d||selectedId!==versionId||!versions.includes(v)||!canRestore(versionId)){
    out.textContent='订单状态已变化，请重新打开订单。';return;
   }
   try{restore(versionId,v);modal.close();}catch(err){out.textContent=Sheet.message(err);}
   return;
  }
  if(tr==='item')expanded=expanded===id?'':id;
  if(tr==='cat'){category=b.dataset.cat;expanded='';$('main').scrollTop=0;}
  if(tr==='tab'){tab=Number(i);expanded='';$('main').scrollTop=0;}
  draw();
 };
 // Native pickers emit a change when a selection is committed. Do not play
 // on both opening and choosing, or for each keystroke in the search box.
 modal.addEventListener('change',e=>{
  if(!e.target.disabled&&[date,picker,person,status].includes(e.target))feedback?.(e);
 },true);
 date.onchange=()=>load(false);picker.onchange=select;search.oninput=person.onchange=status.onchange=draw;
 if(opened?.snapshot&&opened.id!==record?.orderId){
  const x=fromOrder(opened);date.value=x.date;set([x]);
 }else if(record?.draft){date.value=record.draft.date;set([record.draft]);}
 else load(true);
 unsubscribe=subscribe?.(next=>{
  if(!modal.open||archived||!d||d!==record?.draft||!next?.draft||
      next.orderId!==record.orderId||next.draft.id!==d.id)return;
  if(next.revision===record.revision&&next.mutationId===record.mutationId&&next.updatedAt){
   // The server timestamp may arrive after the save. Keep the selected row,
   // filters, open version history and any in-flight read intact.
   record={...record,updatedAt:next.updatedAt};
   const target=$('[data-tr-time]');if(target)target.textContent=selectedTime();
   return;
  }
  if(!(next.revision>record.revision))return;
  const versionsChanged=next.stage==='finalized'||next.stage!==record.stage;
  docs[picker.selectedIndex]=d=next.draft;record=next;
  picker.selectedOptions[0].textContent=(d.status==='reviewed'?'已定稿':'盘货中')+(docs.length>1?' · 第'+(picker.selectedIndex+1)+'单':'');
  people(person.value);
  if(!historyId&&(tab!==4||versionsChanged))draw();
 });
};
