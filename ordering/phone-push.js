// Device subscription is opt-in. The order workflow never awaits a notification.
(() => {
  let endpoint, current, registration, publicKey, enabled=false, pending=false, note='', generation=0;
  const ownerKey='ccx-phone-push-owner';
  const supported=()=> 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const render=()=>document.querySelectorAll('ccx-phone-settings').forEach(el=>el.paint());
  async function api(path,body,account=current) {
    const response=await fetch(endpoint+path,{method:'POST',headers:{Authorization:'Bearer '+await account.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!response.ok) throw Error('通知服务连接失败，请重试。');
    return response.status===204?null:response.json();
  }
  class Settings extends HTMLElement {
    connectedCallback(){this.paint();}
    paint(){
      this.replaceChildren();
      if(!current || !endpoint) return;
      const card=document.createElement('section'), label=document.createElement('h2'), button=document.createElement('button'), hint=document.createElement('p');
      card.className='card';label.textContent='定稿通知';button.className='ghost';button.type='button';
      button.disabled=!supported() || pending || !registration || !publicKey;
      button.textContent=enabled?'关闭本机通知':'开启本机通知';
      hint.className='muted';hint.setAttribute('role','status');
      hint.textContent=note || (!supported()?'请从手机主屏幕打开川川香，再开启通知。':'其他人确认整单或重新定稿时，提醒这部手机。');
      button.onclick=async()=>{
        const account=current, version=generation;
        try {
          pending=true;
          const permission=enabled?null:Notification.requestPermission();
          render();
          if(permission && await permission!=='granted') throw Error('请在手机通知设置中允许川川香发送通知。');
          if(version!==generation) return;
          let sub=await registration.pushManager.getSubscription();
          if(enabled){
            if(sub){await sub.unsubscribe();await api('/unsubscribe',sub,account);}
            localStorage.removeItem(ownerKey);enabled=false;
          }else{
            sub ||= await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
            try{await api('/subscribe',sub,account);}catch(e){await sub.unsubscribe();throw e;}
            if(version!==generation){await sub.unsubscribe();return;}
            localStorage.setItem(ownerKey,account.uid);enabled=true;
          }
          note='';
        } catch(e){if(version===generation)note=e.message;}
        finally{if(version===generation){pending=false;render();}}
      };
      card.append(label,button,hint);this.append(card);
    }
  }
  customElements.define('ccx-phone-settings',Settings);
  window.ccxPhone={
    async finalized(orderId,mutationId){
      if(!endpoint||!current||!orderId||!mutationId)return;
      try{await api('/finalized',{orderId,mutationId});}
      catch{/* The scheduled worker independently picks up this revision. */}
    },
    async session(url,account){
      const version=++generation;
      current=account;endpoint=url;enabled=false;registration=null;publicKey=null;note='';pending=false;render();
      if(!url || !account || !supported()) return;
      try{
        await navigator.serviceWorker.register('./phone-service.js');
        const reg=await navigator.serviceWorker.ready;
        let sub=await reg.pushManager.getSubscription();
        if(version!==generation)return;
        if(sub && localStorage.getItem(ownerKey)!==account.uid){await sub.unsubscribe();sub=null;}
        const {key}=await api('/key',{},account);
        if(version!==generation)return;
        registration=reg;publicKey=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));enabled=!!sub;
      }catch{if(version===generation)note='通知服务暂时连不上，重新打开网页可重试。';}
      if(version===generation)render();
    },
    async detach(){
      if(!endpoint || !supported())return;
      const reg=await navigator.serviceWorker.getRegistration('./');
      const sub=await reg?.pushManager.getSubscription();
      if(sub){if(!await sub.unsubscribe())throw Error('请先关闭本机定稿通知再退出');}
      localStorage.removeItem(ownerKey);
    }
  };
})();
