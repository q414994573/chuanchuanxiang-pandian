'use strict';
const Sheet=require('./action-sheet.cjs');
const Period=require('./period.cjs');
const {events,state,expand}=require('./trace.cjs');
const Result=require('./item-result.cjs');
const {label,filterTrace,firstSigner,ownerOf}=require('./trace-filter.cjs');
const {textQuantity}=require('../cloud/core.cjs');
const Time=require('./display-time.cjs');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eventStep=8;
function resultText(value){
 const text=String(value??'');
 return text.startsWith('待定')&&text.length>2?'待定（原为'+text.slice(2)+'）':text||'未记录';
}
function itemName(p){
 return [p.name,p.alias].find(n=>/[一-龥]/.test(n))||p.name;
}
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
module.exports=function open({api,peerApi,record,Core,trigger,feedback,test=false,aliasesOf,archived=false,opened=null,subscribe,canRestore=()=>false,restore}){
 // Reuse the app's device preferences and gesture guard. Never play on a redraw.
 if(trigger)feedback?.(trigger);
 const modal=document.createElement('dialog');
 modal.className='ccx-trace';modal.setAttribute('aria-label','盘货轨迹');
 modal.innerHTML=`<header><button data-tr="back">‹ 返回</button><b>盘货轨迹</b><button data-tr="latest">当前单</button></header>
 <main><section class="tr-filter"><div><input aria-label="订单日期" type="date"><select aria-label="选择盘货"></select></div>
 <p class="tr-kicker" id="tr-which" hidden></p>
 <div class="tr-fields"><input type="search" placeholder="搜商品名或别名，如 大葱" aria-label="搜索商品">
 <p id="tr-scope"></p><div><select aria-label="操作人" aria-describedby="tr-scope"></select><select aria-label="订货状态" aria-describedby="tr-scope"><option>全部状态</option><option>已订</option><option>不订</option><option>待定</option><option>未盘</option><option>有变动</option><option>已移出</option></select></div></div>
 <nav>${['商品','时间轴','交接记录','核查清单','订单版本'].map((x,i)=>`<button data-tr="tab" data-i="${i}">${x}</button>`).join('')}</nav><div class="tr-categories" role="group" aria-label="商品分类" hidden></div></section>
 <article aria-live="polite"></article></main>`;
 const $=s=>modal.querySelector(s),[date,search]=modal.querySelectorAll('input'),[picker,person,status]=modal.querySelectorAll('select'),out=$('article');
 let retryLatest=false,docs=[],d,tab=0,expanded='',request=0,historyId='',cursor,rows,scroll=0;
 // The subscription keeps advancing even while the picker shows another day.
 // Only shared heads have a comparable revision. Order revisions start at 1
 // for each order and do not advance when someone edits a reopened draft.
 let live=archived?null:record;
 function remember(next){
  if(!next?.draft)return;
  if(!live||next.revision>live.revision)live=next;
  else if(next.revision===live.revision&&next.orderId===live.orderId&&
      next.mutationId===live.mutationId&&Time.millis(next.updatedAt)>(Time.millis(live.updatedAt)??0))
   live={...live,updatedAt:next.updatedAt};
 }
 function needsHead(order){
  if(!order||order.id!==live?.orderId)return false;
  const final=live.stage==='finalized';
  if(final===(order.orderStage==='finalized')&&(!final||!order.mutationId||order.mutationId===live.mutationId))return false;
  // A day lookup started before a newer shared save may finish after it.
  const dayTime=Time.millis(order.updatedAt),headTime=Time.millis(live.updatedAt);
  return dayTime===null||headTime===null||headTime<=dayTime;
 }
 const orders=new WeakMap(),signers=new Map(),checking=new Set();
 const bar=$('.tr-categories');
 let category='',shownCount=eventStep;
 // Keep the date picker and cross-order product history in the current environment.
 const inMode=o=>typeof o?.id==='string'&&o.id.startsWith('test-')===test;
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
    const before=list[i+1],final=v.orderStage==='finalized';
    const prev=Number.isSafeInteger(v.revision)&&before?.revision===v.revision-1&&
     (!v.id||!before.id||v.id===before.id)?before:null;
    let action=final?'已定稿':'未定稿';
    if(final&&v.revision===1)action='首次定稿';
    else if(prev?.orderStage==='finalized')action=final?'定稿后修改':'重新盘货';
    else if(prev?.orderStage==='pending')action=final?'确认定稿':'保存订单';
    return {...v,updatedByName:(v.updatedByName||'提交人未记录')+' · '+action};
   });
   out.innerHTML='<p>已读取 '+list.length+' 个版本 · 最新在前 · 韩国时间 · '+stamp()+'</p>'+Time.historyHtml(d.catalog,labeled,canRestore(versionId)).replaceAll('data-cloud="restore"','data-tr="restore"');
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
  d=docs[picker.selectedIndex];expanded='';shownCount=eventStep;category='';$('main').scrollTop=0;search.value='';status.selectedIndex=0;
  people();
  draw();
 }
 function pickTitle(x,i){
  const state=x.status==='reviewed'?'已定稿':archived&&x===record?.draft?'已保留草稿':'盘货中';
  if(docs.length<2)return state;
  const meta=orders.get(x)||(x===record?.draft?record:null);
  const time=Time.minute(meta?.createdAt,x.date);
  const tag=time?time+' 创建':x===record?.draft&&!archived&&record===live?'当前单':'尾号 '+String(meta?.id||x.id).slice(-6);
  return state+' · 第'+(i+1)+'单 · '+tag;
 }
 function showSelection(){
  const which=$('#tr-which'),moved=!archived&&d&&d===record?.draft&&live?.orderId!==record.orderId;
  which.hidden=!d||docs.length<2&&!moved;
  if(!which.hidden)which.textContent=pickTitle(d,picker.selectedIndex)+(moved?' · 门店已换单，点「当前单」查看':'');
 }
 function set(list){
  docs=list;picker.innerHTML=list.map((x,i)=>option(pickTitle(x,i),i)).join('');
  select();
 }
 function operation(e,latest=false){
  const mark=latest?'<em>最新</em>':'';
  const delta=e.id?'<div class="tr-delta">'+esc(resultText(e.a))+' → <b>'+esc(resultText(e.b))+'</b>'+mark+'</div>':'';
  return '<div class="tr-event"><div class="tr-meta"><time>'+esc(time(e.t))+'</time> '+esc(e.n||'操作人未记录')+' · '+esc(e.k)+'</div>'+delta+'</div>';
 }
 function details(p,list){
  const name=esc(itemName(p)),start=Math.max(0,list.length-shownCount);
  const earlier=start?'<button data-tr="earlier">查看更早的 '+Math.min(eventStep,start)+' 条操作</button>':'';
  const rejoined=list.at(-1)?.b==='已移出'&&Core.inScope(d,p)&&Result.current(d,p.id)==='未盘';
  const items=list.slice(start).map((e,i)=>'<li>'+operation(e,!rejoined&&i+start===list.length-1)+'</li>').join('');
  return '<div class="tr-details" id="tr-detail">'+earlier+
   (items?'<ol aria-label="'+name+'的本单操作，按保存顺序排列">'+items+'</ol>':'<p>没有已保存的逐项记录</p>')+
   (rejoined?'<p>已重新加入本单范围，当前未盘</p>':'')+
   '<button data-tr="history" data-id="'+esc(p.id)+'">查看'+name+'的历次定稿单 <span aria-hidden="true">›</span></button></div>';
 }
 function draw(){
  if(historyId)return;
  modal.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)));
  $('.tr-fields').hidden=tab===4;
  status.disabled=tab===2;
  showSelection();
  const changed=status.value==='有变动';
  $('#tr-scope').textContent=tab===2?'交接双方 · 整单未完成项':
   tab===1?'当时操作人 · '+(changed?'当次有变动':'操作后的状态'):'最后操作人 · '+(changed?'本单曾有变动':'当前状态');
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
  const {categories,selected,rows:filtered,timeline,names,total,outside,final}=filterTrace(visible(),Core,{
   tab,category,aliasesOf,query:search.value,user:person.value,userName:person.selectedOptions[0]?.text,
   status:status.selectedIndex>0?status.value:''
  });
  drawCategories(categories,selected);
  const hand=e=>`<section><div class="tr-kicker">整单交接 · ${esc(time(e.t))}</div><b>${esc(e.from)} → ${esc(e.n)}</b><p>接手前还剩 ${e.left.length} 项（整单，含待定）</p>${e.left.map(id=>esc(names.get(id)||id)).join('、')}</section>`;
  const signer=d.status!=='reviewed'?(archived&&d===record?.draft?'已保留草稿':'盘货中'):
   final?.n?'最近整单定稿人 '+esc(final.n)+' '+esc(time(final.t)):`<span data-first-signer>${esc(signerText(orderMeta()?.id))}</span>`;
  const count=tab===2?'交接 '+timeline.length+' 次':tab===1?'当时操作 · '+filtered.length+' 样 · '+timeline.filter(e=>e.id).length+' 条商品记录':(person.value?'最后操作 · ':'')+'匹配 '+filtered.length+' 样';
  const removedCount=filtered.filter(row=>outside.has(row.p.id)).length;
  const scopeNote=removedCount?' · 含 '+removedCount+' 样已移出本单范围，仅保留轨迹':'';
  const missingTrail=Period.legacy(d.date)&&!events(visible()).some(e=>e.id);
  const summary=(missingTrail?'<p class="trace-note">这份旧单没有保存逐项盘货轨迹。已保存的定稿和改单记录可在「订单版本」查看。</p>':'')+
   `<p>${count}${scopeNote} · 整单 ${total} 样<br>${signer}<br>韩国时间 · ${stamp()}${tab===1?' · 最新在前':''}</p>${Period.legacy(d.date)?'<p>旧单存档 · 不纳入正式统计</p>':''}${visible().trace?.partial?'<p>部分早期记录未保留</p>':''}`;
  let html='';
  if(tab===1||tab===2){
   html=timeline.map(e=>e.left?hand(e):`<section>${e.id?'<strong>'+esc(names.get(e.id))+'</strong>'+(outside.has(e.id)?' <small>已移出本单范围</small>':''):'<div class="tr-kicker">整单操作</div>'}${operation(e)}</section>`).join('');
  }else for(const {p,list,value:v,flags,current,owner:last} of filtered){
   const open=expanded===p.id;
   const shown=current==='已移出'?'已移出本单范围':current==='未盘'&&v!=='未盘'?'未盘 · 待核对':current==='待定'?'待定':v;
   const brief=last?[last.n||'操作人未记录',last.k,time(last.t)].join(' · '):missingTrail?'旧单 · 无逐项记录':current==='未盘'&&!list.length?'尚未盘点':'操作人未记录';
   const summaryText=open?itemName(p)+' · 本单'+(visible().trace?.partial?'已保留':'全部')+' '+list.length+' 条操作':brief;
   html+=`<section><button class="tr-row" data-tr="item" data-id="${esc(p.id)}" aria-expanded="${open}" ${open?'aria-controls="tr-detail"':''}>
    <strong>${esc(label(p))}</strong><b>${esc(shown)}</b>
    <span>${esc(summaryText)}</span><small>${open?'收起':list.length?list.length+' 条':'展开'} <i aria-hidden="true"></i></small></button>
    ${tab===3?'<p class="tr-flags">核查 · '+flags.join(' · ')+'</p>':''}
    ${open?details(p,list):''}</section>`;
  }
  out.innerHTML=summary+(html||(missingTrail?'':'<p>没有符合条件的记录</p>'))+'<p>只显示已保存的操作。换人操作按保存顺序判断。</p>';
 }
 async function load(latest){
  // The date input still shows the previous order while current is offline.
  retryLatest=latest;
  const token=++request;d=null;drawCategories([]);picker.innerHTML='';$('#tr-which').hidden=true;out.textContent='读取中…';
  try{
   if(latest){
    const start=live,current=peerApi?.read?await peerApi.read():live;
    if(token!==request)return;
    if(!current?.draft&&live===start){out.textContent='';set([]);return;}
    remember(current);
    archived=false;record=live;date.value=record.draft.date;set([record.draft]);return;
   }
   const data=await api.onDate(date.value);
   if(token!==request)return;
   // A committed amendment can reach the day query before the listener.
   // Reconcile only on a conflicting commit, not on every date/filter change.
   const hit=!archived&&live?.draft?.date===date.value&&data.find(o=>o.id===live.orderId);
   if(needsHead(hit)){
    const current=await peerApi.read();
    if(token!==request)return;
    remember(current);
    if(needsHead(hit)){
     out.innerHTML='<p>共同盘货和订单版本尚未对上，请重新读取。</p><button data-tr="retry">重试</button>';return;
    }
   }
   if(!archived)record=live;
   const list=data.filter(inMode).map(fromOrder);
   if(record?.draft?.date===date.value&&(!record.orderId||inMode({id:record.orderId})))set([record.draft,...list.filter(x=>x.id!==record.draft.id)]);
   else set(list);
  }catch{if(token===request)out.innerHTML='<p>暂时读不到盘货，请检查网络。</p><button data-tr="retry">重试</button>';}
 }
 async function history(id,more=false){
  if(!more){scroll=$('main').scrollTop;cursor=null;rows=new Map();historyId=id;$('.tr-filter').hidden=true;$('main').scrollTop=0;}
  const token=++request;
  const title=`<section><b>${esc(label(d.catalog.find(p=>p.id===id)))}</b><p>商品历史 · 已定稿订单 · 韩国时间</p></section>`;
  const existing=title+[...rows.values()].join('');
  out.innerHTML=existing+'读取中…';
  try{
   const page=await api.listPage(cursor);
   if(token!==request)return;
   const pageRows=new Map();
   for(const o of page.records){
    if(!inMode(o)||o.orderStage!=='finalized')continue;
    const raw=unpack(o);
    if(Period.official(d.date)&&!Period.official(o.date||raw.date))continue;
    const x=await expand(raw,readPage);
    if(token!==request)return;
    const p=x.catalog.find(p=>p.id===id);
    if(!p||!Core.inScope(x,p))continue;
    const v=state(x,id),last=ownerOf(x,id,events(x).filter(e=>e.id===id),v);
    const day=o.date||x.date;
    const version=Number.isSafeInteger(o.revision)?' · 第 '+o.revision+' 版':'';
    pageRows.set(o.id,`<section><b>${esc(day)} · ${esc(resultText(v))}</b><p>单号 …${esc(o.id.slice(-6))}${version}</p><p>整单 · ${esc(Time.update({...o,date:day}))}</p><p>最后操作 · ${last?esc(last.n)+' · '+esc(Time.show(last.t,day)):'未记录'}</p></section>`);
   }
   for(const [key,html] of pageRows)rows.set(key,html);
   cursor=page.cursor;
   const empty=!pageRows.size&&page.hasMore?'<p>本页未找到该商品，可继续查看更早订单。</p>':
    !rows.size?'<p>暂无该商品的定稿记录</p>':'';
   out.innerHTML=title+[...rows.values()].join('')+empty+(page.hasMore?'<button data-tr="more">加载更早订单</button>':'');
  }catch{if(token===request)out.innerHTML=existing+'读取失败 <button data-tr="more">重试</button>';}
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
  if(tr==='item'||tr==='earlier'){
   const y=b.getBoundingClientRect().top;
   if(tr==='item'){expanded=expanded===id?'':id;shownCount=eventStep;}
   else shownCount+=eventStep;
   draw();
   const active=$('.tr-row[aria-expanded=true]');
   const target=tr==='earlier'?($('[data-tr=earlier]')||active):Array.from(out.querySelectorAll('.tr-row')).find(row=>row.dataset.id===id);
   // Rebuilding replaces the button. Anchor it so another card collapsing above cannot shift the tap target.
   if(target){
    target.focus({preventScroll:true});
    $('main').scrollTop+=target.getBoundingClientRect().top-y;
    if(tr==='item'&&expanded&&target.getBoundingClientRect().bottom>innerHeight-150)target.scrollIntoView({block:'start'});
   }
   return;
  }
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
  if(!modal.open||!next?.draft)return;
  remember(next);
  if(archived||!d||!record?.draft||live===record)return;
  const index=docs.indexOf(record.draft),selected=d===record.draft;
  if(index<0)return;
  const option=picker.options?.[index]||selected&&picker.selectedOptions[0];
  if(live.orderId!==record.orderId||live.draft.id!==record.draft.id){
   if(option)option.textContent=pickTitle(record.draft,index);
   if(selected)showSelection();
   return;
  }
  if(live.draft===record.draft){
   // The server timestamp may arrive after the save. Keep the selected row,
   // filters, open version history and any in-flight read intact.
   record=live;
   if(!selected)return;
   const target=$('[data-tr-time]');if(target)target.textContent=selectedTime();
   return;
  }
  const versionsChanged=live.stage==='finalized'||live.stage!==record.stage;
  docs[index]=live.draft;record=live;
  if(option)option.textContent=pickTitle(record.draft,index);
  if(!selected)return;
  d=record.draft;
  people(person.value);
  if(!historyId&&(tab!==4||versionsChanged))draw();
 });
};
