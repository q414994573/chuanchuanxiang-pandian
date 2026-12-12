// One geometry rule throughout a numeric editing session. Never recenter a visible row.
(() => {
 const app=document.getElementById('app'),body=document.body,vv=window.visualViewport;
 let active=null,frame=0;
 function schedule(){if(!frame)frame=requestAnimationFrame(update);}
 // Remember the row before compact mode changes the header and every row height.
 let tapped=null,fold=null;
 const rowId=row=>row?.dataset.id||row?.querySelector('[data-id]')?.dataset.id;
 function rememberTap(event){
  const cell=event.target.closest('[data-act="open"],[data-act="edit"],[data-act="amend-open"],[data-act="amend-name"]');
  const row=cell?.closest('.line,.order');
  if(row&&(!body.classList.contains('compact-keyboard')||rowId(row)!==tapped?.id)){
   tapped={id:rowId(row),top:row.getBoundingClientRect().top};
  }
 }
 app.addEventListener('pointerup',rememberTap,true);
 app.addEventListener('click',event=>{
  rememberTap(event);
  const action=event.target.closest('[data-act]');
  const closeButton=action?.matches('[data-act="close"],[data-act="amend-close"]');
  const listBackground=!action&&event.target.closest('#rows')&&!event.target.closest('input,select,button,a,label');
  if(!closeButton&&!listBackground)return;
  const editing=app.querySelector('.amend-editor')?.closest('.line,.order')||app.querySelector('.line.on,.order.on');
  const id=rowId(editing);
  if(id)fold={id,top:id===tapped?.id?tapped.top:editing.getBoundingClientRect().top};
  schedule();
 },true);
 function restoreRow(position){
  const row=Array.from(app.querySelectorAll('.line,.order')).find(el=>rowId(el)===position.id);
  if(!row)return;
  const rect=row.getBoundingClientRect();
  const top=Math.max(vv?.offsetTop||0,app.querySelector('.bar')?.getBoundingClientRect().bottom||0);
  // Search hides the tabs. A hidden element's zero rectangle is not a screen edge.
  // After an order edit the save dock can cover much more than the tabs.
  let bottom=(vv?.offsetTop||0)+(vv?.height||innerHeight);
  for(const footer of document.querySelectorAll('.tabs,.dock')){
   const bounds=footer.getBoundingClientRect();
   if(bounds.height>0)bottom=Math.min(bottom,bounds.top);
  }
  const target=Math.max(top,Math.min(position.top,bottom-rect.height));
  const root=document.scrollingElement;
  const delta=rect.top-target;
  // Reserve only the missing scroll distance when the keyboard spacer disappears.
  if(root&&delta>0){
   const missing=Math.ceil(root.scrollTop+delta-root.scrollHeight+root.clientHeight);
   if(missing>0&&missing<innerHeight){
    const pad=document.createElement('div');pad.dataset.foldSpace='';pad.style.height=missing+'px';
    pad.setAttribute('aria-hidden','true');app.appendChild(pad);
   }
  }
  window.scrollBy(0,delta);
 }
 function update(){
  frame=0;
  const pad=app.querySelector('.pad');
  const native=app.querySelector('input.plain:focus') && vv && vv.height<document.documentElement.clientHeight-70;
  body.classList.toggle('compact-keyboard',!!(pad||native));
  if(!pad&&!native){
   if(fold)restoreRow(fold);
   active=null;fold=null;tapped=null;return;
  }
  fold=null;
  const row=app.querySelector('.amend-editor')?.closest('.line,.order')||app.querySelector('.line.on,.order.on');
  if(!row)return;
  const top=Math.max(vv?.offsetTop||0,app.querySelector('.bar')?.getBoundingClientRect().bottom||0)+2;
  const bottom=Math.min((vv?.offsetTop||0)+(vv?.height||innerHeight),pad?.getBoundingClientRect().top??Infinity)-2;
  const r=row.getBoundingClientRect();
  const id=row.dataset.id??row.querySelector('[data-id]')?.dataset.id??row.dataset.row;
  if(id!==active&&bottom>top){
   active=id;const center=(top+bottom)/2,delta=(r.top+r.bottom)/2-center;
   if(Math.abs(delta)>Math.max(r.height,(bottom-top)*.12)){
    const list=app.querySelector('#rows')?.getBoundingClientRect();
    const shift=list?Math.min(Math.max(0,list.bottom-bottom),Math.max(Math.min(0,list.top-top),delta)):delta;
    if(Math.abs(shift)>1){window.scrollBy(0,shift);return;}
   }
  }
  if(r.top<top)window.scrollBy(0,r.top-top);
  else if(r.bottom>bottom)window.scrollBy(0,r.bottom-bottom);
 }
 new MutationObserver(schedule).observe(app,{childList:true,subtree:true});
 window.addEventListener('resize',schedule);vv?.addEventListener('resize',schedule);
 app.addEventListener('focusin',schedule);app.addEventListener('focusout',schedule);
 schedule();
})();
