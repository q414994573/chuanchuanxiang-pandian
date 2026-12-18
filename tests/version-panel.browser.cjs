'use strict';
// Render the application as-is with synthetic orders and a controllable local
// release status. A separate browser test covers real worker installation.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const runner=path.join(__dirname,'mobile-workflow.browser.cjs');
const prelude=fs.readFileSync(runner,'utf8').split('(async()=>{\n const browser=')[0].replace(' state(){return {screen,',`
 shop(role,stage){
  this.setup(role,stage);
  auth={currentUser:user};entryPhase='ready';shopEpoch=sessionEpoch;
  phonePushUrl='https://ccx.invalid';
  api.listPage=async()=>({records:[],hasMore:false});api.onDate=async()=>[];
  peerLatest.date=draft.date;
  clockAnchor={epoch:sessionEpoch,ms:Date.parse(draft.date+'T21:00:00+09:00'),tick:clockTick(),slack:2,wall:Date.now(),source:'server'};
  if(order){
   peerLatest.mutationId=order.mutationId='fixture-confirmed';
   orderBase=C.clone(order);
  }
  screen=stage==='draft'?'count':'order';render();window.scrollTo(0,0);
 },
 redraw(){render();},
 snapshot(){return JSON.stringify([draft,order,peerLatest]);},
 state(){return {screen,`);
const {playwright,html,outputDir,engine,settle}=Function('require','__dirname','__filename','process',prelude+
 '\nreturn {playwright,html,outputDir,engine:report.engine,settle};')(require,__dirname,runner,process);
