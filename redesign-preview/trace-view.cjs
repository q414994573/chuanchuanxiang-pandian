'use strict';
const {events,state}=require('./trace.cjs');
const {textQuantity}=require('../cloud/core.cjs');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Seoul',hour12:false});
const label=p=>[p.name,p.alias].filter(Boolean).join(' · ');
function unpack(o){
 const d=JSON.parse(o.snapshot||o.body);
 if(o.quantities)for(const p of d.catalog){
  const r=d.items[p.id],v=o.quantities[p.id];
  if(v==null)continue;
  r.quantity=textQuantity(v);r.decision=v?'order':'skip';r.unit=o.units[p.id];
 }
 return d;
}
module.exports=function open({api,peerApi,record,Core,archived=false}){
 const modal=document.createElement('dialog');
 modal.className='ccx-trace';modal.setAttribute('aria-label','盘货轨迹');
 modal.innerHTML=`<header><button data-tr="back">‹ 返回</button><b>盘货轨迹</b><button data-tr="latest">当前单</button></header>
 <main><section class="tr-filter"><div><input aria-label="订单日期" type="date"><select aria-label="选择盘货"></select></div>
 <input type="search" placeholder="搜商品名或别名，如 大葱" aria-label="搜索商品">
 <div><select aria-label="操作人"></select><select aria-label="订货状态"><option>全部状态</option><option>已订</option><option>不订</option><option>待定</option><option>未盘</option><option>有变动</option></select></div>
 <nav>${['商品','时间轴','交接记录','核查清单'].map((x,i)=>`<button data-tr="tab" data-i="${i}">${x}</button>`).join('')}</nav></section>
 <article aria-live="polite"></article></main>`;
 const $=s=>modal.querySelector(s),[date,search]=modal.querySelectorAll('input'),[picker,person,status]=modal.querySelectorAll('select'),out=$('article');
 let docs=[],d,tab=0,expanded='',request=0,historyId='',cursor,rows,scroll=0;
 const overflow=document.body.style.overflow;
 document.body.style.overflow='hidden';document.body.append(modal);
 modal.onclose=()=>{request++;document.body.style.overflow=overflow;modal.remove();};
 modal.showModal();
 const option=(x,v)=>`<option value="${esc(v)}">${esc(x)}</option>`;
 function select(){
  d=docs[picker.selectedIndex];expanded='';search.value='';status.selectedIndex=0;
  person.innerHTML=option('全部人员','')+[...new Map(events(d).map(e=>[e.u,e.n]))].map(([u,n])=>option(n,u)).join('');
  draw();
 }
 function set(list){
  docs=list;picker.innerHTML=list.map((x,i)=>option((x.status==='reviewed'?'已定稿':archived&&x===record?.draft?'已保留草稿':'盘货中')+(list.length>1?' · 第'+(i+1)+'单':''),i)).join('');
  select();
 }
 const matches=p=>label(p).toLowerCase().includes(search.value.toLowerCase().trim());
 function draw(){
  if(historyId)return;
  modal.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)));
  status.disabled=tab===2;
  if(!d){out.textContent='这一天没有可查看的盘货记录';return;}
  const all=events(d),products=d.catalog.filter(p=>Core.inScope(d,p)),names=new Map(d.catalog.map(p=>[p.id,label(p)]));
  const by=new Map();
  for(const e of all)if(e.id){if(!by.has(e.id))by.set(e.id,[]);by.get(e.id).push(e);}
  const actor=e=>!person.value||person.value===e.u;
  function match(p){
   const v=state(d,p.id),list=by.get(p.id)||[];
   return matches(p)&&(!person.value||list.some(actor))&&[true,!/^(未盘|不订|待定)/.test(v),v==='不订',v.startsWith('待定'),v==='未盘',list.length>1||list.some(e=>e.a!=='未盘')][status.selectedIndex];
  }
  const filtered=products.filter(match),ids=new Set(filtered.map(p=>p.id));
  const event=e=>`<div class="tr-event"><b>${esc(e.n)} · ${esc(e.k)}</b><small>${esc(time(e.t))}</small>${e.id?`<p>${esc(e.a)} → ${esc(e.b)}</p>`:''}</div>`;
  const hand=e=>`<section><b>${esc(e.from)} → ${esc(e.n)}</b><small>${esc(time(e.t))}</small><p>首次操作前还剩 ${e.left.length} 项（含待定）</p>${e.left.map(id=>esc(names.get(id)||id)).join('、')}</section>`;
  const final=all.findLast(e=>e.k==='确认整单');
  const summary=`<p>共 ${products.length} 样 · ${d.status==='reviewed'?'定稿人 '+esc(final?.n||'未记录'):archived&&d===record?.draft?'已保留草稿':'盘货中'} · 韩国时间</p>${d.trace?.partial?'<p>部分早期记录未保留</p>':''}`;
  let html='';
  if(tab===1||tab===2){
   html=all.filter(e=>e.left?(actor(e)||person.selectedOptions[0]?.text===e.from)&&(!search.value||e.left.some(id=>ids.has(id)||d.catalog.some(p=>p.id===id&&matches(p)))):tab===1&&actor(e)&&(e.id?ids.has(e.id):!search.value&&!status.selectedIndex)).reverse().map(e=>e.left?hand(e):`<section>${esc(names.get(e.id))}${event(e)}</section>`).join('');
  }else for(const p of filtered){
   const list=by.get(p.id)||[],v=state(d,p.id),last=list.at(-1);
   const flags=[new Set(list.map(e=>e.u)).size>1?'多人操作':'',list.some(e=>e.k==='直接下一项')?'直接下一项':'',list.some(e=>e.k==='删空后不订'||/^\d/.test(e.a)&&['不订','未盘'].includes(e.b))?'取消订货':'',v.startsWith('待定')?'待定':''].filter(Boolean);
   if(tab===3&&!flags.length)continue;
   const known=last&&last.b===v;
   html+=`<section><button class="tr-row" data-tr="item" data-id="${esc(p.id)}" aria-expanded="${expanded===p.id}"><strong>${esc(label(p))}</strong><b>${esc(v)}</b><span>${known?esc(last.n)+' · '+esc(last.k)+' · '+esc(time(last.t)):'操作人未记录'}</span><small>${list.length} 条 ${expanded===p.id?'⌃':'⌄'}</small></button>
    ${tab===3?'<p>'+flags.join(' · ')+'</p>':''}
    ${expanded===p.id?(list.map(event).join('')||'<p>没有已保存的逐项记录</p>')+`<button data-tr="history" data-id="${esc(p.id)}">商品历史 ›</button>`:''}</section>`;
  }
  out.innerHTML=summary+(html||'<p>没有符合条件的记录</p>')+'<p>只显示已保存的操作。换人操作按保存顺序判断。</p>';
 }
 async function load(latest){
  const token=++request;d=null;picker.innerHTML='';out.textContent='读取中…';
  try{
   const current=latest&&peerApi?.read?await peerApi.read():record;
   if(latest&&!current?.draft){set([]);return;}
   if(token!==request)return;
   if(latest&&current?.draft){archived=false;record=current;date.value=current.draft.date;set([current.draft]);return;}
   const data=await api.onDate(date.value);
   if(token!==request)return;
   const list=data.map(unpack);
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
    const x=unpack(o),p=x.catalog.find(p=>p.id===id);
    if(!p||!Core.inScope(x,p))continue;
    const last=events(x).findLast(e=>e.id===id),v=state(x,id);
    rows.set(o.id,`<section><b>${esc(x.date)} · ${esc(v)}</b><p>最后操作 · ${last?.b===v?esc(last.n):'未记录'}</p></section>`);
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
 modal.onclick=e=>{
  const b=e.target.closest('[data-tr]');if(!b)return;
  const {tr,id,i}=b.dataset;
  if(tr==='back')return back();
  if(tr==='latest'){if(historyId)back();return load(true);}
  if(tr==='retry')return load(!date.value);
  if(tr==='history')return history(id);
  if(tr==='more')return history(historyId,true);
  if(tr==='item')expanded=expanded===id?'':id;
  if(tr==='tab'){tab=Number(i);expanded='';}
  draw();
 };
 date.onchange=()=>load(false);picker.onchange=select;search.oninput=person.onchange=status.onchange=draw;
 if(record?.draft){date.value=record.draft.date;set([record.draft]);}
 else load(true);
};
