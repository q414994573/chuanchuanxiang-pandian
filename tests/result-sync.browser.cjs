'use strict';
// Run the application's real count, order and trace renderers in a single mobile session.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8')
 .split('(async()=>{\n const browser=')[0].replace(' state(){return {screen,',String.raw`
 startCart(){
  this.setup('editor','draft');
  draft=Core().create(source,'2026-12-13','count-results');
  draft.scope=['kr','cn','other','drinks'];draft.seen={};draft.deferred={};draft.ackWrong={};
  const change=(uid,n,edits)=>{
   const old=C.clone(draft);
   for(const [id,value] of Object.entries(edits)){
    if(value==='hold'){draft.deferred[id]=true;continue;}
    Core().edit(draft,id,value==='skip'?'decision':'quantity',value);
   }
   Shared.trace.record(old,draft,Core(),uid,n);
  };
  change('b','于姐',{'kr:7':'skip','kr:4':'2','cn:4':'skip','cn:21':'skip','other:18':'skip','kr:3':'hold','kr:5':'2','cn:3':'1.','cn:45':'2'});
  change('a','大伟',{'kr:4':'skip','kr:5':'hold'});
  change('c','老板娘',{'cn:21':'0.5'});
  peerLatest=peerBase={orderId:draft.id,localId:draft.id,revision:5,draft:C.clone(draft),stage:'draft'};
  peerApi.amend=async()=>{throw Error('Unexpected network write')};
  api.onDate=async()=>[];
  window.versionReads=0;
  api.history=async()=>{window.versionReads++;return new Promise(resolve=>{window.finishVersions=()=>resolve([]);});};
  screen='count';viewCat='kr';orderCat='kr';render();
 },
 minuteCart(){
  this.startCart();shopEpoch=sessionEpoch;
  peerLatest=peerBase={...peerBase,date:draft.date,mutationId:'test-minute',updatedAt:null};render();
 },
 serverStamp(utc){peerReceive({...peerBase,updatedAt:utc});},
 switchView(name){screen=name;render();},
 incoming(delta=1){
  const next=C.clone(peerBase.draft);Core().edit(next,'kr:7','quantity','3');
  Shared.trace.record(peerBase.draft,next,Core(),'a','大伟');
  peerReceive({...peerBase,draft:next,revision:peerBase.revision+delta});
 },
 traceClosed(){return traceRefresh===null;},
 state(){return {screen,`);