const root='https://ccx.invalid/ordering/',errors=[];
const shell=fs.readFileSync(path.join(__dirname,'../ordering/index.html'),'utf8');
const banner=shell.match(/<div class="banner">.*?<\/div>/)[0];
const bannerCSS=shell.match(/^\.banner(?: img)?\{[^}]+\}/gm).join('\n');
const body=html.replace(/<div class="banner">.*?<\/div>/,banner).replace('</style>',bannerCSS+'</style>');
function installFixture(){
 let guard,view;
 const state={current:'11aabbccddeeff00',latest:'',ready:'',verified:false,checking:false,applying:false,
  checked:0,message:'',summary:'',later:false,notice:false};
 const emit=delta=>{Object.assign(state,delta);dispatchEvent(new Event('ccx-update-change'));};
 const actions=[];
 window.mock={emit,actions,why:()=>guard(),view:()=>view()};
 window.ccxUpdate={
  getState:()=>({...state}),bind(fn,tab){guard=fn;view=tab;},prepare(){},takeView(){return '';},
  later(){actions.push('later');emit({later:true});},
  check(){actions.push('check');emit({checking:true});},
  apply(){actions.push('apply');emit({message:guard()||'另一个页面仍在使用，或暂时无法确认。请稍后再试'});}
 };
 Object.defineProperty(window,'Notification',{value:{permission:'default',requestPermission:()=>actions.push('permission')}});
}
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{
  for(const [width,role] of [[320,'editor'],[390,'owner'],[440,'editor']]){
   const ctx=await browser.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul'});
   const page=await ctx.newPage();
   page.setDefaultTimeout(8000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===root)return route.fulfill({contentType:'text/html',body});
    const file=new URL(url).pathname.slice(1);
    if(url==='https://ccx.invalid/'+file&&['assets/storefront.jpg','redesign-preview/logo.jpg','ordering/assets/overlay-relief-aligned.png','ordering/assets/emblem-small.png'].includes(file))
     return route.fulfill({path:path.join(__dirname,'..',file)});
    errors.push(url);return route.abort();
   });
   await page.addInitScript(installFixture);
   await page.goto(root);
   const emit=async data=>{await page.evaluate(d=>window.mock.emit(d),data);await settle(page);};
   const prepare=async stage=>{await page.evaluate(([r,s])=>window.__ccx.shop(r,s),[role,stage]);await settle(page);};
   const snapshot=()=>page.evaluate(()=>window.__ccx.snapshot());
   const calls=()=>page.evaluate(()=>window.mock.actions);
   const strip=page.locator('.release-strip'),tab=page.locator('.tabs [data-tab=more]');
   const panel=page.locator('details[data-more-section=updates]');
   const check=panel.locator('[data-upgrade=check]'),apply=panel.locator('[data-upgrade=apply]');
   const shot=name=>page.screenshot({path:path.join(outputDir,'version-'+name+'-'+width+'.png')});
   const tap=async el=>{await el.evaluate(n=>n.scrollIntoView({block:'center'}));await settle(page);await el.tap();await settle(page);};
   const dot=async visible=>{
    assert.equal(await tab.evaluate(el=>el.classList.contains('has-release')),visible);
    assert.equal(await tab.getAttribute('aria-label'),visible?'更多，有新版可用':null);
    if(visible)assert.ok(await tab.evaluate(el=>parseInt(getComputedStyle(el,'::after').width)>=6));
   };
   const layout=async region=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const sizes=await region.locator('button:visible').evaluateAll(list=>list.map(el=>{
     const r=el.getBoundingClientRect();return [r.left,r.right,r.width,r.height];
    }));
    assert.equal(sizes.length,2);
    for(const [left,right,w,h] of sizes)assert.ok(left>=0&&right<=width+1&&Math.min(w,h)>=44,JSON.stringify(sizes));
   };
   const noStrip=async()=>{
    // Allow the idle offer's 900 ms debounce to expire before checking absence.
    await page.waitForTimeout(1150);
    assert.equal(await strip.count(),0);
   };
   const ready={ready:'22eebbaaeeaa9988',latest:'22eebbaaeeaa9988',verified:true,checked:Date.now(),summary:'稳定性改进'};
   await prepare('finalized');await dot(false);
   assert.equal(await page.evaluate(()=>window.mock.why()),'');
   const final=await snapshot();
   await emit({...ready,notice:true});await noStrip();await dot(true);
   await emit({notice:false});await strip.waitFor({state:'visible'});
   assert.match(await strip.textContent(),/新版已准备好/);await layout(strip);await shot('idle');
   await tap(strip.locator('[data-upgrade=later]'));await dot(true);
   assert.equal(await strip.count(),0);assert.deepEqual(await calls(),['later']);
   await page.evaluate(()=>window.__ccx.redraw());
   await emit({later:false});await noStrip();
   assert.equal(await snapshot(),final);
   await prepare('draft');const draft=await snapshot();
   const current={...ready,ready:'33aabbccddeeff00',latest:'33aabbccddeeff00'};
   await emit(current);await dot(true);await noStrip();await shot('draft');
   assert.equal(await page.evaluate(()=>window.mock.view()),'count');
   await tap(tab);assert.equal(await panel.evaluate(el=>el.open),false);
   assert.equal(await panel.locator('summary').textContent(),'版本与更新');
   await tap(panel.locator('summary'));await layout(panel);
   assert.deepEqual(await panel.locator('dd').allTextContents().then(v=>v.slice(0,3)),['11aabbccddeeff00',current.ready,current.latest]);
   assert.match(await panel.textContent(),/稳定性改进/);
   await panel.evaluate(el=>el.scrollIntoView({block:'center'}));await page.waitForTimeout(250);await shot('more');
   await tap(apply);assert.match(await panel.textContent(),/另一个页面仍在使用/);
   await tap(check);assert.equal(await check.isDisabled(),true);
   assert.equal(await apply.isEnabled()&&await apply.isVisible(),false);
   await emit({checking:false,ready:'',message:'新版尚未就绪，会自动重试'});
   await dot(false);assert.equal(await apply.isVisible(),false);assert.match(await panel.textContent(),/尚未就绪/);
   await tap(check);await emit({checking:false,verified:false,message:'暂未核实最新版，稍后重试'});
   assert.equal(await panel.locator('[data-edition="2"]').textContent(),'暂未核实');
   assert.equal(await panel.locator('[data-edition="4"]').isVisible(),false);
   assert.equal(await check.isEnabled(),true);assert.equal(await apply.isVisible(),false);
   await emit({...current,message:''});await page.evaluate(()=>window.__ccx.redraw());await settle(page);
   assert.equal(await panel.evaluate(el=>el.open),true);await layout(panel);
   await tap(page.locator('.tabs [data-tab=count]'));await tap(tab);
   assert.equal(await panel.evaluate(el=>el.open),false);
   assert.equal(await snapshot(),draft);
   await emit({current:current.latest,ready:'',message:'已是最新版本'});await dot(false);
   assert.deepEqual(await calls(),['later','apply','check','check']);
   assert.deepEqual(errors,[]);
   await ctx.close();
   console.log(engine,width,role,'PASS release strip, quiet notices, badge, version status, retry and re-entry');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e,errors);process.exitCode=1;});
