// This UI lives outside the order form so a notification never replaces its inputs.
(() => {
  const hint=document.getElementById('notice-hint'), dialog=document.getElementById('notice-detail');
  const status=hint.querySelector('span'), [view,dismiss]=hint.querySelectorAll('button');
  const detail=dialog.querySelector('div');
  let adapter=null, pending=null, reading=0;
  const valid=tag=>typeof tag==='string' && /^count-[\w-]{1,150}\/[\w-]{1,128}$/.test(tag);
  function clear(){
    reading++;pending=null;hint.hidden=true;
    if(dialog.open)dialog.close();
    detail.textContent='';
  }
  async function preview(){
    if(!pending || !adapter)return;
    const request=++reading;
    detail.textContent='正在读取这次记录…';
    if(!dialog.open)dialog.showModal();
    try{
      const text=await adapter.read(pending);
      if(request===reading)detail.textContent=text;
    }catch(error){
      if(request===reading)detail.textContent=error.message || '未能读取，请联网后重试。';
    }
  }
  function route(){
    if(!pending || !adapter)return;
    if(adapter.editing()){
      status.textContent=pending.includes('/amend-')?'收到改单通知':'收到定稿通知';hint.hidden=false;return;
    }
    if(adapter.openCurrent(pending)){clear();return;}
    status.textContent=pending.includes('/amend-')?'查看这次改单明细':'查看这次定稿记录';hint.hidden=false;preview();
  }
  function receive(tag){
    if(!valid(tag))return;
    clear();pending=tag;route();
  }
  view.onclick=preview;
  dismiss.onclick=clear;
  dialog.addEventListener('close',()=>{if(!dialog.open){reading++;detail.textContent='';}});
  for(const el of [hint,dialog])el.addEventListener('click',event=>event.stopPropagation());
  window.ccxNoticeNavigation={
    ready(app){adapter=app;route();},
    reset(){adapter=null;clear();}
  };
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.origin && event.origin!==location.origin)return;
    if(event.data?.type==='ccx-order-notice')receive(event.data.tag);
  });
  const url=new URL(location.href);
  if(url.searchParams.has('notice')){
    const tag=url.searchParams.get('notice');
    url.searchParams.delete('notice');history.replaceState(null,'',url);
    receive(tag);
  }
})();
