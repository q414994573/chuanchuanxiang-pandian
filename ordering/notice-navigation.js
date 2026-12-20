// This UI lives outside the order form so a notification never replaces its inputs.
(() => {
  const hint=document.getElementById('notice-hint'), dialog=document.getElementById('notice-detail');
  const status=hint.querySelector('span'), [view,dismiss]=hint.querySelectorAll('button');
  const detail=dialog.querySelector('div');
  let adapter=null, pending=null, reading=0, detailReading=0, retry=false;
  const valid=tag=>typeof tag==='string' && /^count-[\w-]{1,150}\/[\w-]{1,128}$/.test(tag);
  function clear(){
    reading++;detailReading++;pending=null;hint.hidden=true;hint.dataset.noticeState='';retry=false;view.hidden=false;view.textContent='查看';
    if(dialog.open)dialog.close();
    detail.textContent='';
  }
  function expired(){
    clear();hint.hidden=false;hint.dataset.noticeState='expired';
    status.textContent='这条订货群消息已过期';view.hidden=true;
  }
  async function preview(){
    if(!pending || !adapter)return;
    const request=++detailReading;
    detail.textContent='正在读取这次记录…';
    if(!dialog.open)dialog.showModal();
    try{
      const text=await adapter.read(pending);
      if(request===detailReading)detail.textContent=text;
    }catch(error){
      if(request===detailReading)detail.textContent=error.message || '未能读取，请联网后重试。';
    }
  }
  const info={
    updated:['已打开更新后的订单','原记录'],
    amendment:['已打开当前订单','改单明细'],
    draft:['本单正在重新盘货','原记录'],
    other:['这条通知属于另一张单','只读查看'],
    editing:['已保留手头输入','查看最新'],
    retry:['暂未核实最新订单','重试']
  };
  function showResult(result){
    if(result==='current'){clear();return;}
    if(!Object.hasOwn(info,result))result='retry';
    retry=result==='retry'||result==='editing';
    hint.dataset.noticeState=result;status.textContent=info[result][0];view.textContent=info[result][1];view.hidden=false;
  }
  // Reuse the verified notification path on an independent foreground,
  // reconnect or order-card retry. Do not reopen a dismissed notice, interrupt
  // an edit or discard access to the original notification's revision.
  function resume(){
    if(!pending||!adapter?.latest||hint.hidden||dialog.open||adapter.editing?.())return;
    if(hint.dataset.noticeState==='retry'||hint.dataset.noticeState==='checking')return route();
  }
  async function route(){
    if(!pending || !adapter)return;
    // New shop builds resolve the live order first. The read-only record is
    // still available on demand. Older cached builds keep their own adapter.
    if(adapter.latest){
      const request=++reading, active=()=>request===reading;
      hint.hidden=false;hint.dataset.noticeState='checking';status.textContent='正在核对当前订单…';view.hidden=true;
      let result;
      try{result=await adapter.latest(pending,active);}catch{result='retry';}
      if(!active())return;
      if(result==='expired'){expired();return;}
      // A click is not a read receipt. Resolve the exact message only after
      // the live-order guard above. Keep the old read-only path for an older
      // client, unavailable revision history or a failed thread render.
      if(adapter.thread&&['current','amendment','updated','other','draft'].includes(result)){
        let opened=false;
        try{opened=await adapter.thread(pending,result,active);}catch{}
        if(!active())return;
        if(opened==='expired'){expired();return;}
        if(opened===true){clear();return;}
      }
      showResult(result);
      return;
    }
    if(adapter.editing()){
      status.textContent=pending.includes('/amend-')?'收到改单通知':'收到定稿通知';hint.hidden=false;return;
    }
    if(adapter.openCurrent(pending)){clear();return;}
    status.textContent=pending.includes('/amend-')?'查看这次改单明细':'查看这次定稿记录';hint.hidden=false;preview();
  }
  function receive(tag){
    if(tag==='expired'){expired();return;}
    if(!valid(tag))return;
    clear();pending=tag;
    window.dispatchEvent?.(new Event('ccx-notice-open'));
    route();
  }
  view.onclick=()=>retry?route():preview();
  dismiss.onclick=clear;
  // A queued close from the previous dialog must not cancel a newer notice.
  dialog.addEventListener('close',()=>{if(!dialog.open){detailReading++;detail.textContent='';}});
  for(const el of [hint,dialog])el.addEventListener('click',event=>event.stopPropagation());
  window.ccxNoticeNavigation={
    hasPending:()=>!!pending,
    resume,
    ready(app){adapter=app;route();},
    reset(){adapter=null;clear();}
  };
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.origin && event.origin!==location.origin)return;
    if(event.data?.type==='ccx-notice-tray')window.dispatchEvent?.(new Event('ccx-notice-access'));
    if(event.data?.type==='ccx-order-notice')receive(event.data.tag);
  });
  const url=new URL(location.href);
  if(url.searchParams.has('notice')){
    const tag=url.searchParams.get('notice');
    url.searchParams.delete('notice');history.replaceState(null,'',url);
    receive(tag);
  }
})();
