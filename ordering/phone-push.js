// Device subscription is opt-in. The order workflow never awaits a notification.
(() => {
  let endpoint, current, registration, publicKey, enabled=false, pending=false, note='', generation=0;
  let displayTestPending=false, displayTestNumber=0, lastTestTag='ccx-local-display-test';
  let backendVersion='待核对';
  let registrationChecking=false, confirmed=false, keyCheck='无法核对', localResult='', displayCall='未测试', tagResult='未查询';
  let testId='', remoteResult='', remotePending=false, pollTimer;
  const lastTestKey=uid=>'ccx-phone-test-v1:'+uid;
  function subscriptionKey(sub){
    const bytes=sub?.options?.applicationServerKey;
    if(!bytes)return null;
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  }
  function compareKey(sub){
    const key=subscriptionKey(sub);
    if(!key||!publicKey)return '无法核对';
    const incoming=new Uint8Array(sub.options.applicationServerKey);
    return incoming.length===publicKey.length && incoming.every((b,i)=>publicKey[i]===b)?'一致':'不一致';
  }
  function describeTest(r){
    const selection={missing:'本机没有订阅',invalid:'订阅域名或格式不受支持',unregistered:'与此账号登记的设备不匹配','key-mismatch':'订阅公钥不一致'};
    if(r.selection!=='selected')return '服务器未选中这台手机：'+(selection[r.selection]||'待核对')+'。';
    const upstream=r.upstream===null?'尚未取得服务商结果':r.upstream===0?'未取得服务商响应':
      r.upstream>=200&&r.upstream<300?'推送服务已受理':'推送服务返回 HTTP '+r.upstream;
    const received=r.received?'手机脚本已回执':'暂未收到手机回执';
    const display=r.display==='ok'?'；手机显示调用成功，浏览器列表'+({yes:'已找到',no:'未找到',unknown:'无法查询'}[r.listed]):
      r.display==='error'?'；手机显示调用失败':'';
    return '服务器已选中本机；'+upstream+'；'+received+display+(r.seen?'；已点开测试通知。':'。请以通知栏实际显示为准。');
  }
  async function readTest(id,version,remaining){
    if(version!==generation||id!==testId)return;
    let again=true;
    try{
      const row=await api('/phone-test/status',{id});
      if(version!==generation||id!==testId)return;
      remoteResult=describeTest(row);
      again=row.selection==='selected' && !row.seen && !row.display && (row.upstream===null || row.upstream>=200 && row.upstream<300);
    }catch(e){
      if(version!==generation||id!==testId)return;
      if(e.status===404){remoteResult='服务器暂未找到这个测试编号。';}
      else remoteResult='暂时无法读取测试进度。';
    }
    render();
    if(again&&remaining>0)pollTimer=setTimeout(()=>readTest(id,version,remaining-1),3000);
  }
  async function startTest(){
    if(remotePending||!current)return;
    const version=generation, account=current, reg=registration, previousId=localStorage.getItem(lastTestKey(current.uid))||'';
    clearTimeout(pollTimer);
    let id;
    try{
      id=crypto.randomUUID();testId=id;localStorage.setItem(lastTestKey(account.uid),id);remotePending=true;remoteResult='正在核对本机登记…';render();
      const sub=await reg?.pushManager?.getSubscription();
      if(version!==generation)return;
      const row=await api('/phone-test/start',{id,subscription:sub||null,key:subscriptionKey(sub)},account);
      if(version!==generation)return;
      localStorage.setItem(lastTestKey(account.uid),id);remoteResult=describeTest(row);
      if(row.selection!=='selected'){confirmed=false;if(row.selection==='unregistered')note='未确认。请重新登记本机通知。';}
      if(row.selection==='selected')pollTimer=setTimeout(()=>readTest(id,version,12),1500);
    }catch(e){
      if(version!==generation)return;
      if(e.status===429){testId=previousId;localStorage.setItem(lastTestKey(account.uid),previousId);remoteResult='请间隔一分钟再发测试。';}
      else{
        remoteResult='暂未确认服务器是否收到测试请求。';
        if(id){localStorage.setItem(lastTestKey(account.uid),id);pollTimer=setTimeout(()=>readTest(id,version,3),2000);}
      }
    }finally{if(version===generation){remotePending=false;render();}}
  }
  let previousAccount=null,deviceWork=Promise.resolve();
  function serialize(action){
    const task=deviceWork.then(action);
    deviceWork=task.catch(()=>{});
    return task;
  }
  const ownerKey='ccx-phone-push-owner';
  // Cleanup is optional. Its metadata never gates registration or delivery.
  // A fresh enrollment must not inherit cards from the previous account.
  const noticeBoundary=ownerKey+':notice-boundary';
  let boundaryFailed=false,retired=-1;
  function markEnrollment(uid){
    try{
      localStorage.setItem(noticeBoundary,JSON.stringify({uid,since:null}));
      boundaryFailed=false;
    }catch{boundaryFailed=true;}
  }
  function signalAccess(){
    try{window.dispatchEvent(new Event('ccx-notice-access'));}catch{}
  }
  function noticeAccess(uid,serverUpper){
    try{
      if(!uid||current?.uid!==uid||retired===generation||!enabled||!confirmed||registrationChecking||pending||
         !registration||boundaryFailed||Notification.permission!=='granted'||
         localStorage.getItem(ownerKey)!==uid||pendingRelease(uid))return null;
      const record=localStorage.getItem(noticeBoundary);
      // Legacy cards have no recipient field. Missing storage on reload can
      // also mean the owner changed while storage was full. Establish a lower
      // bound once, never assume ownership of the older notifications.
      const bound=record===null?{uid,since:null}:JSON.parse(record);
      if(bound.uid!==uid)return null;
      let since=bound.since;
      if(since===null){
        if(!(Number.isFinite(serverUpper)&&serverUpper>0))return null;
        since=Math.ceil(serverUpper);
        localStorage.setItem(noticeBoundary,JSON.stringify({uid,since}));
      }
      if(!Number.isSafeInteger(since)||since<=0)return null;
      return {registration,generation,since};
    }catch{return null;}
  }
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
  // A full disk must not prevent either unsubscribe. Without a durable queue,
  // revoke the opt-in marker first so a reload cannot silently re-register.
  const releaseMemory=new Map();
  function rememberRelease(uid,sub){
    const key=cleanupKey(uid),raw=JSON.stringify(sub);
    try{localStorage.setItem(key,raw);}
    catch{
      if(localStorage.getItem(ownerKey)===uid)localStorage.removeItem(ownerKey);
      try{sessionStorage.setItem(key,raw);}
      catch{releaseMemory.set(key,raw);}
    }
  }
  function pendingRelease(uid){
    const key=cleanupKey(uid),raw=localStorage.getItem(key);
    if(raw)return raw;
    // A fresh enrollment in another tab supersedes a tab-only retry.
    if(localStorage.getItem(ownerKey)===uid)return null;
    if(releaseMemory.has(key))return releaseMemory.get(key);
    try{return sessionStorage.getItem(key);}catch{return null;}
  }
  function clearRelease(uid){
    const key=cleanupKey(uid);
    localStorage.removeItem(key);
    releaseMemory.delete(key);
    try{sessionStorage.removeItem(key);}catch{}
  }
  async function revoke(sub,account){
    // The authenticated previous owner can release the server registration.
    // Keep a failed release on this phone so that owner can retry it later.
    let released=false;
    if(account){
      rememberRelease(account.uid,sub);
      try{await api('/unsubscribe',sub,account);released=true;}
      catch{/* Revoking the local subscription also stops delivery to this phone. */}
    }
    let closed=false;
    try{closed=await sub.unsubscribe();}catch{}
    if(!closed)throw Error('本机通知尚未关闭，请重试。');
    localStorage.removeItem(ownerKey);
    if(released)clearRelease(account.uid);
  }
  async function finishRelease(account){
    const raw=pendingRelease(account.uid);
    if(!raw)return;
    await api('/unsubscribe',JSON.parse(raw),account);
    clearRelease(account.uid);
  }
  class Settings extends HTMLElement {
    connectedCallback(){this.paint();}
    paint(){
      this.replaceChildren();
      if(!current || !endpoint) return;
      const card=document.createElement('section'), label=document.createElement('h2'), button=document.createElement('button'), hint=document.createElement('p');
      card.className='card';label.textContent='定稿通知';button.className='ghost';button.type='button';
      button.disabled=!supported() || displayTestPending || remotePending || pending || !registration || !publicKey;
      button.textContent=confirmed?'关闭本机通知':enabled?'重新登记本机通知':'开启本机通知';
      hint.className='muted';hint.setAttribute('role','status');
      hint.textContent='服务器登记：'+(note || (!supported()?unavailable:Notification.permission==='denied'?permissionHint:
        enabled&&Notification.permission==='default'?(confirmed?permissionHint:'本机通知权限已重置，请点「重新登记本机通知」并允许通知。'):
        confirmed?'已确认；订阅公钥'+keyCheck+'。':'尚未确认。'));
      button.onclick=async()=>{
        const account=current, version=generation;
        try {
          pending=true;
          // A browser can retain an endpoint after permission was reset.
          // Only a deliberate enrollment may prompt. Closing always works.
          if(!confirmed&&Notification.permission==='denied')throw Error(permissionHint);
          const permission=confirmed || Notification.permission==='granted'?null:Notification.requestPermission();
          render();
          if(permission && await permission!=='granted') throw Error(permissionHint);
          if(version!==generation) return;
          await serialize(async()=>{
            if(version!==generation)return;
            let sub=await registration.pushManager.getSubscription();
            if(confirmed){
              if(sub)await revoke(sub,account);
              else if(localStorage.getItem(ownerKey)===account.uid)localStorage.removeItem(ownerKey);
              enabled=false;confirmed=false;
            }else{
              if(Notification.permission!=='granted')throw Error(permissionHint);
              if(sub && compareKey(sub)==='不一致'){await revoke(sub,account);sub=null;enabled=false;}
              await finishRelease(account);
              for(let attempt=0;attempt<2;attempt++){
                sub ||= await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
                if(Notification.permission!=='granted')throw Error(permissionHint);
                try{await api('/subscribe',sub,account);break;}
                catch(e){
                  if(e.status!==409||attempt===1)throw e;
                  if(!await sub.unsubscribe())throw e;
                  sub=null;
                }
              }
              if(version!==generation){await revoke(sub,account);return;}
              localStorage.setItem(ownerKey,account.uid);
              markEnrollment(account.uid);enabled=true;confirmed=true;keyCheck=compareKey(sub);
            }
          });
          note='';
        } catch(e){if(version===generation)note=e.name==='NotAllowedError'?permissionHint:'未确认。'+e.message+(e.status?'（HTTP '+e.status+'）':'');}
        finally{if(version===generation){pending=false;render();if(confirmed)signalAccess();}}
      };
      card.append(label,button,hint);
      const check=document.createElement('button');
      check.className='ghost';check.type='button';check.textContent='测试本机通知显示';
      check.disabled=(!samsung && !enabled && window.Notification?.permission!=='granted' && globalThis.Notification?.permission!=='granted') || pending || displayTestPending || typeof registration?.showNotification!=='function';
      check.onclick=async()=>{
        if(displayTestPending)return;
        const version=generation, reg=registration, previousTag=lastTestTag;
        const tag='ccx-local-display-test-'+Date.now()+'-'+(++displayTestNumber);
        let timer;
        displayTestPending=true;
        displayCall='等待返回';tagResult='未查询';localResult='正在测试这部手机的通知…';render();
        try{
          const permission=samsung&&Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
          if(version!==generation)return;
          if(permission!=='granted')throw Error(permissionHint);
          const result=async()=>{
            await reg.showNotification('川川香 · 本机测试',{
              body:'看到这条提醒，说明这部手机可以显示川川香通知。',
              tag,renotify:true
            });
            if(version!==generation)return '';
            displayCall='调用成功';
            if(samsung){
              lastTestTag=tag;
              const unknown='本机已请求显示提醒，浏览器无法查询通知列表。以系统通知栏为准。';
              if(typeof reg.getNotifications!=='function')return unknown;
              let listed;
              try{listed=await reg.getNotifications();}catch{return unknown;}
              if(version!==generation)return '';
              for(const item of listed)if(item.tag===previousTag)item.close?.();
              tagResult=listed.some(item=>item.tag===tag)?'已找到':'未找到';
              if(tagResult==='未找到')return '浏览器没有查到本次测试通知。';
              return '本机测试：三星浏览器的列表中已有本次提醒。请下拉查看通知栏。';
            }
            if(typeof reg.getNotifications==='function'){
              const listed=await reg.getNotifications({tag});
              if(version!==generation)return '';
              tagResult=listed.some(item=>item.tag===tag)?'已找到':'未找到';
              if(tagResult==='未找到')return '浏览器没有查到这条测试通知。';
            }
            return '浏览器已处理请求。请下拉查看通知栏；若只有通知条目而没有弹窗，请检查弹出通知设置。';
          };
          const timeout=new Promise(resolve=>{
            timer=setTimeout(()=>resolve('浏览器未及时返回测试结果。请先查看通知栏，再重试。'),8000);
          });
          const message=await Promise.race([result(),timeout]);
          if(version===generation)localResult=message;
        }catch(e){
          if(version===generation){if(displayCall==='等待返回')displayCall='未完成';localResult=Notification.permission!=='granted'||e.name==='NotAllowedError'?permissionHint:'浏览器未能完成测试。';}
        }finally{
          clearTimeout(timer);
          if(version===generation){displayTestPending=false;render();}
        }
      };
      const local=document.createElement('p');
      local.setAttribute('role','status');local.textContent='本机显示：'+(localResult||'尚未测试。');
      const probe=document.createElement('button');
      probe.type='button';probe.className='ghost';probe.textContent='只给这台手机发测试';
      probe.disabled=registrationChecking||remotePending||pending;probe.onclick=startTest;
      const remote=document.createElement('p');
      remote.setAttribute('role','status');remote.textContent=(testId?'测试编号 '+testId.slice(0,8)+' · ':'')+(remoteResult||'');
      const details=document.createElement('details'),summary=document.createElement('summary'),info=document.createElement('p');
      summary.textContent='诊断详情';
      const clean=value=>value?String(value).split(/[?#]/)[0]:'未知';
      info.textContent='本机测试版本 phone5 · 订单通知服务 '+backendVersion+' · 脚本 '+clean(registration?.active?.scriptURL)+' · 范围 '+clean(registration?.scope)+
        ' · 显示接口 '+displayCall+' · 本次标签 '+tagResult+' · 订阅公钥 '+keyCheck+(testId?' · 完整测试编号 '+testId:'');
      details.append(summary,info);card.append(check,local,probe,remote,details);
      this.append(card);
    }
  }
  customElements.define('ccx-phone-settings',Settings);
  window.ccxPhone={
    noticeAccess,
    async finalized(orderId,mutationId){
      if(!endpoint||!current||!orderId||!mutationId)return;
      try{await api('/finalized',{orderId,mutationId});}
      catch{/* The scheduled worker independently picks up this revision. */}
    },
    async session(url,account,signedOut=false){
      const version=++generation;
      if(current)previousAccount=current;
      clearTimeout(pollTimer);registrationChecking=!!(url&&account&&supported());confirmed=false;keyCheck='无法核对';localResult='';displayCall='未测试';tagResult='未查询';
      testId=account?localStorage.getItem(lastTestKey(account.uid))||'':'';remoteResult='';remotePending=false;
      current=account;endpoint=url;enabled=false;registration=null;publicKey=null;note='';pending=false;displayTestPending=false;backendVersion='待核对';render();
      if(!url||!supported())return;
      if(account)fetch(url+'/order-notice/version',{cache:'no-store',signal:globalThis.AbortSignal?.timeout?.(4000)})
        .then(r=>r.ok?r.json():null).then(data=>{
          if(version===generation && /^order[0-9]+$/.test(data?.version)){backendVersion=data.version;render();}
        }).catch(()=>{});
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
      if(testId)readTest(testId,version,4);
      try{
        await navigator.serviceWorker.register('./phone-service.js');
        const reg=await navigator.serviceWorker.ready;
        if(version!==generation)return;
        registration=reg;registrationChecking=false;render();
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
          if(pendingRelease(account.uid)){
            // Complete an interrupted local revocation before enabling this endpoint again.
            if(local){await revoke(local,account);local=null;}
            await finishRelease(account);
            if(localStorage.getItem(ownerKey)===account.uid)localStorage.removeItem(ownerKey);
          }
          return local;
        });
        if(version!==generation)return;
        const {key}=await api('/key',{},account);
        if(version!==generation)return;
        publicKey=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));enabled=!!sub;
        keyCheck=compareKey(sub);
        if(!sub&&Notification.permission!=='denied'&&localStorage.getItem(ownerKey)===account.uid&&!pendingRelease(account.uid)){
          note='本机订阅已失效，请重新开启本机通知。';
        }else if(sub && keyCheck==='不一致'){note='未确认。订阅公钥不一致，请重新登记本机通知。';}
        else if(sub && Notification.permission==='granted'){
          try{await serialize(async()=>{if(version!==generation||Notification.permission!=='granted')return;
            if(localStorage.getItem(ownerKey)!==account.uid||pendingRelease(account.uid))return;
            await api('/subscribe',sub,account);if(version===generation)confirmed=true;});}
          catch(e){if(version===generation)note='未确认。'+(e.status?'HTTP '+e.status+'。':'')+'可重新登记本机通知。';}
        }
      }catch{if(version===generation){registrationChecking=false;note='未确认。通知服务暂时连不上，重新打开网页可重试。';}}
      if(version===generation){render();if(confirmed)signalAccess();}
    },
    async detach(){
      if(!endpoint || !supported())return;
      const account=current;
      retired=++generation;
      await serialize(async()=>{
        const reg=await navigator.serviceWorker.getRegistration('./');
        const sub=await reg?.pushManager?.getSubscription();
        if(sub)await revoke(sub,account?.uid===localStorage.getItem(ownerKey)?account:null);
        localStorage.removeItem(ownerKey);
      });
    }
  };
})();