const spec=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});
 report.browserVersion=browser.version();
 try{for(const width of [320,393,440]){
  const ctx=await browser.newContext({viewport:{width,height:844},timezoneId:'America/New_York',isMobile:true,hasTouch:true});
  const page=await ctx.newPage();page.setDefaultTimeout(8000);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.route('**/*',r=>r.request().url()==='https://ccx.invalid/ordering/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await page.goto('https://ccx.invalid/ordering/');
  await page.evaluate(()=>window.__ccx.startCart());
  const view=name=>page.evaluate(n=>window.__ccx.switchView(n),name);
  const read=async selector=>page.locator(selector).innerText();
  const ids=()=>page.locator('.tr-row').evaluateAll(rows=>rows.map(row=>row.dataset.id));
  const counts=()=>page.locator('.tr-categories small').evaluateAll(rows=>rows.map(row=>+row.textContent));
  const pick=async (user,status)=>{
    await page.selectOption('[aria-label="操作人"]',{label:user});
    await page.selectOption('[aria-label="订货状态"]',{label:status});
  };
  await runCase(width+' same 149 goods on three pages',async()=>{
   assert.match(await read('[data-act=jumpcat][data-cat=kr]'),/韩国 2\/53/);
   assert.match(await read('[data-act=scope-filter]'),/未完成 · 144/);
   await view('order');
   assert.match(await read('[data-draft-progress]'),/已盘 5\/149 · 142 项未盘 · 2 项待定/);
   assert.match(await read('[data-act=ordercat][data-cat=cn]'),/中国 1样/);
   await view('more');await page.tap('[data-act=trace-open]');
   await pick('于姐','不订');
   assert.deepEqual(await ids(),['kr:7','cn:4','other:18']);assert.deepEqual(await counts(),[3,1,1,0,1]);
   assert.match(await read('article'),/匹配 3 样/);
   await pick('于姐','待定');assert.deepEqual(await ids(),['kr:3']);
   await pick('全部人员','已订');assert.deepEqual(await ids(),['cn:21']);
   await pick('全部人员','未盘');assert.equal((await ids()).length,142);
   await pick('于姐','未盘');assert.equal((await ids()).length,0);
  });
  await runCase(width+' existing watch updates the open filter without a second read',async()=>{
   await pick('于姐','不订');await page.tap('[data-tr=cat][data-cat=kr]');
   assert.deepEqual(await ids(),['kr:7']);
   await page.evaluate(()=>window.__ccx.incoming(-1));assert.deepEqual(await ids(),['kr:7']);
   await page.evaluate(()=>window.__ccx.incoming());assert.deepEqual(await ids(),[]);
   assert.deepEqual(await counts(),[2,0,1,0,1]);
   assert.match(await read('article'),/没有符合条件/);
   await page.tap('[data-i="1"]');
   assert.deepEqual(await counts(),[4,1,2,0,1]);assert.match(await read('article'),/大葱/);
   assert.equal(await page.locator('.tr-event').count(),1);
   assert.equal(await page.evaluate(()=>window.__ccx.reads),0);
  });
  await runCase(width+' in-flight order versions survive a draft save without a second read',async()=>{
   await page.tap('[data-i="4"]');
   assert.match(await read('article'),/正在读取订单版本/);
   await page.evaluate(()=>{window.__ccx.incoming(2);window.finishVersions();});
   assert.match(await read('article'),/暂无已提交的订单版本/);
   assert.equal(await page.evaluate(()=>window.versionReads),1);
  });
  await runCase(width+' empty date and closing detach the watch',async()=>{
   await page.tap('[data-i="0"]');await page.fill('[aria-label="订单日期"]','2026-12-05');
   await page.getByText('这一天没有可查看的盘货记录').waitFor();
   await page.tap('[data-tr=back]');await page.waitForSelector('dialog',{state:'detached'});
   assert.equal(await page.evaluate(()=>window.__ccx.traceClosed()),true);
  });
  await runCase(width+' late timestamp retains filter, field focus, day and draft',async()=>{
   await page.evaluate(()=>window.__ccx.minuteCart());
   const stamp=page.locator('.shop-order-date .head-time');
   assert.equal(await stamp.innerText(),'更新时间同步中');
   const search=page.locator('.bar #find').first();
   await search.focus();
   await page.evaluate(()=>window.__ccx.serverStamp('2026-12-13T14:59:59.999Z'));
   assert.equal(await stamp.innerText(),'23:59 更新');
   assert(await search.evaluate(el=>el===document.activeElement));
   await view('order');assert.equal(await stamp.innerText(),'23:59 更新');
   await view('more');await page.tap('[data-act=trace-open]');await pick('于姐','不订');
   assert.equal(await read('[data-tr-time]'),'23:59 更新');
   await page.evaluate(()=>window.__ccx.serverStamp('2026-12-13T15:07:28Z'));
   assert.equal(await read('[data-tr-time]'),'12-14 00:07 更新');
   assert.equal(await page.inputValue('[aria-label="订单日期"]'),'2026-12-13');
   assert.deepEqual(await ids(),['kr:7','cn:4','other:18']);
   assert.equal(await page.evaluate(()=>window.__ccx.reads),0);
   await page.tap('[data-tr=back]');await view('count');
   assert.match(await read('.shop-order-date'),/12月13日（周日）.*12-14 00:07 更新/s);
   assert(await stamp.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
  await ctx.close();
 }}finally{await browser.close();}
 report.passed=report.cases.filter(x=>x.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,'result-sync-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({engine:report.engine,passed:report.passed,failed:report.failed,errors:report.errors}));
 if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+spec+'\n})',{filename:__filename})(require,__filename,__dirname);
