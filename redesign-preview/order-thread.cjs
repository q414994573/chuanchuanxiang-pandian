'use strict';
const M=require('./thread-model.cjs');
const T=require('./display-time.cjs');
const Flow=require('./count-flow.cjs');
const bindSwipe=require('./thread-swipe.cjs');
const {bindOutside,beyond}=require('./outside-tap.cjs');
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readTag=(m,k)=>' data-read-message="'+E(m.id)+'" data-read-part="'+E(k)+'"';
const portraits=new Map([['大伟','dawei'],['于姐','yu'],['老板娘','boss']]);
const avatar=m=>'<span aria-hidden="true" data-portrait="'+(portraits.get(m.name)||'')+'" class="thread-avatar author-'+M.members.indexOf(m.name)+'">'+E(m.name==='大伟'?'伟':m.name==='于姐'?'于':m.name==='老板娘'?'店':m.name.slice(0,1))+'</span>';
const changeText=c=>E(c.previous)+' → <b>'+E(c.next)+'</b>';
function create({win,doc,now,valid,canRead,go,warning}){
 let ctx,model,ledger,ready=false,off,dialog,swipe,view,anchor,summaryList,shownAt=0;
 let unbindOutside,exit;
 let due,timer,renew,raf,autoKey='',syncRetry,readAttempts=0,newCount=0,focus=true,watchEpoch=0;
 const pending=new Map();
 const $=sel=>doc.querySelector(sel);
 const active=()=>!!ctx&&valid(ctx);
 const own=m=>m.uid===ctx.uid;
 const hasUI=()=>!!doc.body?.appendChild&&!!win.requestAnimationFrame;
 const unread=()=>model?model.messages.filter(ledger.unread):[];
 // One private read per signed-in client. Never put these images in the
 // public app shell, an order, exported text or persistent browser storage.
 const portraitRequests=new WeakMap();
 async function showPortraits(area){
  const session=ctx,api=ctx?.api;
  if(!api?.readAvatars)return;
  try{
   if(!portraitRequests.has(api))portraitRequests.set(api,Promise.resolve().then(()=>api.readAvatars()));
   const photos=await portraitRequests.get(api);
   if(!photos){portraitRequests.delete(api);return;}
   if(ctx!==session||!active()||!dialog?.contains(area))return;
   for(const frame of area.querySelectorAll('[data-portrait]')){
    const key=frame.dataset.portrait,src=photos[key];
    if(!key||frame.querySelector('img')||typeof src!=='string'||src.length>65536||
       !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(src))continue;
    const img=doc.createElement('img');
    img.alt='';img.draggable=false;img.width=img.height=38;
    img.hidden=true;
    img.onload=()=>{img.hidden=false;};
    img.onerror=()=>img.remove();
    frame.appendChild(img);img.src=src;
   }
  }catch{portraitRequests.delete(api);}
 }

 function clearExposure(){pending.clear();clearTimeout(timer);}
 function resetExit(){
  const previous=exit;exit=null;
  previous?.animation.cancel();
  previous?.shade?.cancel();
 }
 function close(){
  resetExit();
  unbindOutside?.();unbindOutside=null;
  swipe?.reset();swipe=null;
  const node=dialog;dialog=null;clearExposure();
  if(node){if(node.open)node.close();node.remove();doc.body.classList.remove('thread-open');}
  scanSoon();
 }
 function showReceipts(panel,m){
  // Keep the history mounted at its scroll position. The shield catches
  // pointer taps; inert also excludes the covered buttons from keyboard use.
  const shade=dialog.querySelector('.thread-shade');
  if(m){
   clearExposure();
   panel.querySelector('div').innerHTML=receipt(m);
   panel.dataset.mid=m.id;
  }
  panel.hidden=shade.hidden=!m;
  for(const child of dialog.children)if(child!==panel&&child!==shade)child.inert=!!m;
  // Restore focus by revision even if the counter changed while the panel was open.
  const button=m?panel.querySelector('[data-dismiss]'):
   [...dialog.querySelectorAll('[data-receipt]')].find(b=>b.dataset.receipt===panel.dataset.mid);
  (button||dialog.querySelector('.thread-close')).focus({preventScroll:true});
  if(!m)scanSoon();
 }
 function dismiss(){
  const panel=dialog?.querySelector('.thread-receipts');
  if(panel&&!panel.hidden){swipe?.reset();showReceipts(panel,null);}
  else close();
 }
 function reset(){
  watchEpoch++;off?.();off=null;ready=false;ctx=null;model=null;ledger=null;anchor=null;summaryList=null;
  clearTimeout(due);clearTimeout(renew);clearTimeout(syncRetry);readAttempts=0;clearExposure();close();
 }
 function watch(){
  if(!ctx||!ctx.api?.watchReads||!hasUI()||off)return;
  const cur=ctx,seq=++watchEpoch;
  const failed=()=>{
   if(seq!==watchEpoch)return;
   ready=false;off?.();off=null;paint();
   clearTimeout(syncRetry);syncRetry=setTimeout(()=>{if(active()&&watchEpoch===seq)watch();},Math.min(120000,5000*2**Math.min(5,readAttempts++)));
  };
  try{
   off=cur.api.watchReads(cur.id,rows=>{
    if(watchEpoch!==seq||!active())return;
    ready=true;readAttempts=0;ledger.sync(rows);
    if(model){ledger.retry(model);painted();}
   },failed);
  }catch{failed();}
 }
 function sync(next){
  if(!next){if(ctx)reset();return null;}
  if(!ctx||ctx.key!==next.key||ctx.api!==next.api){
   reset();ctx=next;let storage;
   try{storage=next.storage||win.localStorage;}catch{}
   const old=ctx;shownAt=0;autoKey="";
   // Do not spread ctx here. Its storage getter can itself throw SecurityError.
   ledger=M.ledger({uid:ctx.uid,id:ctx.id,key:ctx.key,storage,now,post:ctx.api?.markRead?async mid=>{
    if(ctx!==old||!active()||win.navigator?.onLine===false)throw Error('deferred');
    try{await old.api.markRead(old.id,mid);}catch(e){
     if(ctx===old){
      clearTimeout(renew);
      renew=setTimeout(()=>{if(ctx===old&&active()&&model)ledger.retry(model);},30000);
     }
     throw e;
    }
   }:null,changed:()=>{if(ctx===old)paint();}});
  }
  ctx.archive=next.archive;ctx.cats=next.cats;
  if(ctx.versions===next.versions&&ctx.order===next.order&&ctx.built&&hasUI())return model;
  ctx.order=next.order;ctx.versions=next.versions;ctx.built=true;
  const previous=model;
  model=M.build(next.order,next.versions);
  if(!model){
   if(dialog){dialog.querySelector('.thread-status').textContent='正在核对订单更新…';clearExposure();}
   return null;
  }
  if(hasUI()){
   const last=model.messages.at(-1);
   if(last&&ctx.lastId&&ctx.lastId!==last.id&&!ctx.archive&&!dialog&&active()&&canRead()&&doc.visibilityState==='visible'&&ledger.unread(last)){
    const first=last.edits[0];
    const detail=first?first.action+' '+(first.sub||first.label)+(last.edits.length>1?' 等 '+last.edits.length+' 样':''):last.scope||'重新定稿';
    warning(last.name+' · '+detail+' · 第 '+last.revision+' 版');
   }
   ctx.lastId=last?.id;
   watch();ledger.retry(model);scheduleExpiry();
   if(dialog&&previous?.order.mutationId!==model.order.mutationId)refresh();
  }
  return model;
 }
 function scheduleExpiry(){
  clearTimeout(due);const time=now();
  const ends=model?.messages.filter(m=>M.live(m,time)).map(m=>m.at+M.lifetime)||[];
  if(ends.length)due=setTimeout(()=>{paint();scheduleExpiry();},Math.min(2147483000,Math.max(1,Math.min(...ends)-time+5)));
 }
 function counters(m){
  const info=ledger.receipt(m);
  if(!info)return '';
  if(!ready)return '<small class="thread-sync">同步中</small>';
  const {state,missing}=info;
  const label=state==='read'?'全部已读':missing+(state==='unread'?' 人未读':' 人未记录');
  const content=state==='unread'?missing:'<span class="thread-dot" aria-hidden="true"></span>';
  return '<button type="button" class="thread-count" data-state="'+state+'" aria-haspopup="dialog" aria-label="第 '+m.revision+' 版，'+label+'，查看阅读情况" data-receipt="'+E(m.id)+'">'+content+'</button>';
 }
 function status(n){
  return '<button type="button" class="thread-launch" data-act="order-thread">订货群<span class="thread-unread"'+(n?'':' hidden')+'>'+n+'</span></button>';
 }
 function banner(){
  if(!model)return '';
  const list=unread(),pending=list.filter(m=>!m.first),initial=list.find(m=>m.first);
  const {changes,scopes}=M.summary(model,pending);
  const m=pending.at(-1),count=changes.length,revision=model.order.revision;
  const current='当前第 '+revision+' 版',detail=count?count+' 样有变化':scopes.length?'盘货范围有变化':'重新定稿';
  let caption='';
  if(pending.length>1){
   caption=current+' · '+(m.revision===revision?pending.length+' 次修改 · '+detail:'还有 '+pending.length+' 次修改未读');
  }else if(m){
   // A read, self-authored or expired later revision must never lend its number to an older author.
   caption='第 '+m.revision+' 版 · '+E(m.name)+(m.revision===revision?
    (m.reopened?'重新定稿':'提交')+' · '+(count||scopes.length?detail:'未读'):
    ' · '+(count?count+' 样变动':m.scope?'范围变动':'重新定稿')+'未读');
  }else if(initial&&initial.revision!==revision){
   // With no amendments left, open('summary') falls through to the first unread message.
   caption='第 '+initial.revision+' 版 · '+E(initial.name)+'确认整单 · 未读';
  }
  const brief=caption?'<button type="button" data-act="order-summary" class="thread-summary">'+caption+(scopes.length?'<small>'+E(scopes.at(-1).note)+'</small>':'')+' ›</button>':'<span class="thread-label">'+current+' · '+(ctx.archive?'历史记录':initial?'未读':'已定稿')+'</span>';
  const first=model.messages[0],full=first&&first.revision===model.order.revision&&!own(first)&&M.live(first,now())?
   '<div class="thread-first"'+readTag(first,'whole')+'>'+E(first.name)+'确认整单 · '+first.counts.map(c=>E(c.short)+' '+c.n).join('　')+'</div>':'';
  return '<div class="changes-banner"><div class="thread-bar">'+brief+status(list.length)+'</div>'+full+'</div>';
 }
 function patchBanner(){
  const el=$('.changes-banner .thread-bar');
  if(!el||!model)return;
  const box=doc.createElement('div');box.innerHTML=banner();
  if(!box.querySelector('.thread-first'))el.parentElement.querySelector('.thread-first')?.remove();
  const html=box.querySelector('.thread-bar').innerHTML;
  if(el.innerHTML!==html)el.innerHTML=html;
 }
 function listChanges(){return model?M.summary(model,unread().filter(m=>!m.first)).changes:[];}
 function row(c){
  const step=c?.steps?.at(-1);
  if(!step||!model)return '';
  const {m,c:edit}=step;
  const o=model.order;
  if(o.quantities[c.id]!==edit.after||o.units[c.id]!==edit.unit||!ledger.unread(m))return '';
  // Returning to the same quantity does not make an earlier edit current again.
  if(model.messages.some(later=>later.revision>m.revision&&later.edits.some(e=>e.id===c.id)))return '';
  return '<span class="thread-delta"'+readTag(m,c.id)+'>'+E(m.name)+' · '+E(edit.action)+'　'+changeText(edit)+'</span>';
 }
 function item(m,c){
  const p=model.products.get(c.id),o=model.order;
  const has=ctx.cats.has(c.cat);
  const current=has?(c.action==='改单位'&&!o.quantities[c.id]?o.units[c.id]||'未选':M.qty(o.quantities[c.id],o.units[c.id])):'已移出本单';
  const changed=c.next!==current;
  return '<button type="button" class="thread-item" '+(has?'data-jump-id="'+E(c.id)+'" data-mid="'+E(m.id)+'"':'disabled')+readTag(m,c.id)+'>'+
   '<span class="thread-item-name"><i class="'+(c.action==='新增'?'plus':c.action==='取消'||c.action==='移出'?'minus':'diff')+'">'+E(c.action)+'</i>'+E(c.label||p.name)+(has?'<span class="thread-go">›</span>':'')+'</span>'+
   '<small>'+E(Flow.NAMES[c.cat])+(c.sub?' · '+E(c.sub):'')+'</small><span class="thread-values">'+changeText(c)+'</span>'+
   (changed?'<span class="thread-current">目前为 '+E(current)+'</span>':'')+'</button>';
 }
 function message(m){
  const mine=own(m);
  let content='';
  if(m.first||m.reopened){
   content='<div class="thread-whole"'+(!m.edits.length&&!m.scope?readTag(m,'whole'):'')+'><b>'+(m.first?'已确认整单':'重新定稿')+' · '+m.total+' 样</b>'+
    m.counts.map(c=>'<div><span>'+E(c.label)+'</span><span>'+c.n+' 样</span></div>').join('')+'</div>';
  }
  if(m.scope)content+='<div class="thread-scope"'+readTag(m,'scope')+'>'+E(m.scope)+'</div>';
  content+=m.edits.map(c=>item(m,c)).join('');
  if(m.first||m.reopened)content+='<button class="thread-whole-link" type="button" data-full>查看'+(m.revision===model.order.revision?'完整':'最新')+'订单　›</button>';
  return '<article data-message="'+E(m.id)+'" class="thread-msg'+(mine?' mine':'')+'">'+avatar(m)+
   '<div class="thread-body"><div class="thread-meta"><b>'+E(m.name)+'</b> '+E(T.show(m.at,m.date))+' · 第 '+m.revision+' 版</div><div class="thread-bubble">'+content+'</div></div>'+
   (mine?'<span class="thread-counter">'+counters(m)+'</span>':'')+'</article>';
 }
 function receipt(m){
  if(!ready)return '阅读状态同步中';
  const info=ledger.receipt(m);
  if(!info)return '暂无阅读记录';
  const absent=info.state==='incomplete'?'未记录':'未读';
  return '<b>第 '+m.revision+' 版 · 阅读情况</b>'+info.rows.map(({name,readAt})=>
   '<p>'+E(name)+' <span>'+(readAt?'已读　'+E(T.show(readAt,m.date)):absent)+'</span></p>').join('');
 }
 function paint(){
  if(!active()||!model||!hasUI())return;
  patchBanner();
  for(const el of doc.querySelectorAll('[data-read-message].thread-delta')){
   const m=model.byId.get(el.dataset.readMessage);
   if(m&&!ledger.unread(m)){
    el.classList.add('seen');el.closest('.order')?.classList.remove('yellow');
   }
  }
  const cats=new Set(listChanges().map(c=>c.cat));
  for(const dot of doc.querySelectorAll('[data-act="ordercat"] .mark.yellow'))dot.hidden=!cats.has(dot.parentElement.dataset.cat);
  // Keep the active touch target attached until the pull ends.
  if(!dialog||swipe?.busy())return;
  for(const node of dialog.querySelectorAll('.thread-counter')){
   const m=model.byId.get(node.closest('article').dataset.message);
   if(m){
    const html=counters(m);
    if(node.innerHTML!==html)node.innerHTML=html;
   }
  }
  const panel=dialog.querySelector('.thread-receipts');
  if(panel&&!panel.hidden){
   const m=model.byId.get(panel.dataset.mid);
   if(m)panel.querySelector('div').innerHTML=receipt(m);
  }
  const latest=dialog.querySelector('.thread-new');
  if(latest&&newCount){
   const recent=model.messages.slice(-newCount).filter(m=>M.live(m,now())).length;
   if(!recent)latest.hidden=true;
   else if(recent!==newCount)latest.textContent='↓ '+recent+' 条新消息';
  }
 }
 function scrollToMessage(id){
  const area=dialog.querySelector('.thread-scroll');
  const target=[...area.querySelectorAll('[data-message]')].find(el=>el.dataset.message===id);
  if(!target){area.scrollTop=area.scrollHeight;return;}
  area.scrollTop+=target.getBoundingClientRect().top-area.getBoundingClientRect().top-10;
  target.classList.add('thread-target');
 }
 function fill(target){
  resetExit();
  swipe?.reset();
  const area=dialog.querySelector('.thread-scroll'),status=dialog.querySelector('.thread-status');
  let list=model.messages;
  if(view==='summary'){
   const selected=summaryList.map(id=>model.byId.get(id)).filter(Boolean);
   const {changes,scopes}=M.summary(model,selected);
   const title=selected.length+' 次提交 · '+changes.length+' 样有变化';
   area.innerHTML='<div class="thread-overview"><b>'+title+'</b><p>下方显示每次修改，订货以第 '+model.order.revision+' 版为准。</p>'+
    changes.map(c=>'<div><span>'+E(c.sub||c.label)+'</span><b>'+E(c.previous)+' → '+E(M.summaryValue(model.order,c,ctx.cats))+'</b></div>').join('')+
    scopes.map(s=>'<p>'+E(s.note)+'</p>').join('')+'</div>'+selected.map(message).join('');
  }else area.innerHTML=list.map(message).join('');
  void showPortraits(area);
  const i=list.findIndex(m=>m.id===target);
  const after=i>=0?list.length-1-i:0;
  status.textContent=ctx.archive?'历史订单 · 只读':after?'第 '+list[i].revision+' 版 · 后面还有 '+after+' 条更新':'';
  dialog.querySelector('.thread-now').textContent='第 '+model.order.revision+' 版';
  dialog.querySelector('[data-all]').hidden=view!=='summary';
  dialog.querySelector('.thread-close').textContent='‹ 订单';
  dialog.querySelector('.thread-return').textContent=ctx.archive?'查看历史整单':'查看最新整单 · '+(model.messages.at(-1)?.total??0)+' 样';
  const jump=dialog.querySelector('.thread-new');jump.hidden=!after;newCount=after;
  jump.textContent='↓ 最新消息';
  if(view==='summary')area.scrollTop=0;else scrollToMessage(target);
  clearExposure();scanSoon();
 }
 function refresh(){
  const area=dialog.querySelector('.thread-scroll');
  const last=area.querySelector('article:last-of-type')?.dataset.message;
  const offset=area.scrollTop,end=area.scrollHeight-offset-area.clientHeight<30;
  if(view==='summary')summaryList=[...new Set([...summaryList,...unread().filter(m=>!m.first).map(m=>m.id)])];
  const oldCount=newCount;
  fill();
  if(!end||view==='summary'){
   area.scrollTop=offset;
   const count=model.messages.length-1-model.messages.findIndex(m=>m.id===last);
   if(count>0){
    newCount=oldCount+count;const jump=dialog.querySelector('.thread-new');
    jump.textContent='↓ '+newCount+' 条新消息';jump.hidden=false;
   }
  }
 }
 function open(kind='thread',target){
  if(!active()||!model||!hasUI()){warning('订货群记录尚未读全，请重新核对订单');return false;}
  autoKey=ctx.key;view=kind;
  if(view==='summary'){summaryList=unread().filter(m=>!m.first).map(m=>m.id);if(!summaryList.length)view='thread';}
  if(!dialog){
   const d=dialog=doc.createElement('dialog');d.className='ccx-thread';d.setAttribute('aria-label','订货群');
   const grip='<span class="thread-grip" aria-hidden="true"></span>';
   d.innerHTML='<header>'+grip+'<button class="thread-close" type="button" data-full>‹ 订单</button><b>'+E(ctx.order.date.slice(5).replace('-','月'))+'日订货群</b><span class="thread-now"></span></header>'+
    '<div class="thread-status"></div><section class="thread-scroll"></section><button type="button" class="thread-new" hidden></button>'+
    '<div class="thread-shade" aria-hidden="true" hidden></div>'+
    '<aside class="thread-receipts" role="dialog" aria-modal="true" aria-label="阅读情况" hidden>'+grip+'<div></div><button type="button" data-dismiss>收起</button></aside>'+
    '<footer><button type="button" data-all>全部消息</button><button class="thread-return" type="button" data-full></button></footer>';
   doc.body.appendChild(d);
   const panel=d.querySelector('.thread-receipts');
   const top=()=>panel.hidden?d:panel;
   // Keep the shield and inert state until the exit finishes. A completed
   // swipe already has an exit animation, so it calls dismiss directly.
   function dismissTap(){
    if(exit||d!==dialog||swipe.busy())return;
    const layer=top();
    if(!layer.animate||win.matchMedia?.('(prefers-reduced-motion: reduce)').matches){dismiss();return;}
    clearExposure();
    const animation=layer.animate([{opacity:1},{opacity:0,transform:'translateY(12%)'}],
     {duration:125,easing:'ease-in',fill:'forwards'});
    const shade=layer===panel?d.querySelector('.thread-shade').animate([{opacity:1},{opacity:0}],125):null;
    exit={animation,shade};
    animation.onfinish=animation.oncancel=()=>{
     if(exit?.animation!==animation)return;
     resetExit();
     if(d===dialog&&top()===layer)dismiss();
    };
   }
   // The swipe guard gets first refusal on a click following a pull.
   swipe=bindSwipe(d,{win,closing:()=>!!exit,pause:clearExposure,resume:()=>{paint();scanSoon();},dismiss});
   unbindOutside=bindOutside(d,e=>{
    if(!panel.hidden)return panel.contains(e.target)?null:panel;
    return e.target===d&&beyond(d,e)?d:null;
   },layer=>{if(layer===top())dismissTap();});
   d.addEventListener('cancel',e=>{e.preventDefault();dismissTap();});
   d.addEventListener('close',()=>{if(dialog===d)close();});
   d.addEventListener('click',e=>{
    e.stopPropagation();const b=e.target.closest('button');
    if(!b||!active()||d!==dialog||exit)return;
    if(!panel.hidden){
     if(b.hasAttribute('data-dismiss'))dismissTap();
     return;
    }
    if(b.hasAttribute('data-full')){close();return;}
    if(!model){warning('正在核对最新订单');return;}
    if(b.dataset.receipt){
     const m=model.byId.get(b.dataset.receipt);if(!m||!own(m))return;
     showReceipts(panel,m);return;
    }
    if(b.hasAttribute('data-all')){view='thread';fill(summaryList[0]);return;}
    if(b.matches('.thread-new')){view='thread';fill();return;}
    if(b.dataset.jumpId){
     const m=model.byId.get(b.dataset.mid),c=m?.edits.find(c=>c.id===b.dataset.jumpId);
     if(!c||!ctx.cats.has(c.cat))return;
     anchor={id:m.id,revision:m.revision,product:c.id};close();go(c.cat,c.id);
    }
   });
   d.querySelector('.thread-scroll').addEventListener('scroll',()=>{const sc=d.querySelector('.thread-scroll');
    if(sc.scrollTop+sc.clientHeight>=sc.scrollHeight-10){d.querySelector('.thread-new').hidden=true;newCount=0;}
    scanSoon();
   },{passive:true});
   doc.body.classList.add('thread-open');d.showModal();
  }
  const first=unread()[0];
  fill(target||((view==='thread'&&first)?first.id:undefined));return true;
 }
 function visible(el,r=el.getBoundingClientRect(),edges=false){
  if(!r.width||!r.height||r.top<0||r.left<0||r.bottom>win.innerHeight||r.right>win.innerWidth+1)return false;
  const x=r.left+r.width/2,inset=Math.min(2,r.width/2);
  const xs=edges?[x,r.left+inset,r.right-inset]:[x];
  return [r.top+2,r.top+r.height/2,r.bottom-2].every(y=>xs.every(x=>el.contains(doc.elementFromPoint(x,y))));
 }
 function visibleChange(el){
  if(!el.classList.contains('thread-delta'))return visible(el);
  const row=el.closest('.order');
  if(!row||row.dataset.id!==el.dataset.readPart||!visible(el,el.getBoundingClientRect(),true))return false;
  // The first column holds the product name, optionally inside a speech/edit button.
  // Test every wrapped line. The second column and the delta also contain bold numbers.
  const name=row.firstElementChild?.querySelector('b');
  if(!name)return false;
  const lines=name.getClientRects(),target=name.closest('.spoken-name')||name;
  return lines.length>0&&Array.from(lines).every(r=>visible(target,r,true));
 }
 function scanSoon(){
  if(!hasUI()||!active()||raf)return;
  raf=win.requestAnimationFrame(()=>{raf=0;scan();});
 }
 function scan(){
  clearTimeout(timer);
  if(!model||!active()||!focus||exit||swipe?.busy()||doc.visibilityState!=='visible'||!doc.hasFocus?.()||!canRead()||
    $('dialog[open]:not(.ccx-thread),#ccx-welcome,#ccx-start-help,#ccx-return-state')||dialog?.querySelector('.thread-receipts:not([hidden])')){
   clearExposure();return;
  }
  const seen=new Set(),t=win.performance.now();
  let next=Infinity;
  for(const el of (dialog||doc).querySelectorAll('[data-read-message]')){
   const m=model.byId.get(el.dataset.readMessage);
   if(!m||!ledger.unread(m)||!visibleChange(el))continue;
   seen.add(el);
   const start=pending.get(el)??t;
   pending.set(el,start);
   if(t-start>=1500){ledger.see(m,el.dataset.readPart);pending.delete(el);}
   else next=Math.min(next,1500-(t-start));
  }
  for(const el of pending.keys())if(!seen.has(el))pending.delete(el);
  if(Number.isFinite(next))timer=setTimeout(scan,Math.ceil(next)+5);
 }
 function resume(){
  if(!hasUI())return;focus=doc.hasFocus?.()===true;
  if(!active()||!model)return;
  clearExposure();paint();scheduleExpiry();watch();ledger.retry(model);scanSoon();
 }
 if(hasUI()){
  win.addEventListener('scroll',scanSoon,{passive:true});
  const interrupt=()=>{swipe?.reset();clearExposure();};
  win.addEventListener('resize',()=>{swipe?.reset();scanSoon();});
  win.addEventListener('blur',()=>{focus=false;interrupt();});
  win.addEventListener('focus',resume);
  win.addEventListener('online',resume);
  win.addEventListener('pageshow',resume);
  win.addEventListener('pagehide',interrupt);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)interrupt();else resume();});
  doc.addEventListener('close',scanSoon,true);
 }
 function painted(){
  if(!hasUI()||!model||!active())return;
  if(!shownAt&&ctx.launch)shownAt=now();
  scanSoon();paint();
  if(ctx.launch&&ctx.key!==autoKey&&ready&&doc.visibilityState==='visible'&&now()-shownAt<12000){
   if(win.ccxNoticeNavigation?.hasPending?.()||dialog||!canRead()||$('#ccx-welcome,#ccx-start-help,#ccx-return-state,dialog[open]'))return;
   autoKey=ctx.key;
   if(unread().some(m=>!m.first))open('summary');
  }
 }
 return {sync,reset,open,painted,scanSoon,close,listChanges,banner,row,metadata:()=>model,unread,
  isOpen:()=>!!dialog,position:()=>anchor,see(mid,part){const m=model?.byId.get(mid);return !!m&&ledger.see(m,part);},
  back(){if(anchor)open('thread',anchor.id);},
  clearAnchor(){anchor=null;},resume};
}
module.exports={create};
