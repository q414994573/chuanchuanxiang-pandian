'use strict';
// Touch the actual draft keypad and action sheet. The second phone and server
// use isolated copies, so a read can advance before its watch callback arrives.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8')
 .split('(async()=>{\n const browser=')[0]
 .replace(' state(){return {screen,',String.raw`
 prepare(role){
  this.setup(role,'draft');screen='count';field='qty';pos=0;onlyMissing=false;
  document.querySelector('#toast').style.display='none';
  draft=Core().create(source,'2026-12-17','count-quantity-isolated');
  draft.scope=['kr','cn','other','drinks'];draft.seen={};draft.ackWrong={};
  entered=null;undo=null;peerConflict='';clearKeySelection();
  this.head=peerBase=peerLatest={stage:'draft',revision:1,mutationId:'fixture-1',date:draft.date,
   localId:draft.id,orderId:draft.id,draft:C.clone(draft),updatedAt:Date.now()};
  this.writes=0;this.unavailable=false;
  // Control the save boundary rather than depending on a race with the debounce.
  scheduleCloud=()=>{};
  peerApi.read=async()=>{
   this.reads++;
   if(this.unavailable)throw Error('offline');
   return C.clone(this.head);
  };
  peerApi.save=async(base,local)=>{
   const merged=Shared.merge(base.draft,local,this.head.draft);
   if(Shared.signature(merged)!==Shared.signature(this.head.draft)){
    this.writes++;this.commit(merged,user.uid,member.name);
   }
   return C.clone(this.head);
  };
  saveLocalEnvelope();render();window.scrollTo(0,0);
  return [draft.catalog.length,member.name,draft.items['kr:4'].unit];
 },
 commit(next,uid,name){
  const prev=this.head,revision=prev.revision+1;
  Shared.trace.record(prev.draft,next,Core(),uid,name);
  this.head={...prev,draft:next,revision,mutationId:'fixture-'+revision,
   updatedBy:uid,updatedByName:name,updatedAt:Date.now()};
 },
 elsewhere(q,watch=true,id='kr:4'){
  const next=C.clone(this.head.draft);Core().edit(next,id,'quantity',q);
  next.seen[id]=true;
  this.commit(next,'other','于姐');
  if(watch)peerReceive(C.clone(this.head));
 },
 snapshot(){
  const id='kr:4',local=JSON.parse(localStorage.getItem(KEY));
  return {active:keypad?draft.catalog[pos].id:null,local:draft.items[id].quantity,
   stored:local.draft.items[id].quantity,cloud:this.head.draft.items[id].quantity,
   conflict:cloudConflict,dirty:peerDirty(),writes:this.writes,reads:this.reads};
 },
 async flush(){await peerSave();return this.snapshot();},
 state(){return {screen,`);
