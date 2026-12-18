'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
function entry(role,url='https://example.test/ordering/'){
 const {h,copies}=client(role);function navigate(path){const u=new URL(path,url);h.ctx.location.href=u.href;h.ctx.location.search=u.search;}
 navigate(url);h.window.history.replaceState=(_,__,path)=>navigate(path);h.ctx.apiReads=[];
 h.run('('+require('./order-audit/business-days.cjs').toString()+')()');return {h,copies};
}
const settle=()=>new Promise(r=>setImmediate(r));
const start=async(h,day='sun',businessDay=day==='sun'?'2026-12-06':'2026-12-07')=>{h.ctx.businessDay=businessDay;h.run('remote='+day+';bizDay=businessDay');await h.run('openSharedSession(sessionEpoch)');await settle();};
for(const role of ['owner','editor']){
 for(const ending of ['', '?order=count-entry-06','?order=count-nonexistent'])test(role+' every incoming shop URL opens only the current Monday order '+ending,async()=>{
  const {h,copies}=entry(role,'https://example.test/ordering/'+ending);await start(h,'mon');assert.equal(h.run('order.date'),'2026-12-07');assert.equal(h.ctx.location.search,'');
  assert.deepEqual(h.ctx.apiReads,['count-entry-07']);await h.run("supplierExport('drinks')");assert.deepEqual(copies,['12/7 천천향 주문\n코카콜라 5박스']);
 });
 test(role+' Sunday success, new Monday draft blocks export, Monday final sends only Monday',async()=>{
  const {h,copies}=entry(role);await start(h);await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/12\/6.*\n코카콜라 2박스$/);
  h.run("bizDay='2026-12-07';clockAnchor.ms+=86400000;globalThis.draftMon=C.clone(mon.head);draftMon.stage='draft';draftMon.revision=4;draftMon.draft.status='draft';remote=mon;arrival(draftMon)");await settle();
  assert.equal(h.run('order'),null);assert.equal(h.run('draft.date'),'2026-12-07');await assert.rejects(h.run("supplierExport('drinks')"),/定稿/);
  h.run('arrival(mon.head)');await settle();await h.run("supplierExport('drinks')");assert.equal(copies.at(-1),'12/7 천천향 주문\n코카콜라 5박스');assert.equal(h.ctx.location.search,'');
 });
 test(role+' latest is yesterday: readable with truthful date, zero clipboard, preview and share',async()=>{
  const {h,copies}=entry(role);let shared=0;h.ctx.navigator.share=async()=>shared++;await start(h,'sun','2026-12-07');
  assert.equal(h.run('order.date'),'2026-12-06');assert.match(h.run('finalizedSupplierNote()'),/12月7日（周一）.*12月6日（周日）/);
  await assert.rejects(h.run("supplierExport('drinks')"),/不是当天/);await assert.rejects(h.run("supplierExport('drinks',true)"),/不是当天/);assert.throws(()=>h.run("supplierPreview('drinks')"),/不是当天/);assert.deepEqual(copies,[]);assert.equal(shared,0);
 });
 test(role+' a history entry is read-only and returning to the app selects current without rewriting history',async()=>{
  const {h,copies}=entry(role);await start(h,'mon');await h.run('openOrder(sun.order.id)');assert.equal(h.run('order.date'),'2026-12-06');assert.equal(h.ctx.location.search,'');
  assert.match(h.run('pinnedStatusHtml()'),/历史订单.*12-06.*当前共同单.*12-07/);
  await assert.rejects(h.run("supplierExport('drinks')"),/当前共同单/);await assert.rejects(h.run("changeOrderStage('pending')"),/历史/);assert.deepEqual(copies,[]);
  await h.run('wakeNeeded=true;recheckOnReturn()');await settle();assert.equal(h.run('order.date'),'2026-12-07');
 });
 test(role+' waking online and verification failure/offline never release old text',async()=>{
  const {h,copies}=entry(role);await start(h);h.run("bizDay='2026-12-07';globalThis.nread=0;peerApi.read=()=>{nread++;return new Promise(r=>globalThis.replyHead=r);};wakeNeeded=true;");
  const w=h.run('recheckOnReturn()');h.run('wakeNeeded=true;recheckOnReturn()');assert.equal(h.run('nread'),1);
  await assert.rejects(h.run("supplierExport('drinks')"));assert.deepEqual(copies,[]);h.run('replyHead(mon.head)');await w;await settle();
  h.run("peerApi.read=async()=>{throw Error('network unavailable')};wakeNeeded=true");await h.run('recheckOnReturn()');await assert.rejects(h.run("supplierExport('drinks')"),/未能核对/);
  h.ctx.navigator.onLine=false;await assert.rejects(h.run("supplierExport('drinks',true)"),/离线/);
  h.ctx.navigator.onLine=true;await h.run("peerApi.read=async()=>mon.head;recheckOnReturn()");await h.run("supplierExport('drinks')");assert.equal(copies.at(-1),'12/7 천천향 주문\n코카콜라 5박스');
 });
 test(role+' all four supplier categories hand off immediately without a server or clock read',async()=>{
  const {h,copies}=entry(role);await start(h);let shares=[];h.ctx.navigator.share=async p=>{shares.push(p.text);};
  h.run("globalThis.readAttempts=0;for(const target of [peerApi,api])target.read=()=>{readAttempts++;throw Error('unexpected read');};fetch=()=>{readAttempts++;throw Error('unexpected clock request');};");
  for(const cat of ['kr','cn','other','drinks']){
   h.ctx.cat=cat;const expected=h.run('blockText(cat)');
   const basic=h.run('supplierExport(cat)');assert.equal(copies.at(-1),expected);await basic;
   const share=h.run('supplierExport(cat,true)');assert.equal(shares.at(-1),expected);await share;
   h.run('supplierPreview(cat)');const prepared=h.run('deliverPrepared(false)');assert.equal(copies.at(-1),expected);await prepared;
   await h.run('deliverPrepared(true)');assert.equal(shares.at(-1),expected);
  }
  assert.equal(copies.length,8);assert.equal(shares.length,8);assert.equal(h.run('readAttempts'),0);
 });
 for(const change of ['newer order','reopened','same order amended','offline','midnight','category'])test(role+' already-open supplier preview respects '+change+' before handoff',async()=>{
  const {h,copies}=entry(role);await start(h);h.run("supplierPreview('drinks')");
  const changes={'newer order':'arrival(mon.head)','reopened':"arrival({...sun.head,stage:'draft',revision:9})",'same order amended':"arrival({...sun.head,revision:9,mutationId:'new'})",'offline':'navigator.onLine=false','midnight':'clockAnchor.ms+=86400000','category':"orderCat='cn'"};
  h.run(changes[change]);await assert.rejects(h.run('deliverPrepared(false)'));assert.deepEqual(copies,[]);
 });
 test(role+' historical unfinished orders cannot change a unit, quantity or stock',async()=>{
  const {h}=entry(role);await start(h,'mon');h.run("sun.order.orderStage='pending'");await h.run('openOrder(sun.order.id)');
  const before=h.run('exportSignature()');assert.throws(()=>h.run("selectUnit('cn:45','qty','봉')"),/历史/);assert.throws(()=>h.run("applyQty('other:20','10')"),/历史/);assert.equal(h.run('exportSignature()'),before);
 });
}
test('Korea date comes from an uncached response, ignores a mis-set phone date, and excludes the midnight uncertainty window',async()=>{
 const {h,copies}=entry('owner');await start(h,'mon');
 h.run("today=()=> '1999-01-01';globalThis.clockURL='';globalThis.fetch=async(u,o)=>{clockURL=u;if(o.cache!=='no-store'||o.method!=='HEAD')throw Error('unexpected clock request');return {ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 14:59:59 GMT':'0'}};};");
 await h.run('syncShopClock(true)');assert.equal(h.run('verifiedDay()'),'');assert.match(h.run('clockURL'),/firebase-config\.json\?clock=/);
 await assert.rejects(h.run("supplierExport('drinks')"),/核对韩国日期/);assert.equal(copies.length,0);
 h.run("fetch=async()=>({ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 14:45:00 GMT':'0'}})");
 await h.run('syncShopClock(true)');assert.equal(h.run('verifiedDay()'),'2026-12-07');await h.run("supplierExport('drinks')");assert.equal(copies.length,1);
});
for(const [date,age] of [[null,'0'],['bad date','0'],['Mon, 07 Dec 2026 11:00:00 GMT','3600']]){
 test('a missing, malformed or stale HTTP clock cannot enable supplier text '+date+'/'+age,async()=>{
  const {h,copies}=entry('editor');await start(h,'mon');h.ctx.clockHeaders={Date:date,Age:age};
  h.run('fetch=async()=>({ok:true,headers:{get:k=>clockHeaders[k]}})');await h.run('syncShopClock(true)');
  assert.equal(h.run('verifiedDay()'),'');await assert.rejects(h.run("supplierExport('drinks')"),/无法核实/);assert.deepEqual(copies,[]);
 });
}
test('a failed share invokes no clipboard fallback after the known order changes',async()=>{
 const {h,copies}=entry('owner');await start(h);let rejectShare;
 h.ctx.navigator.share=()=>new Promise((_,reject)=>{rejectShare=reject;});
 const operation=h.run("supplierExport('drinks',true)");assert.equal(typeof rejectShare,'function');
 h.run('arrival(mon.head)');rejectShare(Error('share unavailable'));await assert.rejects(operation);assert.deepEqual(copies,[]);
});
test('normal, old catalog and staff backup URLs discard day-specific parameters and point at the operational entry',()=>{
 const fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'..');
 const paths=['index.html','old-website-backup-2026-10-19.html','archive/2026-10-19-before-inventory-filter-update.html','backups/20261019-before-simple-count/index.html',...fs.readdirSync(path.join(root,'backups')).filter(n=>n.endsWith('.html')).map(n=>'backups/'+n)];
 for(const f of paths){const html=fs.readFileSync(path.join(root,f),'utf8'),href=html.match(/location\.replace\(new URL\("([^"]+)"/)?.[1];assert.ok(href,f);assert.equal(new URL(href,'https://site.test/shop/'+f+'?order=old').href,'https://site.test/shop/ordering/');assert.doesNotMatch(html,/<script\s+src=|data-act="copy"/);}
 for(const f of ['redesign-preview','cloud-test'])assert.match(fs.readFileSync(path.join(root,f,'index.html'),'utf8'),/location\.replace\(new URL\('\.\.\/ordering\//);
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'ordering/manifest.webmanifest'),'utf8'));assert.equal(manifest.start_url,'./');
});

test('a failed live listener closes an open preview and retry reconnects before releasing it',async()=>{
 const {h,copies}=entry('editor');await start(h);h.run("globalThis.subs=0;peerApi.watch=(ok,bad)=>{subs++;globalThis.failWatch=bad;return ()=>{};};peerSubscribe(sessionEpoch);supplierPreview('drinks');failWatch(Error('lost listener'))");
 await assert.rejects(h.run('deliverPrepared(false)'),/未能核对/);assert.deepEqual(copies,[]);
 await h.run('recheckOnReturn()');await settle();assert.equal(h.run('subs'),2);await h.run("supplierExport('drinks')");assert.equal(copies.length,1);
});
test('a temporarily unreadable finalized order recovers through a foreground refresh of the same revision',async()=>{
 const {h}=entry('owner');await start(h);h.run("remote=mon;bizDay='2026-12-07';api.read=async()=>{throw Error('detail temporarily unavailable');};arrival(mon.head)");await settle();
 await assert.rejects(h.run("supplierExport('drinks')"));h.run('api.read=async()=>C.clone(mon.order);wakeNeeded=true');await h.run('recheckOnReturn()');await settle();
 assert.equal(h.run('order.date'),'2026-12-07');await h.run("supplierExport('drinks')");
});
test('Wi-Fi stays connected but Firebase serves only its cache; the same server version can unlock again',async()=>{
 const {h,copies}=entry('editor');await start(h);h.run("peerApi.watch=(ok,bad,cache)=>{globalThis.server=ok;globalThis.cache=cache;return ()=>{};};peerSubscribe(sessionEpoch);supplierPreview('drinks');cache()");
 assert.equal(h.ctx.navigator.onLine,true);await assert.rejects(h.run("deliverPrepared(false)"),/缓存/);assert.deepEqual(copies,[]);
 h.run('server(sun.head)');await h.run("supplierExport('drinks')");assert.equal(copies.length,1);
});
test('two different finalized orders share a business date: an older detail arriving late never restores old text',async()=>{
 const {h,copies}=entry('owner');await start(h,'sun');h.run("globalThis.late=null;api.read=id=>id===sun.order.id?new Promise(resolve=>globalThis.late=resolve):Promise.resolve(C.clone(mon.order));mon.head.date=mon.order.date=mon.head.draft.date=sun.order.date;");
 const pending=h.run('openOrder(sun.order.id,true)');h.run('arrival(mon.head)');await settle();
 await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/5박스$/);
 h.run('late(sun.order)');await pending;await h.run("supplierExport('drinks')");assert.match(copies.at(-1),/5박스$/);assert.equal(h.run('order.id'),'count-entry-07');
});

