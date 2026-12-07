// One geometry rule throughout a numeric editing session. Never recenter a visible row.
(() => {
 const app=document.getElementById('app'),body=document.body,vv=window.visualViewport;
 let active=null,frame=0;
 function schedule(){if(!frame)frame=requestAnimationFrame(update);}
 function update(){
  frame=0;
  const pad=app.querySelector('.pad');
  const native=app.querySelector('input.plain:focus') && vv && vv.height<document.documentElement.clientHeight-70;
  body.classList.toggle('compact-keyboard',!!(pad||native));
  if(!pad&&!native){active=null;return;}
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
