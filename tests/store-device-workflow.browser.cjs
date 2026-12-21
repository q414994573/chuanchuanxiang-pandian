'use strict';
// Touch and lifecycle regression for the store. Only the viewport, OS signals,
// local fixture orders, and external IO are simulated. The actual application
// owns all rendering, editing, rechecks, read receipts and export decisions.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {profiles,contextOptions,launchDeviceBrowser,setDisplayMode}=require('./store-devices.cjs');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const devices=profiles.filter(p=>p.engine===engine);
const output=process.env.CCX_BROWSER_OUTPUT||path.join('/tmp/ccx-store-workflow',engine);
// Three synthetic solid-colour WebPs. No staff images are needed in CI.
const avatars={
 dawei:'data:image/webp;base64,UklGRiQAAABXRUJQVlA4TBcAAAAvd8AdAAfQs0Y2ov9hABLC//9KRP9TgwA=',
 yu:'data:image/webp;base64,UklGRiQAAABXRUJQVlA4TBcAAAAvd8AdAAfQyP4XsP9hABLC//9KRP9TgwA=',
 boss:'data:image/webp;base64,UklGRiQAAABXRUJQVlA4TBcAAAAvd8AdAAfQ3h51sf9hABLC//9KRP9TgwA='
};
const names={dawei:'大伟',yu:'于姐',boss:'老板娘'};
const fixture=path.join(__dirname,'mobile-layout.browser.cjs');
const prelude=fs.readFileSync(fixture,'utf8').split('const report={baseline,')[0]
 .replace('localStorage.clear();','shopEpoch=null;localStorage.removeItem(KEY);')
 .replace(' state(){return {draftValues:',`
 draftRows(){return C.clone(draft.items);},
 storeDraft(reader,full=false){
  this.setup(reader==='dawei'?'owner':'editor','draft');
  member.active=true;
  draft=Core().create(source,koreaDay(Date.now()),'count-browser-fixture');
  draft.scope=['kr'];draft.seen={};screen='count';field='qty';
  if(full){
   draft.scope=['kr','cn','other','drinks'];
   draft.items['cn:45'].unit='봉';draft.items['other:11'].unit='세트';
   for(const p of draft.catalog)Core().edit(draft,p.id,'quantity','1');
   peerApi.amend=async()=>{throw Error('unexpected amendment');};
   shopEpoch=sessionEpoch;
   clockAnchor={ms:Date.now(),source:'server',wall:Date.now(),tick:clockTick(),slack:0,epoch:sessionEpoch};
  }
  peerLatest=peerBase={...peerBase,date:draft.date,draft:C.clone(draft)};
  saveLocalEnvelope();render();window.scrollTo(0,0);
 },
 storeOrder(reader,version=4,expired=false,orderOnly=false,pictures){
  this.setup(reader==='dawei'?'owner':'editor','finalized');
  const names={dawei:'大伟',yu:'于姐',boss:'老板娘'};
  this.pictureRequests=0;
  api.readAvatars=async()=>{
   this.pictureRequests++;
   if(!pictures){this.pictureFailure=true;throw Error('fixture avatar service unavailable');}
   return pictures;
  };
  user={uid:'fixture-'+reader};member.active=true;member.name=names[reader];
  const archive=orderOnly==='archive';
  const now=Date.now(),day=expired?'2025-08-15':koreaDay(now),key=archive?'count-archive-fixture':expired?'count-expired-fixture':
   orderOnly==='banner'?'count-banner-fixture':orderOnly?'count-reading-fixture':order.id;
  draft.date=order.date=day;draft.id=order.id=key;
  shopEpoch=sessionEpoch;clockAnchor={ms:now,source:'server',wall:now,tick:clockTick(),slack:0,epoch:sessionEpoch};
  syncShopClock=async()=>koreaDay(now);
  draft.scope=['kr','cn','other','drinks'];
  const author=reader==='dawei'?'yu':'dawei',versions=[];
  const third=Object.keys(names).find(id=>id!==author&&id!==reader);
  const changes=[[],[['cn:73',2000]],[['kr:67',0]],[['kr:49',1000],['cn:71',5000]],[['kr:48',3000]]];
  const quantities={...order.quantities,'cn:73':0,'kr:49':0,'cn:71':8000,'kr:68':2000};
  const base=Number(localStorage.getItem('fixture-clock'))||now;
  localStorage.setItem('fixture-clock',String(base));
  // Two saves by the viewer just before midnight, followed by two peer edits.
  // Keep this order's clock separate from the current order and any retries.
  const end=expired?Date.parse(day+'T23:59:00+09:00'):base;
  for(let i=1;i<=version;i++){
   const actor=(i===1&&(!orderOnly||archive))||(expired&&i===2)?reader:i===3?third:author;
   for(const [product,quantity] of changes[i-1])quantities[product]=quantity;
   for(const [id,value] of Object.entries(quantities)){
    draft.items[id].quantity=value?String(value/1000):'';
    draft.items[id].decision=value?'order':'skip';
   }
   versions.unshift({...C.clone(order),quantities:{...quantities},revision:i,mutationId:'fixture-v'+i,
    updatedBy:'fixture-'+actor,updatedByName:names[actor],updatedAt:new Date(end-(6-i)*60000).toISOString(),
    snapshot:JSON.stringify(draft)});
  }
  const latest=versions[0];
  peerLatest=peerBase={...peerBase,orderId:key,localId:key,revision:version+(orderOnly?5:10),date:day,mutationId:latest.mutationId,
   updatedAt:latest.updatedAt,body:latest.snapshot,draft:C.clone(draft)};
  // A local-only server fixture. Never borrow the current viewer or order
  // from mutable globals when a previous request completes.
  const receipts='fixture-receipts:'+key,uid=user.uid,name=member.name;
  const rows=()=>JSON.parse(localStorage.getItem(receipts)||'[]');
  let receive;
  this.writes=[];
  this.markAs=async (who,mutationId,readAt=Date.now())=>{
   const list=rows(),other='fixture-'+who;
   if(!list.some(e=>e.uid===other&&e.mutationId===mutationId)){
    list.push({uid:other,name:names[who],mutationId,readAt});
    localStorage.setItem(receipts,JSON.stringify(list));
   }
   receive?.(list);
  };
  const write=this.markAs;
  api.watchReads=(id,callback,error)=>{
   if(id!==key)throw Error('wrong order for read listener');
   receive=callback;
   const deliver=()=>{if(receive===callback)callback(rows());};
   if(archive){
    this.finishSnapshot=deliver;
    this.failWatch=error;
   }else queueMicrotask(deliver);
   return ()=>{if(receive===callback)receive=null;};
  };
  api.markRead=async(id,mutationId)=>{
   const saved=versions.find(v=>v.mutationId===mutationId);
   if(id!==key||!saved||saved.updatedBy===uid||name!==names[reader]){
    this.writes.push('INVALID:'+mutationId);throw Error('invalid read receipt');
   }
   this.writes.push(mutationId);
   await write(reader,mutationId);
  };
  this.reads=0;
  peerApi.read=()=>{this.reads++;return new Promise(resolve=>{this.resume=()=>resolve(C.clone(peerBase));});};
  this.allowChanges=()=>{peerApi.amend=async()=>{throw Error('unexpected amendment');};render();};
  this.pushFifth=(switchUnit=false)=>{
   if(version!==4||order.revision!==4)throw Error('v5 requires v4');
   const next=C.clone(order),nextDraft=C.clone(draft);
   next.revision=5;next.mutationId='fixture-v5';next.updatedAt=new Date(base-60000).toISOString();
   const target=switchUnit?'cn:45':'kr:48';
   next.quantities[target]=3000;nextDraft.items[target].quantity='3';
   if(switchUnit)next.units[target]=nextDraft.items[target].unit='박스';
   next.snapshot=JSON.stringify(nextDraft);
   versions.unshift(next);
   api.read=async()=>C.clone(next);api.history=async()=>C.clone(versions);
   // Use the real finalized-head listener, detail read and revision-history read.
   peerReceive({...peerBase,revision:peerBase.revision+1,mutationId:next.mutationId,updatedBy:next.updatedBy,
    updatedByName:next.updatedByName,updatedAt:next.updatedAt,body:next.snapshot,draft:nextDraft});
  };
  acceptOrder(C.clone(latest),true);history=versions;
  if(archive){
   peerViewing=false;
   peerLatest={...peerLatest,orderId:'a-different-current-order'};
   this.moveClock=offset=>{clockAnchor.ms=now+offset;orderThread.resume();};
  }
  render();window.scrollTo(0,0);
 },
 restrictedStorage(){
  const saved=Object.getOwnPropertyDescriptor(window,'localStorage');
  orderThread.reset();
  try{
   Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Disabled','SecurityError');}});
   render();
  }finally{
   if(saved)Object.defineProperty(window,'localStorage',saved);else delete window.localStorage;
  }
 },
 slipClock(){
  // The phone was fast while copying and sharing this order. Its clock is
  // accurate again for the next order. Keep the real shared-head numbers.
  const keys=Object.keys(localStorage).filter(k=>k.startsWith(KEY+Entry.dispatch.keyPrefix));
  return keys.map(k=>{
   const slip=JSON.parse(localStorage.getItem(k));
   slip.at=Date.now()+3600000;
   localStorage.setItem(k,JSON.stringify(slip));
   return [slip.id,slip.headRevision,slip.route];
  }).sort();
 },
 state(){return {draftValues:`);
