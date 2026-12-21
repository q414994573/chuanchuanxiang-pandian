'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Share the real page wiring, isolated data, and mobile viewport harness.
let prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8').split('(async()=>{\n const browser=')[0];
prelude=prelude.replace(' state(){return {screen,',String.raw`
 scopedSetup(role){
  window.history.replaceState(null,'','/ordering/');this.setup(role,'draft');onlyMissing=onlyHeld=false;
  draft=Core().create(source,'2026-12-07','count-v87-isolated');
  draft.scope=['drinks'];draft.seen={};screen='count';viewCat='drinks';onlyMissing=false;
  pos=draft.catalog.findIndex(p=>Core().inScope(draft,p));field='qty';
  peerBase={...peerBase,localId:draft.id,orderId:draft.id,date:draft.date,draft:C.clone(draft)};peerLatest=peerBase;
  saveLocalEnvelope();render();return catalog().map(p=>p.id);
 },
 allGoods(role,full){
  this.scopedSetup(role);onlyMissing=false;draft.scope=['kr','cn','other','drinks'];
  const notes={};const held=['kr:43','cn:9','other:8','other:20'];
  for(const [ix,p] of draft.catalog.entries()){
   const r=draft.items[p.id];if(!r.unit)r.unit=p.id==='cn:45'?'봉':'세트';
   notes[p.id]={name:p.name,unit:r.unit,qty:full?String(ix+1)+'.05':'',cat:['other:18','other:19','other:20','other:21','other:22'].includes(p.id)?'drinks':p.cat};
   if(full)Core().edit(draft,p.id,'quantity',notes[p.id].qty);
   else if(held.includes(p.id)){
    if(p.id==='cn:9')Core().edit(draft,p.id,'quantity','7');
    draft.deferred={...draft.deferred,[p.id]:true};
   }else if(ix%3!==0)Core().edit(draft,p.id,'decision','skip');
  }
  peerBase={...peerBase,draft:C.clone(draft)};peerLatest=peerBase;viewCat='kr';pos=0;saveLocalEnvelope();
  this.scopedFinalApi();if(full)yellowOnly=true;return {notes,held};
 },
 reloadShelf(){const current=peerBase;draft=null;onlyMissing=false;loadLocal();peerBase=current;peerLatest=current;keypad=false;screen='count';query='';render();},
 scopedPeer(id,value){
  const next=C.clone(peerBase);
  if(value==='hold'){next.draft.deferred=next.draft.deferred||{};next.draft.deferred[id]=true;next.draft.seen[id]=false;}
  else{delete (next.draft.deferred||{})[id];Core().edit(next.draft,id,value?'quantity':'decision',value||'skip');next.draft.seen[id]=true;}
  next.revision++;peerReceive(next);
 },
 scopedFinalApi(){
  this.notifications=[];window.ccxPhone={finalized:(id,mutation)=>{this.notifications.push([id,mutation]);return new Promise(()=>{});}};
  shopEpoch=sessionEpoch;
  clockAnchor={epoch:sessionEpoch,ms:Date.parse(draft.date+'T03:00:00Z'),tick:clockTick(),slack:1000};clockErr=false;
  peerApi.read=async()=>C.clone(peerLatest);
  peerApi.amend=()=>{throw Error('unexpected amendment');};
  peerApi.finalize=async(base,reviewed)=>{
   const payload=C.submission(reviewed,Core(),source);
   this.finalOrder={...payload,id:reviewed.id,revision:1,orderStage:'finalized',mutationId:'test-v88-final',updatedByName:member.name};
   return {...base,orderId:reviewed.id,date:reviewed.date,mutationId:'test-v88-final',stage:'finalized',revision:base.revision+1,draft:C.clone(reviewed)};
  };
  api.read=async()=>C.clone(this.finalOrder);render();
 },
 atKoreanTime(utc){
  clockAnchor={epoch:sessionEpoch,ms:Date.parse(utc),tick:clockTick(),slack:0};clockErr=false;updateSupplierNetworkNotes();
 },
 openNextTestDraft(){
  const next=Core().create(source,'2026-12-08','count-v100-next');next.scope=['drinks'];
  peerReceive({...peerLatest,localId:next.id,orderId:next.id,date:next.date,revision:peerLatest.revision+1,mutationId:'v100-new',stage:'draft',draft:next});
 },
 twoGroups(role){
  this.scopedSetup(role);draft.scope=['kr','cn'];viewCat='kr';pos=0;
  peerBase.draft=C.clone(draft);saveLocalEnvelope();render();
 },
 expandScope(){
  const next=C.clone(peerBase);next.draft.scope.push('other');next.revision++;peerReceive(next);
  return [keypad,draft.catalog[pos].id,draft.items['kr:7'].quantity,document.querySelectorAll('[data-act="jumpcat"][data-cat="other"]').length,catalog().length,cloudConflict];
 },
 scopedState(){
  return {active:keypad?draft.catalog[pos].id:null,all:allSeen(),missing:catalog().filter(p=>!seen(p.id)).map(p=>p.id),
   states:catalog().map(p=>[draft.items[p.id].decision,draft.items[p.id].quantity,!!draft.deferred?.[p.id]]),
   cached:JSON.parse(localStorage.getItem(KEY)).draft.items,
   outside:draft.catalog.filter(p=>!Core().inScope(draft,p)).every(p=>draft.items[p.id].decision==='pending'&&!draft.items[p.id].quantity)};
 },
 state(){return {screen,`);
const spec=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});report.browserVersion=browser.version();
 try{for(const role of ['owner','editor'])for(const width of [393,440]){
  const context=await browser.newContext({viewport:{width,height:width===393?660:956},isMobile:true,hasTouch:true});
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
  try{await page.route('**/*',r=>r.request().url()==='https://ccx.invalid/ordering/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://ccx.invalid/ordering/');
  await page.addScriptTag({path:path.join(sourceDir,'redesign-preview/keyboard-fit.js')});page.setDefaultTimeout(6000);
  await runCase(role+' '+width+' scope expands during keypad entry',async()=>{
   await page.evaluate(role=>window.__ccx.twoGroups(role),role);
   for(const selector of ['[data-act="open"][data-field="qty"][data-id="kr:7"]','[data-act="key"][data-key="2"]'])await page.locator(selector).first().click();
   assert.deepEqual(await page.evaluate(()=>window.__ccx.expandScope()),[true,'kr:7','2',1,147,false]);
  });
  await runCase(role+' '+width+' fold returns to each of 152 product rows',async()=>{
   await page.evaluate(role=>window.__ccx.allGoods(role,true),role);
   const checked=await page.evaluate(async()=>{
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    let total=0;
    for(const cat of ['kr','cn','other','drinks']){
     document.querySelector('[data-act="jumpcat"][data-cat="'+cat+'"]').click();await frame();
     const ids=Array.from(document.querySelectorAll('.line [data-act="open"][data-field="qty"]'),cell=>cell.dataset.id);
     for(const id of ids){
      const cell=()=>document.querySelector('[data-act="open"][data-field="qty"][data-id="'+id+'"]');
      const row=()=>cell().closest('.line');
      row().scrollIntoView({block:'center'});await frame();
      const visibleTop=document.querySelector('.bar').getBoundingClientRect().bottom+12;
      if(row().getBoundingClientRect().top<visibleTop){
       window.scrollBy(0,row().getBoundingClientRect().top-visibleTop);await frame();
      }
      const top=row().getBoundingClientRect().top;
      cell().click();await frame();
      document.querySelector('[data-act="key"][data-key="1"]').click();
      document.querySelector('[data-act="close"]').click();await frame();
      const r=row().getBoundingClientRect(),bar=document.querySelector('.bar').getBoundingClientRect();
      const footer=document.querySelector('.tabs').getBoundingClientRect().top;
      const expected=Math.max(bar.bottom,Math.min(top,footer-r.height));
      if(Math.abs(r.top-expected)>3)throw Error(id+' expected '+expected+' got '+r.top);
      total++;
     }
    }
    return total;
   });
   assert.equal(checked,152);
  });
  await runCase(role+' '+width+' shelf decisions, fridge revisit, final quantities',async()=>{
   const ids=await page.evaluate(role=>window.__ccx.scopedSetup(role),role);
   const act=x=>page.locator('[data-act="'+x+'"]').click(),read=()=>page.evaluate(()=>window.__ccx.scopedState());
   const open=i=>page.locator('[data-act=open][data-field=qty][data-id="'+ids[i]+'"]').click(),key=k=>page.locator('[data-act=key][data-key="'+k+'"]').click();
   const label=async i=>(await page.locator('[data-act=open][data-field=qty][data-id="'+ids[i]+'"]').innerText()).trim();
   assert.equal(ids.length,5);assert.equal(await label(0),'未盘');await open(0);assert.equal(await page.locator('.pad').getByText('本次不订',{exact:true}).count(),0);
   await open(1);assert.deepEqual((await read()).states[0],['pending','',false]);
   await act('prev');assert.deepEqual((await read()).states[1],['pending','',false]);
   await act('close');assert.equal((await read()).missing.length,5);
   await open(0);await act('next');assert.deepEqual((await read()).states[0],['skip','',false]);assert.equal((await read()).active,ids[1]);
   assert.equal(await label(0),'不订');
   await act('defer');assert.deepEqual((await read()).states[1],['pending','',true]);assert.equal((await read()).active,ids[2]);
   assert.equal(await label(1),'待定');
   for(const k of ['1','.','0','5'])await key(k);await act('next');assert.deepEqual((await read()).states[2],['order','1.05',false]);
   await act('defer');await act('next');let s=await read();assert.equal(s.active,null);assert.equal(s.all,false);assert.deepEqual(s.missing,[ids[1],ids[3]]);
   await act('scope-filter');assert.equal(await page.locator('#rows .line').count(),2);
   await open(1);await act('next');s=await read();assert.deepEqual(s.states[1],['skip','',false]);assert.equal(s.active,ids[3]);
   await key('2');await act('next');s=await read();assert.equal(s.all,true);assert.equal(s.outside,true);
   assert.deepEqual(s.states,[['skip','',false],['skip','',false],['order','1.05',false],['order','2',false],['skip','',false]]);
   assert.deepEqual(ids.map(id=>s.cached[id].quantity),['','','1.05','2','']);assert.equal(await page.locator('#rows .line').count(),0);
  });
  await runCase(role+' '+width+' scoped count and order share keys, only Next confirms a deleted quantity',async()=>{
   const ids=await page.evaluate(role=>window.__ccx.scopedSetup(role),role);
   const act=name=>page.locator('.pad [data-act="'+name+'"]').click();
   const key=k=>page.locator('.pad [data-act="key"][data-key="'+k+'"]').click();
   const read=()=>page.evaluate(()=>window.__ccx.scopedState());
   const labels=()=>page.locator('.pad button').allTextContents();
   await page.locator('[data-act="open"][data-field="qty"][data-id="'+ids[0]+'"]').click();
   const countLabels=await labels();
   assert.deepEqual(countLabels.slice(-2),['上一项','下一项']);
   await key('1');await act('next');await key('2');await act('close');
   await page.locator('[data-tab="order"]').click();
   await page.locator('[data-act="ordercat"][data-cat="drinks"]').click();
   const edit=i=>page.locator('.order [data-act="edit"][data-id="'+ids[i]+'"]').click();
   await edit(0);
   assert.deepEqual(await labels(),countLabels);
   assert.equal(await page.locator('.pad [data-act="plus"],.pad [data-act="minus"],.pad [data-act="zero"],.pad [data-act="mode"],.pad [data-act="undo"]').count(),0);
   await key('0');assert.deepEqual((await read()).states[0],['order','1',false]);
   assert.doesNotMatch(await page.locator('#toast').textContent(),/点「本次不订」/);
   await key('del');await act('close');
   const pending=await read();
   assert.deepEqual(pending.states[0],['pending','',false]);assert.ok(pending.missing.includes(ids[0]));
   await edit(1);await key('del');await act('order-next');
   const done=await read();
   assert.deepEqual(done.states[1],['skip','',false]);assert.ok(!done.missing.includes(ids[1]));
   assert.equal(done.cached[ids[0]].decision,'pending');assert.equal(done.cached[ids[1]].decision,'skip');
  });
  await runCase(role+' '+width+' overnight final, 02:59 handoff, 03:00 cutoff and early replacement',async()=>{
   await page.evaluate(role=>{window.__ccx.allGoods(role,true);window.__ccx.atKoreanTime('2026-12-07T17:59:00Z');},role);
   const act=name=>page.locator('[data-act="'+name+'"]');
   await page.locator('[data-tab=order]').click();await act('confirm').click();
   await page.locator('[data-act=ordercat][data-cat=drinks]').click();
   const night=await page.evaluate(()=>window.__ccx.finalOrder.date);
   assert.equal(night,'2026-12-07');
   await act('copy').click();await act('share').click();await act('preview').click();
   assert.equal(await act('export-copy').isEnabled(),true);
   assert.equal(await act('export-share').isEnabled(),true);
   assert.equal(await page.locator('textarea[readonly]').isVisible(),true);
   assert.ok(await act('amend-open').count()>0);
   const sent=await page.evaluate(()=>[window.__ccx.copied.at(-1),window.__ccx.shared.at(-1)]);
   assert.match(sent[0],/^12\/7 /);assert.equal(sent[0],sent[1]);
   await page.evaluate(()=>window.__ccx.atKoreanTime('2026-12-07T18:00:00Z'));
   for(const name of ['copy','share','preview'])assert.equal(await act(name).isDisabled(),true,name);
   // On expiry, rerender removes both the old supplier text and its controls.
   for(const name of ['export-copy','export-share','amend-open','amend-name'])assert.equal(await act(name).count(),0,name);
   assert.equal(await page.locator('textarea[readonly]').count(),0);
   assert.equal(await page.locator('textarea[readonly]').isVisible(),false);
   await page.evaluate(()=>{window.__ccx.atKoreanTime('2026-12-07T17:59:30Z');window.__ccx.openNextTestDraft();});
   assert.equal(await page.locator('[data-act=copy]:enabled,[data-act=share]:enabled,[data-act=export-copy]:enabled,[data-act=export-share]:enabled').count(),0);
  });
  await runCase(role+' '+width+' expired overnight draft stays saved without sending a final notification',async()=>{
   await page.evaluate(role=>{window.__ccx.allGoods(role,true);window.__ccx.atKoreanTime('2026-12-07T17:59:59Z');},role);
   await page.locator('[data-tab=order]').click();
   const confirm=page.locator('[data-act=confirm]');
   assert.equal(await confirm.isEnabled(),true);
   for(const utc of ['2026-12-07T18:00:00Z','2026-12-07T23:00:00Z']){
    await page.evaluate(utc=>window.__ccx.atKoreanTime(utc),utc);
    assert.equal(await confirm.isDisabled(),true);
    assert.match(await page.locator('[data-confirm-network]').innerText(),/超出定稿时段/);
    assert.deepEqual(await page.evaluate(()=>window.__ccx.notifications),[]);
   }
  });
  await runCase(role+' '+width+' peer edits, correct live gaps, confirmation and exact supplier clipboard',async()=>{
   const ids=await page.evaluate(role=>{const x=window.__ccx,ids=x.scopedSetup(role);x.scopedFinalApi();return ids;},role);
   const act=x=>page.locator('[data-act="'+x+'"]').click(),open=i=>page.locator('[data-act=open][data-field=qty][data-id="'+ids[i]+'"]').click();
   const other=(i,v)=>page.evaluate(([id,v])=>window.__ccx.scopedPeer(id,v),[ids[i],v]);
   await open(0);await other(1,'');await other(3,'2');
   assert.match(await page.locator('[data-act=scope-filter]').innerText(),/3$/);
   assert.match(await page.locator('[data-act=jumpcat][data-cat=drinks]').innerText(),/2\/5/);
   await act('next');if(await page.locator('[data-act=close]').count())await act('close');await open(2);await act('defer');if(await page.locator('[data-act=close]').count())await act('close');
   await page.locator('[data-tab=order]').click();
   assert.match(await page.locator('[data-draft-progress]').innerText(),/已盘 3\/5.*1 项未盘.*1 项待定/);
   assert.equal(await page.locator('[data-act=confirm]').count(),0);assert.equal(await page.locator('[data-act=copy]:enabled').count(),0);
   await act('review-gap');await act('next');if(await page.locator('[data-act=close]').count())await act('close');
   await page.locator('[data-tab=order]').click();assert.match(await page.locator('[data-act=review-gap]').innerText(),/剩余 1 项/);
   await act('review-gap');await page.locator('[data-act=key][data-key="3"]').click();await act('next');if(await page.locator('[data-act=close]').count())await act('close');
   await page.locator('[data-tab=order]').click();assert.equal(await page.locator('[data-act=review-gap]').count(),0);
   await act('confirm');assert.deepEqual(await page.evaluate(()=>window.__ccx.notifications),[['count-v87-isolated','test-v88-final']]);await page.locator('[data-act=ordercat][data-cat=drinks]').click();
   await page.locator('[data-act=copy]').click();
   const actual=await page.evaluate(()=>window.__ccx.copied.at(-1));
   const expected=await page.evaluate(ids=>{const o=window.__ccx.finalOrder,d=JSON.parse(o.snapshot);
    return {q:ids.map(id=>o.quantities[id]),units:ids.map(id=>o.units[id]),names:ids.map(id=>d.catalog.find(p=>p.id===id).name),done:d.status,extra:Object.values(o.quantities).filter(q=>q>0).length};},ids);
   assert.equal(expected.done,'reviewed');assert.equal(expected.extra,2);
   assert.equal(expected.q[0],0);assert.equal(expected.q[1],0);assert.equal(expected.q[3],2000);
   const third=expected.q.indexOf(3000);assert.ok(third===2||third===4);
   const chosen=ids.map((_,i)=>i).filter(i=>i===third||i===3);
   await page.locator('[data-tab=count]').click();
   assert.equal(await page.locator('.count-columns').getByText('订货',{exact:true}).count(),1);
   assert.equal(await page.locator('#rows .search-cell > small').count(),0);
   assert.ok(await page.locator('#rows').getByText('不订',{exact:true}).count()>0);
   assert.ok(await page.locator('#rows [aria-label*="订货数量"]').count()>0);
   assert.equal(actual,'12/7 천천향 주문\n'+chosen.map(i=>expected.names[i]+' '+(i===third?'3':'2')+expected.units[i]).join('\n'));
  });
  await runCase(role+' '+width+' collect all four categories of holds and preserve tentative edits after reload',async()=>{
   const {held}=await page.evaluate(role=>window.__ccx.allGoods(role,false),role);
   const act=x=>page.locator('[data-act="'+x+'"]').click();
   const list=()=>page.locator('#rows .line .who').evaluateAll(ns=>ns.map(n=>n.dataset.id));
   const remaining=await page.evaluate(()=>window.__ccx.scopedState().missing);
   assert.ok(remaining.length>held.length);
   assert.equal(await page.locator('[data-act=scope-held]').count(),0);
   await act('scope-filter');assert.deepEqual(await list(),remaining);
   await act('scope-filter');await act('scope-filter');assert.deepEqual(await list(),remaining);
   await page.locator('[data-act=open][data-field=qty][data-id="cn:9"]').click();await page.locator('[data-act=key][data-key="8"]').click();await act('close');
   assert.deepEqual(await list(),remaining);
   await page.evaluate(()=>window.__ccx.reloadShelf());await act('scope-filter');
   assert.deepEqual(await list(),remaining);
   for(const id of held){
    await page.locator('[data-act=open][data-field=qty][data-id="'+id+'"]').click();
    await act('next');if(await page.locator('[data-act=close]').count())await act('close');
   }
   assert.deepEqual(await list(),remaining.filter(id=>!held.includes(id)));
   await page.locator('[data-tab=order]').click();assert.equal(await page.locator('[data-act=confirm]').count(),0);
  });
  await runCase(role+' '+width+' no omissions: 152 unique goods in order, supplier preview, clipboard and share',async()=>{
   const {notes}=await page.evaluate(role=>window.__ccx.allGoods(role,true),role);
   await page.locator('[data-tab=order]').click();assert.equal(await page.locator('[data-act=copy]:enabled').count(),0);
   await page.locator('[data-act=confirm]').click();const all=[];
   for(const cat of ['kr','cn','other','drinks']){
    await page.locator('[data-act=ordercat][data-cat="'+cat+'"]').click();
    const expected=Object.entries(notes).filter(([id,p])=>p.cat===cat);
    const rows=await page.locator('#rows .order').evaluateAll(ns=>ns.map(n=>n.dataset.id));assert.deepEqual(rows,expected.map(([id])=>id));all.push(...rows);
    const lines='12/7 천천향 주문\n'+expected.map(([,p])=>p.name+' '+p.qty+p.unit).join('\n');
    await page.locator('[data-act=preview]').click();assert.equal(await page.locator('textarea[readonly]').inputValue(),lines);
    await page.locator('[data-act=export-copy]').click();await page.locator('[data-act=export-share]').click();
    assert.deepEqual(await page.evaluate(()=>[window.__ccx.copied.at(-1),window.__ccx.shared.at(-1)]),[lines,lines]);
   }
   assert.equal(all.length,152);assert.equal(new Set(all).size,152);
  });
  }finally{await context.close();}
 }}finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'scope-next-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);
