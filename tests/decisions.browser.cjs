'use strict';
// Trusted taps on the real order controls. All reads and writes are isolated.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const prelude=fs.readFileSync(path.join(__dirname,'mobile-workflow.browser.cjs'),'utf8')
 .split('(async()=>{\n const browser=')[0]
 .replace('<div id="toast"','<div id="network-note" hidden>网络已断开</div><div id="toast"')
 .replace(' state(){return {screen,',String.raw`
 prepareArchive(){
  this.setup('owner','finalized');shopEpoch=sessionEpoch;this.sealed=0;screen='more';moreSections.history=true;
  api.sealHistory=async active=>{
   if(!active())throw Error('账号已切换');
   this.sealed++;return {orders:3,versions:7,drafts:2,heads:1,created:this.sealed===1?13:0};
  };
  render();
 },
 openLong(){
  const base=Core().create(source,'2026-12-13','count-split');base.scope=['kr'];
  const first=C.clone(base);Core().edit(first,'kr:7','decision','skip');
  Shared.trace.record(base,first,Core(),'a','于姐');
  const next=C.clone(first);delete next.trace;Core().edit(next,'kr:4','quantity','2');
  const start=C.clone(first);delete start.trace;
  Shared.trace.record(start,next,Core(),'b','大伟');
  next.trace.previous='prev-2345678901';
  let count=0;
  const peerApi={readTracePage:async()=>{if(!count++)throw Error('network');return first;}};
  Shared.trace.open({Core:Core(),api,peerApi,record:{draft:next,orderId:next.id}});
 },
 advance(){peerLatest.revision++;},
 discard(){this.response='pending';ask('放弃原单修改','放弃并查看当前盘货','当前修改还没提交。',true).then(x=>this.response=x);},
 input(){this.response='pending';decision({title:'大葱',body:'输入数量',input:'0.5',action:'保存到本机'}).then(x=>this.response=x);},
 choices(){this.response='pending';decision({title:'大葱 · 订货冲突',body:'请选择要保留的结果。',choices:[['1','保留本机　2 봉'],['2','采用云端　3 봉']]}).then(x=>this.response=x);},
 state(){return {screen,`);
const run=String.raw`
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});
 try{
  for(const [width,height] of [[320,568],[360,800],[393,852],[440,956]]){
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
   const errors=[];page.setDefaultTimeout(5500);
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',d=>{errors.push('Native dialog '+d.type());void d.dismiss();});
   await page.route('**/*',r=>r.request().url()==='https://ccx.invalid/ordering/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
   await page.goto('https://ccx.invalid/ordering/');
   await page.evaluate(()=>window.__ccx.prepareArchive());
   const begin=page.locator('[data-act=seal-old]'),sheet=page.locator('.ccx-sheet[open]');
   const count=()=>page.evaluate(()=>window.__ccx.sealed);
   // Tap the real backdrop, not the dialog's own empty padding. A decision
   // must stay pending, with the original sheet and underlying order intact.
   const tapOutside=async()=>{
    const el=await sheet.elementHandle(),box=await el.boundingBox();
    assert.ok(box.y>8);
    const before=await page.evaluate(()=>window.__ccx.state());
    await page.touchscreen.tap(Math.floor(width/2),Math.floor(box.y/2));
    await settle(page);
    assert.equal(await el.evaluate(d=>d.isConnected&&d.open),true);
    assert.deepEqual(await page.evaluate(()=>window.__ccx.state()),before);
    await el.dispose();
   };
   await begin.tap();await sheet.waitFor();
   const layout=await sheet.evaluate(el=>({
    bottom:el.getBoundingClientRect().bottom,viewport:innerHeight,wide:el.scrollWidth>el.clientWidth+1,
    safe:document.activeElement===el.querySelector('h2'),
    height:Math.min(...Array.from(el.querySelectorAll('button'),b=>b.getBoundingClientRect().height))
   }));
   assert(Math.abs(layout.bottom-layout.viewport)<2);assert.equal(layout.wide,false);
   assert(layout.safe);assert(layout.height>=44);
   await page.screenshot({path:path.join(outputDir,'archive-'+width+'.png')});
   await tapOutside();assert.equal(await count(),0);
   await sheet.locator('[data-sheet=cancel]').tap();assert.equal(await count(),0);
   await begin.tap();await page.evaluate(()=>window.__ccx.advance());
   await sheet.locator('[data-sheet=accept]').tap();
   assert.equal(await count(),0);assert.match(await page.innerText('#toast'),/已变化/);
   for(const expected of [13,0]){
    await begin.tap();await sheet.locator('[data-sheet=accept]').tap();
    await page.locator('[data-vault-status]').getByText(new RegExp('新增 '+expected+' 份')).waitFor();
   }
   assert.equal(await count(),2);
   await page.evaluate(()=>window.__ccx.discard());
   await sheet.locator('[data-sheet=danger]').waitFor();
   await tapOutside();assert.equal(await page.evaluate(()=>window.__ccx.response),'pending');
   await sheet.locator('[data-sheet=cancel]').tap();
   assert.equal(await page.evaluate(()=>window.__ccx.response),null);
   await page.evaluate(()=>window.__ccx.input());await sheet.locator('input').fill('1.25');
   await tapOutside();assert.equal(await page.evaluate(()=>window.__ccx.response),'pending');
   assert.equal(await sheet.locator('input').inputValue(),'1.25');
   await sheet.locator('[data-sheet=accept]').tap();
   assert.equal(await page.evaluate(()=>window.__ccx.response),'1.25');
   await page.evaluate(()=>window.__ccx.choices());
   await tapOutside();assert.equal(await page.evaluate(()=>window.__ccx.response),'pending');
   await page.keyboard.press('Escape');
   assert.equal(await page.evaluate(()=>window.__ccx.response),null);
   await page.evaluate(()=>window.__ccx.choices());await sheet.locator('[data-sheet=choice]').last().tap();
   assert.equal(await page.evaluate(()=>window.__ccx.response),'2');
   await page.context().setOffline(true);await page.locator('#network-note').waitFor();
   await page.context().setOffline(false);await page.locator('#network-note').waitFor({state:'hidden'});
   await page.evaluate(()=>window.__ccx.openLong());
   const article=page.locator('dialog.ccx-trace article');
   await page.locator('[data-tr=retry-pages]').waitFor();
   assert.doesNotMatch(await article.innerText(),/匹配|共 \d+/);
   await page.locator('[data-tr=retry-pages]').tap();
   await page.selectOption('select[aria-label=操作人]',{label:'于姐'});
   await page.selectOption('select[aria-label=订货状态]',{label:'不订'});
   assert.match(await article.innerText(),/匹配 1 样/);
   assert.equal(await article.locator('[data-id="kr:7"]').count(),1);
   assert.deepEqual(errors,[]);console.log('PASS',report.engine,width,'safe choices, seal, stale decision, retry, cross-page attribution');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});`;
vm.runInThisContext('(function(require,__filename,__dirname){'+prelude+run+'\n})',{filename:__filename})(require,__filename,__dirname);