test('a stalled Pages clock still permits first-tap copy after an authenticated Firestore read',async()=>{
 const {h,copies}=entry('owner');await start(h,'mon');
 h.run(`db={app:{options:{projectId:'demo-clock'}}};user={uid:'fixture',getIdToken:async()=>'test-only'};
 fetch=async(url,options)=>{
  if(options.method==='HEAD')return new Promise(()=>{});
  if(!url.endsWith('/documents:batchGet')||options.headers.Authorization!=='Bearer test-only')throw Error('invalid fixture request');
  const name=JSON.parse(options.body).documents[0];
  return {ok:true,json:async()=>[{found:{name,fields:{active:{booleanValue:true}}},readTime:'2026-12-07T08:00:00Z'}]};
 };`);
 assert.equal(await h.run('syncShopClock(true)'),'2026-12-07');
 await h.run("supplierExport('drinks')");assert.equal(copies.length,1);
});

for(const role of ['owner','editor']){
 test(role+' automatic retry restores copy after both clocks fail, without another tap',async()=>{
  const {h,copies}=entry(role);await start(h,'mon');
  h.run(`globalThis.clockRetry=null;globalThis.siteUp=false;const realTimer=setTimeout;
   setTimeout=(callback,ms)=>{if(ms===30000){clockRetry=callback;return 9000;}return realTimer(callback,ms);};
   fetch=async()=>{if(!siteUp)throw Error('offline');return {ok:true,headers:{get:k=>k==='Date'?'Mon, 07 Dec 2026 04:00:00 GMT':'0'}};};`);
  assert.equal(await h.run('syncShopClock(true)'),'');await assert.rejects(h.run("supplierExport('drinks')"),/无法核实/);
  assert.equal(h.run('typeof clockRetry'),'function');h.run('siteUp=true;clockRetry()');await settle();
  assert.equal(h.run('verifiedDay()'),'2026-12-07');await h.run("supplierExport('drinks')");assert.equal(copies.length,1);
 });
}
for(const damage of ['wrong member','missing member','bad time','inactive','server error']){
 test('Firestore clock rejects '+damage+' when Pages clock is unavailable',async()=>{
  const {h,copies}=entry('owner');await start(h,'mon');h.ctx.damage=damage;
  h.run(`db={app:{options:{projectId:'demo-clock'}}};user={uid:'fixture',getIdToken:async()=>'fixture'};
   fetch=async(url,options)=>{
    if(options.method==='HEAD')throw Error('unavailable');
    const name=JSON.parse(options.body).documents[0];const row={readTime:damage==='bad time'?'invalid':'2026-12-07T08:00:00Z'};
    if(damage!=='missing member')row.found={name:damage==='wrong member'?name+'x':name,fields:{active:{booleanValue:damage!=='inactive'}}};
    return {ok:damage!=='server error',json:async()=>[row]};
   };`);
  assert.equal(await h.run('syncShopClock(true)'),'');await assert.rejects(h.run("supplierExport('drinks')"),/无法核实/);assert.deepEqual(copies,[]);
 });
}