assert.ok(prelude.includes('storeOrder(reader,version=4,expired=false,orderOnly=false,pictures)'));
const {html}=Function('require','__dirname','__filename','process',prelude+'\nreturn {html};')(require,__dirname,fixture,process);
const origin='https://store-phones.invalid/ordering/';
const report={engine,passed:[],errors:[]};
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
// Playwright's portable touchscreen API taps only. Drive the real sheet
// listeners with one synthetic finger. Keep trusted taps for the controls.
async function pull(target,{dy=155,dx=0,cancel=false,reachesTop=false,release=1}={}){
 return target.evaluate(async(el,{dy,dx,cancel,reachesTop,release})=>{
  const box=el.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+Math.min(25,box.height/2);
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const send=(type,progress)=>{
   const point={identifier:9,target:el,clientX:x+dx*progress,clientY:y+dy*progress};
   const done=type==='touchend'||type==='touchcancel',options={bubbles:true,cancelable:true};
   const lists=t=>({touches:done?[]:[t],targetTouches:done?[]:[t],changedTouches:[t]});
   let event;
   try{event=new TouchEvent(type,{...options,...lists(new Touch(point))});}catch{}
   // Some WebKit builds expose touch handlers but no public Touch constructor.
   if(!event?.changedTouches?.length)event=Object.assign(new Event(type,options),lists(point));
   return !el.dispatchEvent(event);
  };
  send('touchstart',0);
  const claimed=send('touchmove',.3);
  if(reachesTop)el.scrollTop=0; // Native scrolling would consume the first move.
  await frame();
  const last=send('touchmove',1);
  await frame();
  if(release!==1){
   send('touchmove',(1+release)/2);await frame();
   send('touchmove',release);await frame();
  }
  send(cancel?'touchcancel':'touchend',release);
  return claimed||last;
 },{dy,dx,cancel,reachesTop,release});
}
async function size(page,width,height){
 await page.setViewportSize({width,height});await settle(page);
 const layout=await page.evaluate(()=>[document.documentElement.clientWidth,document.documentElement.scrollWidth,window.innerHeight]);
 assert.deepEqual(layout,[width,width,height],'document must fit the current viewport');
}
async function controls(page,selector,count){
 const buttons=await page.locator(selector).evaluateAll(nodes=>nodes.map(el=>{
  const r=el.getBoundingClientRect();
  return {label:el.textContent.trim(),fits:r.left>=-1&&r.right<=innerWidth+1&&r.width>=40&&r.height>=40&&el.scrollWidth<=el.clientWidth+1};
 }));
 assert.equal(buttons.length,count,selector);
 assert.ok(buttons.every(b=>b.fits),JSON.stringify(buttons));
}
async function exercise(browser,profile,standalone){
 const ctx=await browser.newContext({...contextOptions(profile),serviceWorkers:'block'});
 const {width,height,id}=profile,boss=id==='boss';
 const label=profile.model+' '+(standalone?'standalone':'tab');
 const ok=what=>{console.log('PASS',label,what);report.passed.push(label+' '+what);};
 try{
  await ctx.route('**/*',route=>{
   const req=route.request(),url=req.url();
   if(req.method()==='GET'&&url===origin)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(req.method()==='GET'&&url===origin+'assets/overlay-relief-aligned.png')return route.fulfill({path:path.join(__dirname,'../ordering/assets/overlay-relief-aligned.png')});
   report.errors.push('Unexpected request '+url);return route.abort();
  });
  await setDisplayMode(ctx,profile,standalone);
  const page=await ctx.newPage();page.setDefaultTimeout(6500);
  page.on('pageerror',e=>report.errors.push(label+' '+e.message));
  await page.goto(origin);
  const tap=selector=>page.locator(selector).tap();
  const setup=async (version=4,expired=false,orderOnly=false,pictures=avatars)=>{
   await page.evaluate(args=>window.__ccx.storeOrder(...args),[id,version,expired,orderOnly,pictures]);await settle(page);
  };
  const tab=cat=>tap('[data-act=ordercat][data-cat="'+cat+'"]');
  const ids=()=>page.locator('#rows .order').evaluateAll(rows=>rows.map(r=>r.dataset.id).sort());
  const state=()=>page.evaluate(()=>window.__ccx.state());
  const env=await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio,matchMedia('(display-mode: standalone)').matches]);
  assert.deepEqual(env,[profile.userAgent,width,height,profile.deviceScaleFactor,standalone]);
  // Linux WebKit can report zero maxTouchPoints even for a mobile context.
  // Verify a trusted Playwright tap on the actual control and its effect.
  if(boss)assert.ok(await page.evaluate(()=>navigator.maxTouchPoints>0));
  const open='[data-act=order-thread]',back='[data-act=thread-back]';
  const thread=page.locator('dialog.ccx-thread[open]');
  const message=v=>thread.locator('[data-message="fixture-v'+v+'"]');
  const peers=Object.keys(names).filter(who=>who!==id);
  const receipts=thread.locator('.thread-receipts');
  const receiptButton=async(v,status,digit='')=>{
   const b=message(v).locator('button.thread-count[data-receipt="fixture-v'+v+'"]');
   await b.waitFor();
   assert.equal(await b.getAttribute('data-state'),status);
   assert.equal((await b.textContent()).trim(),digit);
   assert.match(await b.getAttribute('aria-label'),/阅读|已读|回执/);
   assert.ok(await b.evaluate(el=>el.offsetWidth>=44&&el.offsetHeight>=44),'receipt hit area must be at least 44 x 44');
   if(digit)assert.equal(await b.locator('.thread-dot').count(),0);
   else{
    const dot=await b.locator('.thread-dot').evaluate(el=>{
     const style=getComputedStyle(el);
     return {size:[el.offsetWidth,el.offsetHeight],visible:style.visibility==='visible'&&Number(style.opacity)>0,
      hollow:['transparent','rgba(0, 0, 0, 0)'].includes(style.backgroundColor),
      outlined:parseFloat(style.borderTopWidth)>0&&style.borderTopStyle!=='none'};
    });
    assert.deepEqual(dot.size,[8,8]);assert.ok(dot.visible);
    assert.equal(dot.hollow,status==='incomplete');
    if(dot.hollow)assert.ok(dot.outlined,'a missing receipt must have a visible ring');
   }
   return b;
  };
  const checkReceiptRows=async(v,states)=>{
   await receipts.waitFor();
   assert.match(await receipts.innerText(),new RegExp('第\\s*'+v+'\\s*版'));
   const rows=await receipts.locator('p').evaluateAll(list=>list.map(p=>p.textContent.replace(/\s/g,'')));
   assert.deepEqual(rows.sort(),states.map((s,i)=>names[peers[i]]+s).sort());
  };
  const mark=(who,v,at)=>page.evaluate(([person,version,ms])=>__ccx.markAs(person,'fixture-v'+version,ms),[who,v,at]);
  const badge=page.locator(open+' .thread-unread');
  const close=async()=>{await thread.locator('.thread-close').tap();await thread.waitFor({state:'hidden'});};
  const unread=async n=>{
   await page.locator(open).waitFor();
   if(!n){await badge.waitFor({state:'hidden'});return;}
   await badge.waitFor();
   assert.equal((await badge.innerText()).trim(),String(n));
  };
  {
   // One short save, like the store's first-version screen. Use real taps
   // by screen coordinate so actionability checks cannot mask click-through.
   await setup(1);
   const original=await state();
   const count=message(1).locator('.thread-count');
   const full=message(1).locator('.thread-whole-link'),shade=thread.locator('.thread-shade');
   const rest=async el=>{
    await settle(page);
    await el.evaluate(node=>Promise.allSettled(node.getAnimations().map(a=>a.finished)));
   };
   const openReceipts=async()=>{
    await count.tap();await receipts.waitFor();await rest(receipts);
   };
   const onlyReceiptsClosed=async()=>{
    await receipts.waitFor({state:'hidden'});await settle(page);
    assert.ok(await thread.isVisible(),'one tap must not dismiss both layers');
    assert.ok(!await shade.isVisible());
    assert.ok(await full.evaluate(el=>!el.closest('[inert]')),'uncovered controls must work again');
   };
   await tap(open);await count.waitFor();await rest(thread);
   await receiptButton(1,'unread','2');
   const box=await thread.boundingBox();
   assert.ok(box.y>2,'there is a tappable strip outside the group');
   const outside=()=>page.touchscreen.tap(width/2,Math.floor(box.y/2));
   const link=await full.boundingBox();
   const overLink=()=>page.touchscreen.tap(link.x+link.width/2,link.y+link.height/2);
   await openReceipts();
   await checkReceiptRows(1,['未读','未读']);
   await receipts.locator('p').first().tap();
   assert.ok(await receipts.isVisible(),'tapping a reader must keep the panel open');
   const bottom=(await receipts.boundingBox()).y,card=await message(1).boundingBox();
   assert.ok(bottom>card.y+card.height+20);
   const blank=()=>page.touchscreen.tap(width/2,(bottom+card.y+card.height)/2);
   await blank();await onlyReceiptsClosed();
   await blank();assert.ok(await thread.isVisible(),'empty space inside the group belongs to the group');
   await openReceipts();
   assert.ok(await shade.isVisible());
   assert.ok(await shade.evaluate(el=>{
    const color=getComputedStyle(el).backgroundColor;
    const alpha=Number(color.match(/,\s*([\d.]+)\)$/)?.[1]);
    return color.startsWith('rgba(')&&alpha>=.15&&alpha<=.3;
   }),'receipt shade dims the underlying order');
   assert.ok(await receipts.evaluate(el=>el.contains(document.activeElement)));
   assert.ok(await full.evaluate(el=>!!el.closest('[inert]')),'covered order link must be out of reach');
   await overLink();await onlyReceiptsClosed();
   await overLink();await thread.waitFor({state:'hidden'});
   ok('the receipt shade protects blank space and the full-order link until a separate tap');
   await tap(open);await count.waitFor();await rest(thread);await openReceipts();
   await pull(shade,{cancel:true});await rest(receipts);
   assert.ok(await receipts.isVisible(),'an interrupted pull on the cover cannot close either layer');
   assert.ok(await pull(shade));await onlyReceiptsClosed();
   await openReceipts();
   await outside();await onlyReceiptsClosed();
   await outside();await thread.waitFor({state:'hidden'});await settle(page);
   const current=await state();
   assert.equal(current.screen,'order');assert.equal(current.orderCat,original.orderCat);
   assert.deepEqual(current.order,original.order);
   assert.deepEqual(await page.evaluate(()=>[__ccx.writes,__ccx.copied,__ccx.shared]),[[],[],[]]);
   assert.equal(await page.locator(back).count(),0);
   ok('outside the group, dismiss only the top layer per tap with no edits, exports or receipts');
   await page.reload();
  }
  {
   // Another order is current. Reopen a read-only order while the first
   // server snapshot is delayed, then resume with the detail panel open.
   await setup(1,false,'archive');
   await tap(open);await thread.locator('.thread-sync').waitFor();
   assert.match(await thread.locator('.thread-status').innerText(),/历史订单/);
   assert.equal(await thread.locator('[data-receipt]').count(),0);
   await page.evaluate(()=>__ccx.finishSnapshot());
   const b=await receiptButton(1,'unread','2');
   await mark(peers[0],1,Date.now()-60000);
   await b.tap();await receipts.waitFor();
   assert.match(await receipts.innerText(),/未读/);
   await page.evaluate(()=>__ccx.moveClock(8*3600000));
   assert.match(await receipts.innerText(),/未记录/);
   assert.doesNotMatch(await receipts.innerText(),/未读/);
   await receipts.locator('[data-dismiss]').tap();await receipts.waitFor({state:'hidden'});
   await receiptButton(1,'incomplete');
   await mark(peers[1],1,Date.now());
   const dot=await receiptButton(1,'read');
   await dot.tap({position:{x:39,y:21}});await receipts.waitFor();
   assert.equal(await receipts.locator('p').count(),2);
   await page.evaluate(()=>__ccx.failWatch(new Error('fixture offline')));
   assert.match(await receipts.innerText(),/同步中/);
   assert.equal(await thread.locator('[data-receipt]').count(),0);
   await page.evaluate(()=>{__ccx.moveClock(10*3600000);__ccx.finishSnapshot();});
   assert.equal(await receipts.locator('p').count(),2);
   assert.deepEqual(await page.evaluate(()=>__ccx.writes),[]);
   ok('archive waits for server reads, expires in the open panel and recovers after a lost listener');
   await page.reload();
  }
  // An expired message does not create an alert or pretend that someone
  // read it. An explicit visit still finds the original history.
  await setup(4,true,false,null);
  await unread(0);
  await tap(open);await message(4).waitFor();
  assert.equal(await thread.locator('[data-message]').count(),4);
  assert.equal(await thread.locator('.thread-msg:not(.mine) [data-receipt]').count(),0);
  const ring=await receiptButton(1,'incomplete');
  await ring.tap();await checkReceiptRows(1,['未记录','未记录']);
  const midnight=Date.parse('2025-08-16T00:00:00+09:00');
  await mark(peers[0],1,midnight-60000);
  await mark(peers[0],1,midnight+120000); // Another visit cannot move the first receipt.
  await mark(peers[0],2,midnight+180000);
  await mark(peers[1],2,midnight+360000);
  await checkReceiptRows(1,['已读23:59','未记录']);
  await receipts.locator('[data-dismiss]').tap();await receipts.waitFor({state:'hidden'});
  await receiptButton(1,'incomplete');
  const oldDot=await receiptButton(2,'read');
  await oldDot.tap();await checkReceiptRows(2,['已读08-1600:03','已读08-1600:06']);
  await receipts.locator('[data-dismiss]').tap();await receipts.waitFor({state:'hidden'});
  await unread(0);
  ok('expired saves distinguish a missing record from two recorded reads, with separate first times across Korean midnight');
  await page.waitForFunction(()=>__ccx.pictureFailure);
  assert.equal(await thread.locator('.thread-avatar img:visible').count(),0);
  assert.equal((await message(1).locator('.thread-avatar').innerText()).trim(),{dawei:'伟',yu:'于',boss:'店'}[id]);
  assert.match(await message(4).innerText(),/芝士年糕/);
  assert.deepEqual(await page.evaluate(()=>__ccx.writes),[]);
  await close();
  ok('failed avatar request does not interrupt messages or write receipts');
  ok('expired unread indicators disappear without deleting the message history');
  {
   const original=await state();
   await size(page,width,640);
   const header=thread.locator('header'),area=thread.locator('.thread-scroll');
   const settled=async()=>{
    await settle(page);
    await thread.evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
    return thread.evaluate(el=>el.getBoundingClientRect().top);
   };
   await tap(open);
   const top=await settled();
   const caption=await header.innerText();
   assert.match(caption,/\d+月\d+日订货群/);
   assert.match(caption,/第\s*4\s*版/);
   for(const person of Object.values(names))assert.ok(!caption.includes(person),caption);
   assert.equal(await message(1).locator('.thread-meta b').innerText(),names[id]);
   await header.locator('.thread-grip').waitFor();
   ok('the header retains the date and revision without a roster, and messages retain authors');
   for(const gesture of [{dy:15},{dx:120,dy:25},{cancel:true}]){
    await pull(header,gesture);
    assert.ok(Math.abs(await settled()-top)<1,'short, horizontal and cancelled pulls restore the sheet');
   }
   assert.ok(await pull(header,{dy:200,release:.55}));
   assert.ok(Math.abs(await settled()-top)<1);
   ok('pulling the sheet back from 200 to 110 pixels before release keeps the group open');
   const scrollDown=()=>area.evaluate(el=>{el.scrollTop=60;return el.scrollTop;});
   assert.ok(await scrollDown()>0);
   assert.equal(await pull(area,{reachesTop:true}),false,'a scroll starting inside history belongs to the message list');
   assert.ok(Math.abs(await settled()-top)<1);
   assert.ok(await scrollDown()>0);
   await pull(header);
   await thread.waitFor({state:'hidden'});
   assert.ok(!await page.evaluate(()=>document.body.classList.contains('thread-open')));
   ok('the header closes a scrolled group, but ordinary message scrolling and cancelled pulls do not');
   await tap(open);await settled();
   await area.evaluate(el=>el.scrollTop=0);await settle(page);
   const item=message(2).locator('[data-jump-id]');
   assert.ok(await pull(item),'top-edge swipe consumes the touch instead of tapping the product');
   await thread.waitFor({state:'hidden'});
   const current=await state();
   assert.equal(current.screen,'order');
   assert.equal(current.orderCat,original.orderCat);
   assert.deepEqual(current.order,original.order);
   assert.equal(await page.locator(back).count(),0);
   assert.deepEqual(await page.evaluate(()=>__ccx.writes),[]);
   await size(page,width,height);
   ok('a fresh pull from the top dismisses the thread without opening a product or modifying the order');
  }
  await page.reload();
  const sender=id==='dawei'?'yu':'dawei',third=Object.keys(names).find(who=>who!==sender&&who!==id);
  const banner=()=>page.locator('.changes-banner .thread-bar').innerText();
  {
   // Keep the initial save unread while a second screen of the same account
   // reads the newest changes first. The current order stays at v4.
   await setup(4,false,'banner');
   await page.evaluate(()=>__ccx.restrictedStorage());await settle(page);
   await unread(4);assert.match(await banner(),/当前第 4 版.*3 次修改.*4 样有变化/s);
   ok('restricted local storage does not prevent the order and group from opening');
   const readOtherScreen=v=>page.evaluate(([who,n])=>__ccx.markAs(who,'fixture-v'+n),[id,v]);
   await readOtherScreen(4);await unread(3);
   assert.match(await banner(),/当前第 4 版.*还有 2 次修改未读/s);
   await readOtherScreen(2);await unread(2);
   assert.match(await banner(),new RegExp('第 3 版.*'+names[third]+'.*1 样变动未读','s'));
   assert.doesNotMatch(await banner(),/第 4 版/);
   await readOtherScreen(3);await unread(1);
   assert.match(await banner(),new RegExp('第 1 版.*'+names[sender]+'确认整单.*未读','s'));
   await controls(page,'.changes-banner '+open,1);
   await readOtherScreen(1);await unread(0);
   assert.match(await banner(),/当前第 4 版.*已定稿/s);
   assert.equal((await state()).order.revision,4);
   assert.deepEqual(await page.evaluate(()=>__ccx.writes),[]);
   ok('out-of-order receipts identify the remaining revision, sender and initial save independently');
  }
  {
   // A person can stay in the order without opening the group at all.
   await setup(1,false,true);await unread(1);
   await page.waitForFunction(()=>__ccx.writes.includes('fixture-v1'));
   await unread(0);
   await setup(4,false,true);await unread(3);
   const showChange=async (product,coverName=false)=>{
    const delta=page.locator('#rows .order[data-id="'+product+'"] .thread-delta');
    await delta.evaluate((el,cover)=>{
     const top=document.querySelector('.bar').getBoundingClientRect().bottom;
     const bottom=document.querySelector('.dock').getBoundingClientRect().top;
     const r=el.getBoundingClientRect(),name=el.closest('.order').firstElementChild.querySelector('b').getBoundingClientRect();
     window.scrollBy(0,cover?r.top-top-5:(name.top+r.bottom-top-bottom)/2);
    },coverName);
    await settle(page);
    assert.deepEqual(await delta.evaluate(el=>{
     const name=el.closest('.order').firstElementChild.querySelector('b');
     const exposed=node=>{
      const r=node.getBoundingClientRect();
      return [r.top+2,r.bottom-2].every(y=>node.contains(document.elementFromPoint(r.left+r.width/2,y)));
     };
     return [exposed(name),exposed(el)];
    }),[!coverName,true],product+' visibility relative to the sticky header');
   };
   await showChange('kr:49');
   await page.waitForTimeout(1750); // Longer than one complete read interval.
   assert.deepEqual(await page.evaluate(()=>__ccx.writes),[],'one visible item is only part of v4');
   await page.evaluate(who=>__ccx.markAs(who,'fixture-v2'),id);
   await tab('cn');await settle(page);await showChange('cn:71',true);
   await page.waitForTimeout(1750);
   assert.deepEqual(await page.evaluate(()=>__ccx.writes),[],'an exposed change without its product name must not finish v4');
   await showChange('cn:71');
   await page.waitForFunction(()=>__ccx.writes.includes('fixture-v4'));
   assert.equal(await page.evaluate(()=>__ccx.writes.includes('fixture-v3')),false,'the missed cancellation stays unread');
   assert.equal(await thread.count(),0);
   ok('reading the order itself counts the initial save and both parts of an amendment, preserving a missed change');
   ok('a sticky header hiding the product name prevents a read until name and change are visible together');
   await tab('kr');await settle(page);
   await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
   await tap('[data-act=copy]');await tap('[data-act=share]');
   assert.deepEqual(await page.evaluate(()=>__ccx.slipClock()),[
    ['count-reading-fixture',9,'copy'],['count-reading-fixture',9,'share']
   ]);
  }
  await setup();
  await unread(3);
  assert.equal(await page.locator('[data-act=yellow-only],[data-act=yellow-ok]').count(),0);
  await controls(page,'.changes-banner '+open,1);
  await controls(page,'[data-act=order-summary]',1);
  await controls(page,'[data-act=ordercat]',4);
  const before=(await state()).order,expected=await page.evaluate(()=>window.__ccx.block('kr'));
  assert.match(expected,/청경채/);assert.match(expected,/팽이/);assert.doesNotMatch(expected,/물티슈/);
  assert.equal(await page.evaluate(()=>__ccx.pictureRequests),0,'ordinary order viewing does not fetch portraits');
  await tap('[data-act=order-summary]');
  await thread.locator('.thread-avatar img').first().waitFor();
  const summary=await thread.locator('.thread-overview').innerText();
  assert.match(summary,/3 次提交.*4 样有变化/);
  for(const name of ['南瓜年糕','湿巾','金针菇','芝士年糕'])assert.ok(summary.includes(name),name);
  assert.deepEqual(await thread.locator('[data-message]').evaluateAll(nodes=>nodes.map(n=>n.dataset.message)),
   ['fixture-v2','fixture-v3','fixture-v4']);
  await close();
  ok('the cumulative summary covers all three saves and four products across categories');
  await page.locator(open).evaluate(el=>{
   window.threadTaps=[];
   el.addEventListener('click',e=>window.threadTaps.push(e.isTrusted),true);
  });
  await tap(open);await message(4).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.threadTaps),[true]);
  assert.deepEqual(await page.evaluate(()=>window.__ccx.writes),[],'a brief visit must not mark the thread read');
  assert.deepEqual(await thread.locator('[data-message]').evaluateAll(list=>list.map(m=>[m.dataset.message,m.classList.contains('mine')])),
   [['fixture-v1',true],['fixture-v2',false],['fixture-v3',false],['fixture-v4',false]]);
  assert.match(await message(2).innerText(),/南瓜年糕/);
  assert.match(await message(3).innerText(),/湿巾/);
  assert.match(await message(4).innerText(),/金针菇/);
  assert.match(await message(4).innerText(),/芝士年糕/);
  assert.equal(await message(4).locator('[data-jump-id]').count(),2);
  ok('trusted touch opens a continuous timeline with own and peer messages on opposite sides');
  await page.waitForFunction(()=>document.querySelectorAll('dialog.ccx-thread[open] .thread-avatar img').length===4);
  const portraits=await thread.locator('[data-message]').evaluateAll(nodes=>Promise.all(nodes.map(async m=>{
   const frame=m.querySelector('.thread-avatar'),img=frame.querySelector('img');
   await img.decode();
   // Translation during entry may produce fractional viewport coordinates.
   // Check layout size independently of this transient transform.
   const styles=getComputedStyle(frame);
   return {name:m.querySelector('.thread-meta b').textContent,src:img.currentSrc,
    box:[frame.offsetWidth,frame.offsetHeight,styles.borderTopLeftRadius,styles.borderBottomRightRadius],
    fills:img.offsetWidth===frame.offsetWidth&&img.offsetHeight===frame.offsetHeight&&getComputedStyle(img).visibility==='visible',
    right:frame.getBoundingClientRect().left>m.querySelector('.thread-body').getBoundingClientRect().left};
  })));
  assert.deepEqual(portraits,[id,sender,third,sender].map(who=>({
   name:names[who],src:avatars[who],box:[38,38,'6px','6px'],fills:true,right:who===id
  })));
  assert.equal(await page.evaluate(()=>__ccx.pictureRequests),1,'the summary and thread share one avatar request');
  ok('three matching square avatars follow the sender across all four revisions and both sides');
  if(boss){
   // Measure the settled sheet, after its entrance translation has finished.
   await thread.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
   for(const [w,h] of [[344,882],[412,915],[360,640],[360,880]]){
    await size(page,w,h);
    assert.ok(await thread.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().bottom<=innerHeight+1));
    assert.equal(await thread.locator('[data-message]').count(),4);
    await controls(page,'dialog.ccx-thread[open] .thread-close',1);
   }
   ok('narrow, expanded and resized Chrome viewports retain the thread and all four revisions');
  }
  // Position each complete message in view. The application decides when
  // it has been visible long enough, and sends exactly one write per save.
  for(const i of [2,3,4]){
   await message(i).evaluate(m=>m.scrollIntoView({block:'center',behavior:'instant'}));
   await page.waitForFunction(m=>__ccx.writes.includes(m),'fixture-v'+i);
  }
  assert.deepEqual(await page.evaluate(()=>window.__ccx.writes.slice().sort()),['fixture-v2','fixture-v3','fixture-v4']);
  await unread(0);
  ok('automatic read after actual visibility, once per submission including two-item amendments');
  assert.equal(await thread.locator('.thread-msg:not(.mine) [data-receipt]').count(),0);
  const count=await receiptButton(1,'unread','2');
  await count.scrollIntoViewIfNeeded();
  const base=await page.evaluate(()=>Number(localStorage.getItem('fixture-clock')));
  const times=[base-180000,base-60000];
  const clocks=times.map(t=>new Date(t+9*3600000).toISOString().slice(11,16));
  await mark(peers[0],1,times[0]);await settle(page);
  await receiptButton(1,'unread','1');
  await count.tap();
  await receipts.waitFor();
  const readerRows=()=>receipts.locator('p').evaluateAll(list=>list.map(p=>p.textContent.replace(/\s/g,'')));
  assert.ok((await readerRows()).some(row=>row.startsWith(names[peers[0]]+'已读')&&row.endsWith(clocks[0])));
  assert.ok((await readerRows()).includes(names[peers[1]]+'未读'));
  await receipts.locator('[data-dismiss]').tap();await receipts.waitFor({state:'hidden'});
  await count.tap();await receipts.waitFor();
  await mark(peers[1],1,times[1]);await settle(page);
  const both=await readerRows();
  assert.equal(both.length,2);
  for(const [i,who] of peers.entries())assert.ok(both.some(row=>row.startsWith(names[who]+'已读')&&row.endsWith(clocks[i])));
  ok('the second receipt updates the open panel with a distinct time for each reader');
  await pull(receipts.locator('.thread-grip'));
  await receipts.waitFor({state:'hidden'});
  assert.ok(await thread.isVisible());
  ok('pulling down the read receipt panel leaves the group open');
  const readDot=await receiptButton(1,'read');
  await readDot.tap({position:{x:5,y:22}}); // Deliberately outside the painted 8px dot.
  await receipts.waitFor();assert.deepEqual(await readerRows(),both);
  await thread.locator('.thread-shade').tap({position:{x:10,y:25}});
  await receipts.waitFor({state:'hidden'});
  assert.ok(await thread.isVisible());
  assert.deepEqual(await page.evaluate(()=>__ccx.writes.slice().sort()),['fixture-v2','fixture-v3','fixture-v4']);
  ok('2 then 1 then a tappable dot for the author only, with no extra writes or tap-through');
  for(const [v,key,cat] of [[2,'cn:73','cn'],[3,'kr:67','kr'],[4,'cn:71','cn'],[4,'kr:49','kr']]){
   await message(v).locator('[data-jump-id="'+key+'"]').tap();
   await thread.waitFor({state:'hidden'});await settle(page);
   assert.equal((await state()).orderCat,cat);
   const row=page.locator('#rows .order[data-id="'+key+'"]');
   await row.waitFor();
   assert.ok((await ids()).length>3,'focus keeps the complete category in view');
   if(key==='kr:67')assert.match(await row.innerText(),/不订/);
   if(key==='cn:71')assert.match(await row.innerText(),/5봉/);
   await tap(back);await message(v).waitFor();
   assert.ok(await message(v).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.bottom>0&&r.top<innerHeight;
   }),'return to original message');
  }
  await close();await tab('kr');await controls(page,'.order-actions button',3);
  ok('jump to additions, cancellation and either item of one change, then return to its message');
  await tap('[data-act=preview]');
  assert.equal(await page.locator('textarea[readonly]').inputValue(),expected);
  await tap('[data-act=export-copy]');await tap('[data-act=export-share]');
  assert.deepEqual(expected.split('\n').filter(line=>line.includes('김치')),['김치 2박스']);
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[expected],[expected]]);
  assert.match(await page.locator('[data-dispatch-detail="kr"] summary').innerText(),/本机复制、分享记录/);
  assert.deepEqual((await state()).order,before);
  ok('preview, clipboard and share retain the entire category');
  ok('an earlier order with future timestamps cannot prevent recording either route for the new order');
  await page.reload();await setup();await unread(0);
  if(standalone){
   await size(page,width,640);
   await tap(open);
   await thread.locator('.thread-scroll').evaluate(el=>el.scrollTop=0);
   await settle(page);
  }
  await page.evaluate(()=>__ccx.pushFifth());
  await page.waitForFunction(()=>__ccx.state().order?.revision===5);
  await unread(1);
  if(standalone){
   const jump=thread.locator('.thread-new');
   await jump.waitFor();
   assert.match(await jump.innerText(),/1 条新消息/);
   assert.equal(await thread.locator('.thread-scroll').evaluate(el=>el.scrollTop),0,'reading position retained');
   await jump.tap();
   await size(page,width,height);
   ok('a live update leaves the group reader in place and offers a jump to the new message');
  }else{
   assert.equal(await thread.count(),0,'reading the order must not be interrupted by a popup');
   await tap(open);
   ok('an incoming revision updates the order without forcing the group open');
  }
  await message(5).waitFor();
  assert.equal(await thread.locator('[data-message]').count(),5);
  await receiptButton(1,'read');
  assert.equal(await message(5).locator('[data-receipt]').count(),0);
  assert.match(await message(5).innerText(),/油菜/);
  await message(5).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForFunction(()=>__ccx.writes.includes('fixture-v5'));
  await close();
  ok('read receipts survive restart without hiding a new revision');
  // Copy and share use separate, successful handoffs as their baselines.
  // Reading every message, or cancelling a share, must not clear either one.
  const stale=page.locator('[data-act="dispatch-review"]');
  await unread(0);
  await tab('cn');
  assert.match(await stale.innerText(),/韩国.*复制.*分享/);
  await stale.tap();await settle(page);
  assert.equal((await state()).orderCat,'kr');
  const slip=page.locator('[data-dispatch-detail="kr"][open]');
  assert.match(await slip.innerText(),/청경채.*1박스.*3박스/);
  await page.evaluate(()=>{
   const send=navigator.share;
   Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{
    Object.defineProperty(navigator,'share',{configurable:true,value:send});
    throw new DOMException('User cancelled','AbortError');
   }});
  });
  await tap('[data-act=share]');await settle(page);
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[],[]]);
  assert.match(await stale.innerText(),/复制.*分享/);
  const latest=await page.evaluate(()=>__ccx.block('kr'));
  assert.notEqual(latest,expected);
  await tap('[data-act=copy]');await settle(page);
  assert.match(await stale.innerText(),/分享/);assert.doesNotMatch(await stale.innerText(),/复制/);
  await tap('[data-act=share]');await stale.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>[__ccx.copied,__ccx.shared]),[[latest],[latest]]);
  ok('independent copy and share warnings survive chat reads and cancellation; each clears only on success');
  const find=page.locator('#find');
  await tap('[data-act=open-order-search]');await find.fill('金针菇');
  await page.locator('#rows .search-hit').first().waitFor();
  await size(page,width,520);
  assert.equal(await find.inputValue(),'金针菇');
  assert.match(await page.locator('#rows').innerText(),/팽이/);
  await size(page,width,height);await find.fill('물티슈');
  assert.match(await page.locator('#rows').innerText(),/湿巾/);
  for(const query of ['김치','泡菜']){
   await find.fill(query);
   const kimchi=page.locator('#rows .search-hit[data-id="kr:68"]');
   await kimchi.waitFor();
   const row=await kimchi.innerText();
   for(const word of ['김치','泡菜','韩国食品','2박스'])assert.ok(row.replace(/\s/g,'').includes(word),row);
  }
  ok('kimchi in boxes is searchable in either language and appears exactly once in preview, copy and share');
  await tap('[data-act=cancel-find]');
  ok('Chinese and Korean order search across a keyboard resize');
  await setup(5);
  if(boss){
   // Browser automation can keep tabs permanently visible. Explicitly drive
   // the OS signals in order instead of assuming a resized page was frozen.
   await page.evaluate(()=>{
    Object.defineProperties(document,{
     hidden:{configurable:true,value:true},visibilityState:{configurable:true,value:'hidden'}
    });
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('freeze'));
   });
   await page.setViewportSize({width:344,height:390});
   assert.equal((await state()).reads,0);
   await page.setViewportSize({width:412,height:915});
   await page.evaluate(()=>{
    document.dispatchEvent(new Event('resume'));
    delete document.hidden;delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
   });
   assert.deepEqual((await state()).order.revision,5);
   ok('simulated hidden, freeze, resume and fold-sized viewport change');
  }else{
   await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  }
  await page.waitForFunction(()=>__ccx.reads===1);
  for(const name of ['copy','share','preview'])assert.equal(await page.locator('[data-act='+name+']').isDisabled(),true,name+' must wait for the return read');
  await page.evaluate(()=>__ccx.resume());
  await page.waitForFunction(()=>!document.querySelector('[data-act=copy]')?.disabled);
  assert.equal((await state()).reads,1);
  assert.equal((await state()).order.quantities['kr:48'],3000);
  assert.equal(await page.locator('[data-act=share]').isEnabled(),true);
  ok('foreground recheck locks and re-enables export without duplicate reads');
  await size(page,width,height);
  await page.evaluate(()=>__ccx.enableAmend('editor'));
  const reminder='如已发单，请记得通知供货商本次变更。';
  await tap('.tabs [data-tab=count]');await tap('[data-act=reopen]');
  const explanation=page.locator('dialog.ccx-sheet[open] .sheet-explain');
  assert.equal((await explanation.innerText()).split(reminder).length,2);
  await tap('[data-sheet=cancel]');await explanation.waitFor({state:'hidden'});
  await tap('.tabs [data-tab=order]');await settle(page);
  assert.equal((await state()).order.revision,3);
  ok('reopening warns about supplier follow-up, and cancellation preserves the finalized order');
  const product=page.locator('[data-act=amend-open]').first(),key=await product.getAttribute('data-id');
  await product.tap();
  const press=k=>tap('.pad [data-key="'+k+'"]');
  await press('1');await press('.');await press('0');
  const input=page.locator('[data-amend-qty]');
  const changes=boss?[[344,700],[412,915],[360,650],[width,height]]:[[width,660],[width,height]];
  for(const [w,h] of changes){
   await size(page,w,h);
   assert.equal(await input.inputValue(),'1.0');
   assert.equal(await input.getAttribute('data-amend-qty'),key);
   const visible=await input.evaluate(el=>{
    const r=el.getBoundingClientRect(),pad=document.querySelector('.pad').getBoundingClientRect();
    return r.top>=document.querySelector('.bar').getBoundingClientRect().bottom-1&&r.bottom<=pad.top+1&&pad.bottom<=innerHeight+1;
   });
   assert.ok(visible,'active editor obscured at '+w+'x'+h);
  }
  await press('5');assert.equal(await input.inputValue(),'1.05');
  await ctx.setOffline(true);
  try{
   await page.waitForFunction(()=>!navigator.onLine);
   await tap('[data-act=amend-close]');
   assert.equal(await page.locator('[data-act=amend-save]').isDisabled(),true);
   assert.equal(await page.locator('[data-act=copy]').isDisabled(),true);
  }finally{await ctx.setOffline(false);}
  await page.waitForFunction(()=>navigator.onLine&&document.querySelector('[data-act=amend-save]')?.disabled===false);
  const review=page.locator('.amend-review');
  assert.equal((await review.innerText()).split(reminder).length,2);
  assert.equal(await review.locator('button').count(),2,'one pending change needs no extra confirmation control');
  ok('amendment review warns about supplier follow-up without an extra action');
  await page.locator('[data-act=amend-open][data-id="'+key+'"]').tap();
  assert.equal(await input.inputValue(),'1.05');
  assert.equal((await state()).order.quantities[key],1000);
  ok('decimal edit survives resize and reconnect without submitting or exporting pending data');

  // On a fresh shared draft, correct quantities by navigating back or
  // selecting the visible search result, never via a transient rollback.
  await page.reload();await page.evaluate(id=>window.__ccx.storeDraft(id),id);
  const noUndo=async()=>{
   await page.locator('.pad [data-key="1"]').waitFor();
   assert.equal(await page.locator('.undo,[data-act=undo]').count(),0);
  };
  await tap('[data-act=open][data-id="kr:3"][data-field=qty]');
  await press('2');await tap('[data-act=next]');await noUndo();
  await tap('[data-act=prev]');await press('4');await tap('[data-act=close]');
  const counted=await page.evaluate(()=>window.__ccx.draftRows());
  assert.equal(counted['kr:3'].quantity,'4');assert.equal(counted['kr:4'].decision,'pending');
  ok('counting previous and direct correction leave the next product uncounted without undo');
  await tap('.tabs [data-tab=order]');await tap('[data-act=open-order-search]');
  await find.fill('大葱');await tap('[data-act=submit-search]');await settle(page);
  await tap('[data-act=edit][data-id="kr:7"][data-field=qty]');
  await press('2');await tap('[data-act=close]');
  await find.fill('泡菜');await tap('[data-act=submit-search]');await settle(page);
  await tap('[data-act=edit][data-id="kr:68"][data-field=qty]');
  await noUndo();await press('3');await tap('[data-act=close]');
  const searched=await page.evaluate(()=>window.__ccx.draftRows());
  assert.equal(searched['kr:7'].quantity,'2');assert.equal(searched['kr:68'].quantity,'3');
  ok('switching order search from scallions to kimchi keeps edits on their intended products');

  await page.reload();await page.evaluate(id=>window.__ccx.storeDraft(id,true),id);
  await tap('.tabs [data-tab=order]');await size(page,height,width);
  await page.evaluate(()=>window.scrollTo(0,620));await settle(page);
  assert.ok(await page.evaluate(()=>{
   const top=Math.max(0,...Array.from(document.querySelectorAll('.banner,.bar'),el=>el.getBoundingClientRect().bottom));
   const bottom=document.querySelector('.dock').getBoundingClientRect().top;
   const confirm=document.querySelector('[data-act=confirm]'),r=confirm.getBoundingClientRect();
   return confirm.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))&&
    Array.from(document.querySelectorAll('#rows .order'),el=>el.getBoundingClientRect()).some(r=>r.top>=top&&r.bottom<=bottom);
  }),'landscape must allow a full order row together with the confirmation button');
  await size(page,width,height);
  ok('short landscape order list has room for full rows above confirmation');

  const editableOrder=async()=>{await page.reload();await setup();await page.evaluate(()=>__ccx.allowChanges());};
  const openProduct=product=>tap('[data-act=amend-open][data-id="'+product+'"]');
  const unit=page.locator('[data-amend-unit]');
  for(const typed of ['','1.0','2']){
   const started=!!typed;
   await editableOrder();await tab('cn');await openProduct('cn:45');
   assert.equal(await input.inputValue(),'1');assert.equal(await unit.inputValue(),'봉');
   for(const key of typed)await press(key);
   await page.evaluate(()=>__ccx.pushFifth(true));
   await page.waitForFunction(()=>__ccx.state().order?.revision===5);await settle(page);
   assert.equal(await input.inputValue(),typed||'3');assert.equal(await unit.inputValue(),started?'봉':'박스');
   if(!started){
    assert.equal(await page.locator('[data-act=amend-save]').count(),0);
    for(const k of '12.1234')await press(k);
    assert.equal(await input.inputValue(),'12.123');
    assert.ok(await input.evaluate(el=>el.clientWidth>=el.scrollWidth));
   }
   await tap('[data-act=amend-close]');
   assert.equal(await page.locator('[data-act=amend-save]').isDisabled(),started);
   assert.equal(await review.locator('.amend-conflict').count(),Number(started));
   assert.match(await review.innerText(),/3박스/);
  }
  ok('peer revision refreshes a clean open quantity and unit together and protects a local edit');

  await editableOrder();
  for(const productId of ['kr:49','kr:68','kr:48']){
   await openProduct(productId);await press('4');if(productId==='kr:48')await press('.');
   await tap('[data-act=amend-close]');
  }
  assert.match(await review.locator('.amend-line').first().innerText(),/待填写/);
  assert.equal(await page.locator('[data-act=amend-save]').isDisabled(),true);
  ok('invalid third amendment is visible in the collapsed summary');

  await editableOrder();await tap('[data-act=open-order-search]');
  for(const [productId,term] of [['cn:45','莲藕粉耗子'],['other:11','小汤碗']]){
   await find.fill(term);await openProduct(productId);await press('1');await press('2');await settle(page);
   assert.equal(await input.inputValue(),'12');
   assert.ok(await input.evaluate(el=>el.clientWidth>=el.scrollWidth));
   assert.ok(await unit.evaluate(el=>el.clientWidth>=80&&el.getBoundingClientRect().right<=innerWidth));
   await tap('[data-act=amend-close]');
   await openProduct(productId);await press('del');
   assert.equal(await input.inputValue(),'1','backspace on selected 12 must remove only the last digit');
   await press('5');assert.equal(await input.inputValue(),'15');
   await tap('[data-act=amend-close]');
  }
  ok('both special product editors have space for digits and their unit picker in search');
 }finally{await ctx.close();}
}
(async()=>{
 assert.ok(devices.length);
 const browser=await launchDeviceBrowser(pw,engine);
 try{
  for(const p of devices)for(const standalone of [false,true]){
   try{await exercise(browser,p,standalone);}
   catch(e){report.errors.push(p.id+' standalone='+standalone+' '+e.stack);}
  }
 }finally{await browser.close();}
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'store-device-workflow.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 assert.deepEqual(report.errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});