const run=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});
 try{
  for(const [width,height,role] of [[360,740,'editor'],[440,956,'owner']]){
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
   const errors=[];page.setDefaultTimeout(5000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>r.request().url()==='https://ccx.invalid/ordering/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
   await page.goto('https://ccx.invalid/ordering/');
   await page.addScriptTag({path:path.join(sourceDir,'redesign-preview/keyboard-fit.js')});
   const cell=page.locator('[data-act=open][data-field=qty][data-id="kr:4"]');
   const review=page.locator('.pad [data-act=resolve-cells]');
   const sheet=page.locator('.ccx-sheet[open]'),choices=sheet.locator('[data-sheet=choice]');
   const key=n=>page.locator('.pad [data-act=key][data-key="'+n+'"]').tap();
   const peek=()=>page.evaluate(()=>window.__ccx.snapshot());
   const flush=()=>page.evaluate(()=>window.__ccx.flush());
   const send=(q,watch=true,id='kr:4')=>page.evaluate(args=>window.__ccx.elsewhere(...args),[q,watch,id]);
   const start=async()=>{
    const [size,actor,unit]=await page.evaluate(role=>window.__ccx.prepare(role),role);
    assert.equal(size,151);assert.equal(unit,'봉');await settle(page);
    await cell.tap();await settle(page);return actor;
   };
   const inspect=async(actor,cloud)=>{
    assert.equal(await page.locator('.pad').isVisible(),true);
    await review.tap();await sheet.waitFor();
    assert.equal(await choices.count(),2);
    const labels=await sheet.innerText();
    for(const word of [actor,'于姐','暂不处理'])assert.ok(labels.includes(word),labels);
    assert.match(await choices.first().innerText(),/1/);
    assert.ok((await choices.last().innerText()).includes(cloud),labels);
    assert.equal(await sheet.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
   };
   // Simply touching the product is not a decision. A replacement is never appended.
   await start();await send('2');await settle(page);
   assert.equal((await peek()).conflict,false);
   assert.equal((await peek()).active,'kr:4');
   assert.match(await cell.innerText(),/2/);
   assert.match(await page.locator('#toast').innerText(),/于姐.*2/);
   await key('1');assert.equal((await peek()).local,'1');
   assert.equal((await flush()).cloud,'1');
   // An unrelated peer edit must leave the active row and numeric continuation intact.
   await start();await key('1');await settle(page);
   const before=await page.evaluate(()=>scrollY);
   await send('5',true,'kr:7');await settle(page);
   assert.ok(Math.abs((await page.evaluate(()=>scrollY))-before)<=3);
   await key('8');assert.equal((await flush()).cloud,'18');
   assert.equal(await page.evaluate(()=>window.__ccx.head.draft.items['kr:7'].quantity),'5');
   // Identical decisions converge without a question, additional write or duplicate trace.
   await start();await key('2');await send('2');
   let state=await flush();
   assert.equal(state.conflict,false);assert.equal(state.dirty,false);assert.equal(state.writes,0);
   assert.equal(await sheet.count(),0);assert.equal(await review.isVisible(),false);
   // Cancelling or losing connection must keep both choices and the local copy.
   const actor=await start();await key('1');await send('2');await inspect(actor,'2');
   await sheet.locator('[data-sheet=cancel]').tap();
   const preserved=async amount=>{
    const s=await flush();
    assert.deepEqual([s.conflict,s.local,s.stored,s.cloud,s.writes],[true,'1','1',amount,0]);
   };
   await preserved('2');await inspect(actor,'2');
   await page.evaluate(()=>window.__ccx.unavailable=true);
   await choices.first().tap();await sheet.waitFor({state:'hidden'});
   await preserved('2');await page.evaluate(()=>window.__ccx.unavailable=false);
   // Revision 3 is visible only to the final read. Old approval cannot apply to it.
   await inspect(actor,'2');await send('3',false);await choices.first().tap();
   await sheet.waitFor({state:'hidden'});await preserved('3');
   await inspect(actor,'3');await choices.last().tap();
   await page.waitForFunction(()=>!window.__ccx.snapshot().conflict);
   state=await flush();
   assert.deepEqual([state.local,state.stored,state.cloud,state.writes],['3','3','3',0]);
   assert.equal(await review.isVisible(),false);
   // A live watch arriving with the choice sheet open invalidates its old buttons.
   await start();await key('1');await send('2');await inspect(actor,'2');
   await send('3');await sheet.waitFor({state:'hidden'});await preserved('3');
   await inspect(actor,'3');await sheet.locator('[data-sheet=cancel]').tap();
   await preserved('3');
   // Keeping the local value requires an explicit choice and makes just one write.
   await start();await key('1');await send('2');await inspect(actor,'2');
   await choices.first().tap();await page.waitForFunction(()=>!window.__ccx.snapshot().conflict);
   state=await flush();
   assert.deepEqual([state.local,state.stored,state.cloud,state.writes],['1','1','1',1]);
   assert.equal(await review.isVisible(),false);
   // An empty Next is explicit no-order. It must stay distinct from an untouched row.
   // Send the peer edit first but delay its watch, so Next's immediate save races it.
   await start();await send('2',false);await page.locator('.pad [data-act=next]').tap();
   await review.tap();await sheet.waitFor();
   assert.match(await choices.first().innerText(),/不订/);assert.match(await choices.last().innerText(),/2/);
   await choices.first().tap();await page.waitForFunction(()=>!window.__ccx.snapshot().conflict);
   assert.equal((await flush()).writes,1);
   const decided=await page.evaluate(()=>window.__ccx.head.draft.items['kr:4']);
   assert.deepEqual([decided.decision,decided.quantity],['skip','']);
   // The order search uses its own editRaw buffer. A cloud update must reach it too.
   await page.evaluate(role=>window.__ccx.prepare(role),role);await settle(page);
   await page.locator('[data-tab=order]').tap();await openSearch(page);
   await page.locator('#find').fill('깐마늘');await page.locator('[data-act=submit-search]').tap();await settle(page);
   const result=page.locator('[data-act=edit][data-search=true][data-field=qty][data-id="kr:4"]');
   await result.tap();await page.locator('#search-pad .pad').waitFor();await settle(page);
   await send('2');await settle(page);
   assert.match(await result.innerText(),/2/);await key('1');
   assert.equal((await peek()).local,'1');await send('3');await inspect(actor,'3');
   await choices.last().tap();await page.waitForFunction(()=>!window.__ccx.snapshot().conflict);
   assert.match(await result.innerText(),/3/);assert.equal((await flush()).writes,0);
   assert.deepEqual(errors,[]);
   console.log('PASS',report.engine,width,role,'focus, parallel items, agreement, cancel, offline, stale review, remote and local choice, order search');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+run+'\n})',{filename:__filename})(require,__filename,__dirname);
