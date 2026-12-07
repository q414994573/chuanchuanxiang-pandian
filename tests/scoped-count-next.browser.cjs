'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Share the real page wiring, isolated data, and mobile viewport harness.
let prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8').split('(async()=>{\n const browser=')[0];
prelude=prelude.replace(' state(){return {screen,',String.raw`
 scopedSetup(role){
  this.setup(role,'draft');
  draft=Core().create(source,'2026-12-07','count-v87-isolated');
  draft.scope=['drinks'];draft.seen={};screen='count';viewCat='drinks';onlyMissing=false;
  pos=draft.catalog.findIndex(p=>Core().inScope(draft,p));field='qty';
  peerBase={...peerBase,localId:draft.id,draft:C.clone(draft)};peerLatest=peerBase;
  saveLocalEnvelope();render();return catalog().map(p=>p.id);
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
  await runCase(role+' '+width+' shelf decisions, fridge revisit, final quantities',async()=>{
   const ids=await page.evaluate(role=>window.__ccx.scopedSetup(role),role);
   const act=x=>page.locator('[data-act="'+x+'"]').click(),read=()=>page.evaluate(()=>window.__ccx.scopedState());
   const open=i=>page.locator('[data-act=open][data-field=qty][data-id="'+ids[i]+'"]').click(),key=k=>page.locator('[data-act=key][data-key="'+k+'"]').click();
   assert.equal(ids.length,5);await open(0);assert.equal(await page.locator('.pad').getByText('本次不订',{exact:true}).count(),0);
   await open(1);assert.deepEqual((await read()).states[0],['pending','',false]);
   await act('prev');assert.deepEqual((await read()).states[1],['pending','',false]);
   await act('close');assert.equal((await read()).missing.length,5);
   await open(0);await act('next');assert.deepEqual((await read()).states[0],['skip','',false]);assert.equal((await read()).active,ids[1]);
   await act('defer');assert.deepEqual((await read()).states[1],['pending','',true]);assert.equal((await read()).active,ids[2]);
   for(const k of ['1','.','0','5'])await key(k);await act('next');assert.deepEqual((await read()).states[2],['order','1.05',false]);
   await act('defer');await act('next');let s=await read();assert.equal(s.active,null);assert.equal(s.all,false);assert.deepEqual(s.missing,[ids[1],ids[3]]);
   await act('scope-filter');assert.equal(await page.locator('#rows .line').count(),2);
   await open(1);await act('next');s=await read();assert.deepEqual(s.states[1],['skip','',false]);assert.equal(s.active,ids[3]);
   await key('2');await act('next');s=await read();assert.equal(s.all,true);assert.equal(s.outside,true);
   assert.deepEqual(s.states,[['skip','',false],['skip','',false],['order','1.05',false],['order','2',false],['skip','',false]]);
   assert.deepEqual(ids.map(id=>s.cached[id].quantity),['','','1.05','2','']);assert.equal(await page.locator('#rows .line').count(),0);
  });}finally{await context.close();}
 }}finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'scope-next-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);