for(const [stamp,day,canCopy] of [
 ['2026-12-07T14:59:59.900Z','',false],
 ['2026-12-07T15:00:00.000Z','',false],
 ['2026-12-07T15:02:00.000Z','2026-12-08',true],
 ['2026-12-07T17:59:59.999Z','2026-12-08',false],
 ['2026-12-07T18:00:00.000Z','2026-12-08',false],
 ['2026-12-07T23:00:00.000Z','2026-12-08',false]
]){
 test('cold handset fallback with both authorities stalled at '+stamp,async()=>{
  const {h,copies}=entry('editor');await start(h,'mon');h.ctx.phoneTime=Date.parse(stamp);
  h.run(`clockAnchor=null;phoneClock=originalPhoneClock;const NativeDate=Date;
   Date=class extends NativeDate{static now(){return phoneTime;}};
   globalThis.performance={now:()=>100};fetch=()=>new Promise(()=>{});`);
  assert.equal(await h.run('syncShopClock(true)'),day);
  if(canCopy){const sent=h.run("supplierExport('drinks')");assert.equal(copies.length,1);await sent;}
  else{await assert.rejects(h.run("supplierExport('drinks')"));assert.deepEqual(copies,[]);}
 });
}
for(const instant of ['2026-12-07T17:59:59.999Z','2026-12-07T18:00:00.000Z']){
 for(const offset of [-7,-2,0,3,9]){
  test('server calibration at '+instant+' handset offset '+offset,async()=>{
   const {h,copies}=entry('editor');await start(h,'mon');
   h.ctx.serverStamp=instant;h.ctx.phoneTime=Date.parse(instant)+1000*offset;
   h.run(`clockAnchor=null;globalThis.performance={now:()=>100};phoneClock=async()=>({ms:phoneTime,slack:0});
    db={app:{options:{projectId:'demo-clock'}}};user={uid:'fixture',getIdToken:async()=>'fixture'};
    fetch=(url,opts)=>opts.method==='HEAD'?new Promise(()=>{}):new Promise(resolve=>{globalThis.finishClock=()=>resolve({ok:true,json:async()=>[{found:{name:JSON.parse(opts.body).documents[0],fields:{active:{booleanValue:true}}},readTime:serverStamp}]});});`);
   await h.run('syncShopClock(true)');await assert.rejects(h.run("supplierExport('drinks')"));
   h.run('finishClock()');await settle();assert.equal(h.run('clockAnchor.source'),'server');
   h.run("fetch=()=>{throw Error('unexpected network on clipboard click');}");
   if(instant.includes('17:59:59')){const sent=h.run("supplierExport('drinks')");assert.equal(copies.length,1);await sent;}
   else{await assert.rejects(h.run("supplierExport('drinks')"),/不是当天/);assert.equal(copies.length,0);}
  });
 }
}
for(const role of ['owner','editor']){
 test(role+' overnight grace closes existing supplier preview at 03:00 and immediately on the next draft',async()=>{
  const {h,copies}=entry(role);await start(h,'mon');
  h.run("clockAnchor={epoch:sessionEpoch,ms:Date.parse('2026-12-07T17:59:59Z'),tick:clockTick(),slack:0};supplierPreview('drinks')");
  await h.run('deliverPrepared(false)');assert.match(copies[0],/^12\/7 /);
  h.run("supplierPreview('drinks');clockAnchor.ms+=1000");
  await assert.rejects(h.run('deliverPrepared(false)'),/当天|发送|重新/);
  assert.throws(()=>h.run("supplierPreview('drinks')"));assert.equal(copies.length,1);
  h.run("clockAnchor.ms-=30000;supplierPreview('drinks');const replacement=C.clone(mon.head);replacement.localId=replacement.orderId='count-new-night';replacement.stage='draft';replacement.revision++;replacement.draft.status='draft';arrival(replacement)");
  await assert.rejects(h.run('deliverPrepared(false)'));await assert.rejects(h.run("supplierExport('drinks',true)"));assert.equal(copies.length,1);
 });
}
test('overnight year transition admits only the immediately previous date and the current date',async()=>{
 const {h}=entry('editor');await start(h,'mon');
 h.run("clockAnchor={epoch:sessionEpoch,ms:Date.parse('2026-12-31T17:59:00Z'),tick:clockTick(),slack:0}");
 assert.equal(h.run('verifiedDay(overnightGrace)'),'2026-12-31');
 assert.equal(h.run('verifiedDay()'),'2027-01-01');
 assert.match(h.run('dispatchBlock()'),/不能|仅在/);
});
test('logout keeps unsaved amendments and requires a deliberate save or discard',async()=>{
 const {h}=entry('editor');await start(h,'mon');h.run("globalThis.exits=0;signOut=async()=>{exits++};peerSave=async()=>{};peerApi.amend=async()=>{throw Error('模拟断网')};draft=C.clone(peerBase.draft);setAmendment('other:20','7',order.units['other:20'])");
 await h.run("leaveAccount('logout')");assert.equal(h.run('exits'),0);assert.match(h.run('logoutControls()'),/保存后退出/);
 h.ctx.confirm=()=>false;await h.run("leaveAccount('logout-discard')");assert.equal(h.run('amendLocked()'),true);
 await assert.rejects(h.run("leaveAccount('logout-save')"),/尚未保存/);assert.equal(h.run('exits'),0);assert.equal(h.run('amendLocked()'),true);
 h.ctx.confirm=()=>true;await h.run("leaveAccount('logout-discard')");assert.equal(h.run('exits'),1);
});

