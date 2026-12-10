// Device subscription is opt-in. The order workflow never awaits a notification.
(() => {
  let endpoint, current, registration, publicKey, enabled=false, pending=false, note='', generation=0;
  let displayTestPending=false, displayTestNumber=0, lastTestTag='ccx-local-display-test';
  let previousAccount=null,deviceWork=Promise.resolve();
  function serialize(action){
    const task=deviceWork.then(action);
    deviceWork=task.catch(()=>{});
    return task;
  }
  const ownerKey='ccx-phone-push-owner';
  const samsung=/SamsungBrowser\//i.test(navigator.userAgent || '');
  const supported=()=> 'serviceWorker' in navigator && 'Notification' in window;
  const unavailable=samsung?'请更新三星浏览器，并在普通标签页打开川川香。':'请从手机主屏幕打开川川香，再开启通知。';
  const samsungSettings='长按「三星浏览器（삼성 인터넷）」图标 → ⓘ → 알림（通知），打开允许通知。再到浏览器 ☰ → 설정 → 사이트 및 다운로드 → 사이트 알림 → ⋮ → 허용 또는 차단된 사이트，检查 q414994573.github.io。';
  const permissionHint=samsung?'请在三星浏览器中允许本站通知。'+samsungSettings:'请在手机通知设置中允许川川香发送通知。';
  const render=()=>document.querySelectorAll('ccx-phone-settings').forEach(el=>el.paint());
  async function api(path,body,account=current) {
    const response=await fetch(endpoint+path,{method:'POST',headers:{Authorization:'Bearer '+await account.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify(body),signal:typeof globalThis.AbortSignal?.timeout==='function'?AbortSignal.timeout(10000):undefined});
    if(!response.ok) throw Object.assign(Error('通知服务连接失败，请重试。'),{status:response.status});
    return response.status===204?null:response.json();
  }
  const cleanupKey=uid=>ownerKey+':release:'+uid;
  async function revoke(sub,account){
    // The authenticated previous owner can release the server registration.
    // Keep a failed release on this phone so that owner can retry it later.
    if(account){
      localStorage.setItem(cleanupKey(account.uid),JSON.stringify(sub));
      try{await api('/unsubscribe',sub,account);localStorage.removeItem(cleanupKey(account.uid));}
      catch{/* Revoking the local subscription also stops delivery to this phone. */}
    }
    if(!await sub.unsubscribe())throw Error('本机通知尚未关闭，请重试。');
    localStorage.removeItem(ownerKey);
  }
  async function finishRelease(account){
    const raw=localStorage.getItem(cleanupKey(account.uid));
    if(!raw)return;
    await api('/unsubscribe',JSON.parse(raw),account);
    localStorage.removeItem(cleanupKey(account.uid));
  }
  class Settings extends HTMLElement {
    connectedCallback(){this.paint();}
    paint(){
      this.replaceChildren();
      if(!current || !endpoint) return;
      const card=document.createElement('section'), label=document.createElement('h2'), button=document.createElement('button'), hint=document.createElement('p');
      card.className='card';label.textContent='定稿通知';button.className='ghost';button.type='button';
      button.disabled=!supported() || displayTestPending || pending || !registration || !publicKey;
      button.textContent=enabled?'关闭本机通知':'开启本机通知';
      hint.className='muted';hint.setAttribute('role','status');
      hint.textContent=note || (!supported()?unavailable:Notification.permission==='denied'?permissionHint:enabled?'其他人确认整单或重新定稿时，提醒这部手机。':samsung?'可先测试通知栏显示，再开启定稿通知。':'先开启本机通知，即可测试这部手机的通知显示。');
      button.onclick=async()=>{
        const account=current, version=generation;
        try {
          pending=true;
          const permission=enabled || Notification.permission==='granted'?null:Notification.requestPermission();
          render();
          if(permission && await permission!=='granted') throw Error(permissionHint);
          if(version!==generation) return;
          await serialize(async()=>{
            if(version!==generation)return;
            let sub=await registration.pushManager.getSubscription();
            if(enabled){
              if(sub)await revoke(sub,account);
              enabled=false;
            }else{
              await finishRelease(account);
              for(let attempt=0;attempt<2;attempt++){
                sub ||= await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
                try{await api('/subscribe',sub,account);break;}
                catch(e){
                  if(!await sub.unsubscribe()||e.status!==409||attempt===1)throw e;
                  sub=null;
                }
              }
              if(version!==generation){await revoke(sub,account);return;}
              localStorage.setItem(ownerKey,account.uid);enabled=true;
            }
          });
          note='';
        } catch(e){if(version===generation)note=e.name==='NotAllowedError'?permissionHint:e.message;}
        finally{if(version===generation){pending=false;render();}}
      };
      card.append(label,button,hint);
      const check=document.createElement('button');
      check.className='ghost';check.type='button';check.textContent='测试本机通知显示';
      check.disabled=(!samsung && !enabled) || pending || displayTestPending || typeof registration?.showNotification!=='function';
      check.onclick=async()=>{
        if(displayTestPending)return;
        const version=generation, reg=registration, previousTag=lastTestTag;
        const tag=samsung?'ccx-local-display-test-'+Date.now()+'-'+(++displayTestNumber):'ccx-local-display-test';
        let timer;
        displayTestPending=true;
        note='正在测试这部手机的通知…';render();
        try{
          const permission=samsung&&Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
          if(version!==generation)return;
          if(permission!=='granted')throw Error(permissionHint);
          const result=async()=>{
            await reg.showNotification('川川香 · 本机测试',{
              body:'看到这条提醒，说明这部手机可以显示川川香通知。',
              tag,renotify:true
            });
            if(samsung){
              lastTestTag=tag;
              const unknown='本机已请求显示提醒，浏览器无法查询通知列表。通知栏仍为空时，'+samsungSettings;
              if(typeof reg.getNotifications!=='function')return unknown;
              let listed;
              try{listed=await reg.getNotifications();}catch{return unknown;}
              if(version!==generation)return '';
              for(const item of listed)if(item.tag===previousTag)item.close?.();
              if(!listed.some(item=>item.tag===tag))return '浏览器没有查到本次测试通知。'+samsungSettings;
              return '本机测试：三星浏览器的列表中已有本次提醒。请下拉查看通知栏。如果仍为空，'+samsungSettings;
            }
            if(typeof reg.getNotifications==='function'){
              const listed=await reg.getNotifications({tag});
              if(!listed.length)return '浏览器没有查到这条测试通知。'+permissionHint;
            }
            return '浏览器已处理请求。请下拉查看通知栏；若只有通知条目而没有弹窗，请检查弹出通知设置。';
          };
          const timeout=new Promise(resolve=>{
            timer=setTimeout(()=>resolve('浏览器未及时返回测试结果。请先查看通知栏，再重试。'),8000);
          });
          const message=await Promise.race([result(),timeout]);
          if(version===generation)note=message;
        }catch(e){
          if(version===generation)note=Notification.permission!=='granted'||e.name==='NotAllowedError'?permissionHint:'浏览器未能显示测试通知，请重新打开川川香后再试。';
        }finally{
          clearTimeout(timer);
          if(version===generation){displayTestPending=false;render();}
        }
      };
      card.append(check);
      this.append(card);
    }
  }
  customElements.define('ccx-phone-settings',Settings);
  window.ccxPhone={
    async finalized(orderId,mutationId){
      if(!endpoint||!current||!orderId||!mutationId)return;
      try{await api('/finalized',{orderId,mutationId});}
      catch{/* The scheduled worker independently picks up this revision. */}
    },
    async session(url,account,signedOut=false){
      const version=++generation;
      if(current)previousAccount=current;
      current=account;endpoint=url;enabled=false;registration=null;publicKey=null;note='';pending=false;displayTestPending=false;render();
      if(!url||!supported())return;
      if(!account){
        if(signedOut)try{
          await serialize(async()=>{
            if(version!==generation)return;
            const reg=await navigator.serviceWorker.getRegistration('./');
            const sub=await reg?.pushManager?.getSubscription();
            if(sub)await revoke(sub,previousAccount?.uid===localStorage.getItem(ownerKey)?previousAccount:null);
          });
        }catch{/* A later session checks the device owner again. */}
        return;
      }
      try{
        await navigator.serviceWorker.register('./phone-service.js');
        const reg=await navigator.serviceWorker.ready;
        if(version!==generation)return;
        registration=reg;render();
        if(!reg.pushManager || typeof reg.pushManager.subscribe!=='function'){
          note=unavailable;render();return;
        }
        const sub=await serialize(async()=>{
          if(version!==generation)return null;
          let local=await reg.pushManager.getSubscription();
          const owner=localStorage.getItem(ownerKey);
          if(local&&owner!==account.uid){
            await revoke(local,previousAccount?.uid===owner?previousAccount:null);local=null;
          }
          if(localStorage.getItem(cleanupKey(account.uid))){
            // Complete an interrupted local revocation before enabling this endpoint again.
            if(local){await revoke(local,account);local=null;}
            await finishRelease(account);
          }
          return local;
        });
        if(version!==generation)return;
        const {key}=await api('/key',{},account);
        if(version!==generation)return;
        publicKey=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));enabled=!!sub;
        if(samsung && sub && Notification.permission==='granted'){
          try{await serialize(async()=>{if(version===generation)await api('/subscribe',sub,account);});}
          catch{if(version===generation)note='本机已有订阅，服务器登记未能确认。请重新打开后核对，仍可测试本机通知栏。';}
        }
      }catch{if(version===generation)note='通知服务暂时连不上，重新打开网页可重试。';}
      if(version===generation)render();
    },
    async detach(){
      if(!endpoint || !supported())return;
      const account=current;
      ++generation;
      await serialize(async()=>{
        const reg=await navigator.serviceWorker.getRegistration('./');
        const sub=await reg?.pushManager?.getSubscription();
        if(sub)await revoke(sub,account?.uid===localStorage.getItem(ownerKey)?account:null);
        localStorage.removeItem(ownerKey);
      });
    }
  };
})();