test('save on logout requests the committed amendment before detaching the phone',async()=>{
 const {h}=entry('editor');await start(h,'mon');
 h.run(`globalThis.steps=[];signOut=async()=>steps.push('logout');peerSave=async()=>{};
  window.ccxPhone={finalized:(id,m)=>steps.push('notice '+id+'/'+m),detach:async()=>steps.push('detach')};
  peerApi.amend=async(id,changes,token)=>{steps.push('save '+id+'/'+token);return {...peerLatest,mutationId:token}};
  draft=C.clone(peerBase.draft);setAmendment('other:20','7',order.units['other:20']);`);
 await h.run("leaveAccount('logout')");assert.equal(h.ctx.steps.length,0);
 await h.run("leaveAccount('logout-save')");
 const [save,notice,...exit]=h.ctx.steps;
 assert.match(save,/^save count-entry-07\/.+/);
 assert.equal(notice,save.replace('save ','notice '));assert.deepEqual(exit,['detach','logout']);
});

// The live shared UI always uses peerNewBlank, not the obsolete local restart.
// Verify its actual candidate date and commit gate with a false handset date.
for(const role of ['owner','editor']){
 test(role+' new shared blank uses checked Seoul date, not false handset calendar',async()=>{
  const {h}=entry(role);
  h.run('('+require('./order-audit/business-days.cjs').toString()+')("16","17")');
  await start(h,'mon','2026-12-17');
  h.ctx.confirm=()=>true;
  h.run(`today=()=> '1999-01-01';
   peerApi.newBlank=async(next,base,check)=>{
    globalThis.testOpeningDate=next.date;check(next.date);
    throw Error('synthetic stop before any write');
   };`);
  await assert.rejects(h.run('peerNewBlank()'),/synthetic stop before any write/);
  assert.equal(h.run('testOpeningDate'),'2026-12-17');
  assert.equal(h.run('order.date'),'2026-12-17');
 });
}
