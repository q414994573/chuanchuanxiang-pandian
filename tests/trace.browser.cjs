'use strict';
const assert=require('node:assert/strict');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const Core=require('../count-core.js'),source=require('../current-order.json'),T=require('../redesign-preview/trace.cjs');
const code=require('esbuild').buildSync({stdin:{contents:"window.T=require('./redesign-preview/trace.cjs');window.Core=require('./count-core.js')",resolveDir:process.cwd()},bundle:true,write:false}).outputFiles[0].text;
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 const cases=[];
 try{
 const base={...Core.create(source,'2026-12-11','fake'),scope:['kr']},first=Core.clone(base);
 Core.edit(first,'kr:7','decision','skip');const local=Core.clone(first);T.hint(local,'kr:7','a','next');
 T.record(base,first,Core,'a','于姐','save',local);
 const next=Core.clone(first);Core.edit(next,'kr:4','quantity','2');T.record(first,next,Core,'b','大伟');
 const d=Core.clone(next);T.record(next,d,Core,'c','老板娘','finalize');d.status='reviewed';
 for(const e of T.events(d))e.t=Date.parse(e.n==='于姐'?'2026-12-11T14:59:59Z':'2026-12-11T15:04:55Z');
 for(const width of [320,360,393,440]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>');
  await page.addStyleTag({path:'redesign-preview/preview.css'});await page.addScriptTag({content:code});
  await page.evaluate(d=>{
   const old={...d,date:'2026-12-10',trace:null,id:'old'};
   const row={id:'old',updatedAt:'2026-12-10T12:37:29Z',snapshot:JSON.stringify(old),orderStage:'finalized'};
   const version={updatedAt:'2026-12-10T11:22:58Z',orderStage:'finalized',revision:1,updatedByName:'大伟',quantities:{'kr:3':2000},units:{'kr:3':'통'}};
   window.demo={onDate:async()=>[row],listPage:async()=>({records:[row]}),history:async id=>{
    if(id==='current')return new Promise(resolve=>window.resume=()=>resolve([{...version,updatedByName:'延迟返回'}]));
    return [{...version,updatedAt:row.updatedAt,revision:2,updatedByName:'于姐',quantities:{'kr:3':3000}},version];
   }};
   const opener=document.createElement('button');opener.textContent='盘货轨迹';document.body.append(opener);
   window.latestReads=0;
   const peerApi={read:async()=>{
    if(++window.latestReads===1)throw Error('offline');
    return {draft:d,orderId:'current'};
   }};
   window.feedbackEvents=[];
   window.observeTone=e=>feedbackEvents.push(e.target.closest('button')?.dataset.sheet||
    e.target.closest('button')?.dataset.tr||e.target.getAttribute('aria-label')||'entry');
   opener.onclick=trigger=>T.open({Core,record:{draft:d,orderId:'current'},api:demo,peerApi,trigger,feedback:observeTone});
  },d);
  const opener=page.locator('body > button'),back=page.locator('[data-tr=back]');
  await opener.tap();
  const ring=()=>back.evaluate(el=>getComputedStyle(el).outlineStyle);
  assert.equal(await ring(),'none');
  await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
  assert(await back.evaluate(el=>el===document.activeElement));assert.notEqual(await ring(),'none');
  await page.keyboard.press('Escape');await page.waitForSelector('dialog',{state:'detached'});
  await opener.focus();await page.keyboard.press('Enter');assert.notEqual(await ring(),'none');
  const content=()=>page.locator('article').innerText();
  assert.match(await content(),/定稿人 老板娘/);
  assert.match(await content(),/定稿人 老板娘 12-12 00:04/);
  assert.doesNotMatch(await content(),/\d\d:\d\d:\d\d/);
  const person=page.locator('[aria-label="操作人"]'),status=page.locator('[aria-label="订货状态"]');
  await person.selectOption('a');await status.selectOption({label:'不订'});
  await page.fill('input[type=search]','대파');
  // Simulated selectOption checks the event route. The audio engine itself
  // ignores synthetic changes. Search, redraws and Escape must not play.
  assert.deepEqual(await page.evaluate(()=>feedbackEvents),['entry','entry','操作人','订货状态']);
  assert.equal(await page.locator('.tr-row').count(),1);assert.match(await content(),/于姐 · 直接下一项/);
  assert.match(await content(),/于姐 · 直接下一项 · 23:59/);
  await person.selectOption('b');assert.equal(await page.locator('.tr-row').count(),0);
  await status.selectOption({label:'已订'});await page.fill('input[type=search]','蒜');
  assert.equal(await page.locator('.tr-row').count(),1);assert.match(await content(),/大伟 · 填写订货/);
  await person.selectOption('');await status.selectOption({label:'全部状态'});
  await page.fill('input[type=search]','大葱');assert.match(await content(),/于姐 · 直接下一项/);
  await page.click('.tr-row');await page.click('[data-tr=history]');assert.match(await content(),/未记录/);
  assert.match(await content(),/整单 · 21:37 更新/);
  await page.click('[data-tr=back]');await page.fill('input[type=search]','');
  await page.click('[data-i="2"]');assert.match(await content(),/于姐 → 大伟/);assert.doesNotMatch(await content(),/大葱/);
  await page.click('[data-i="1"]');assert.match(await content(),/老板娘 · 确认整单/);
  await page.click('[data-i="3"]');assert.match(await content(),/大葱/);
  await page.click('[data-i="4"]');await page.fill('input[type=date]','2026-12-10');
  await page.waitForSelector('.cloud-version');
  await page.evaluate(()=>resume());
  assert.match(await content(),/2026-12-10 21:37/);assert.match(await content(),/2026-12-10 20:22/);
  assert.doesNotMatch(await content(),/\d\d:\d\d:\d\d/);
  assert.match(await content(),/于姐 · 定稿后修改/);assert.match(await content(),/2통 → 3통/);
  assert.match(await content(),/大伟 · 首次定稿/);assert.doesNotMatch(await content(),/延迟返回/);
  assert.equal(await page.locator('[data-tr=restore]').count(),0);
  await page.click('[data-i="0"]');await page.fill('input[type=date]','2026-12-10');await page.waitForSelector('.tr-row');
  assert.match(await content(),/没有保存逐项盘货轨迹/);assert.doesNotMatch(await content(),/操作人未记录/);
  await page.evaluate(d=>{
   let offline=true;
   demo.onDate=async date=>{
    if(offline){offline=false;throw Error('offline');}
    return ['one','two'].map((id,i)=>({id,date,revision:1,orderStage:'finalized',snapshot:JSON.stringify({...d,id,date,trace:null}),quantities:{'kr:7':1000*(i+1)},units:{'kr:7':'단'}}));
   };
   demo.history=async id=>[{revision:1,updatedByName:id==='one'?'甲':'乙',orderStage:'finalized'}];
  },d);
  await page.fill('input[type=date]','2026-12-09');
  await page.click('[data-tr=retry]');await page.waitForSelector('.tr-row');
  await page.fill('input[type=search]','大葱');assert.match(await content(),/1단/);
  await page.click('[data-i="4"]');assert.match(await content(),/甲 · 首次定稿/);
  await page.selectOption('[aria-label="选择盘货"]','1');assert.match(await content(),/乙 · 首次定稿/);
  assert.deepEqual(await page.evaluate(()=>feedbackEvents.slice(-4)),['订单日期','retry','tab','选择盘货']);
  await page.click('[data-i="0"]');await page.fill('input[type=search]','大葱');assert.match(await content(),/2단/);
  await page.click('[data-tr=latest]');await page.click('[data-tr=retry]');
  assert.equal(await page.evaluate(()=>window.latestReads),2,'retry must request current, not the previous date');
  assert.equal(await page.inputValue('input[type=date]'),d.date);
  assert.match(await content(),/定稿人 老板娘/);
  assert(await page.evaluate(()=>[...document.querySelectorAll('dialog,main,article,nav')].every(x=>x.scrollWidth<=x.clientWidth+1)));
  await page.click('[data-tr=back]');await page.waitForSelector('dialog',{state:'detached'});
  await page.evaluate(d=>{
   window.allowed=true;
   T.open({Core,api:demo,feedback:observeTone,opened:{id:'old',snapshot:JSON.stringify(d),orderStage:'pending'},canRestore:id=>id==='old'&&allowed,restore:(id,v)=>window.loaded=v.revision});
  },d);
  await page.click('[data-i="4"]');await page.waitForSelector('[data-tr=restore]');
  await page.evaluate(()=>window.allowed=false);
  await page.locator('[data-tr=restore]').last().click();assert.match(await content(),/状态已变化/);
  assert.equal(await page.evaluate(()=>window.loaded),undefined);
  await page.evaluate(()=>window.allowed=true);await page.click('[data-i="4"]');
  await page.locator('[data-tr=restore]').last().click();await page.locator('[data-sheet=cancel]').click();
  assert.equal(await page.evaluate(()=>window.loaded),undefined);
  await page.locator('[data-tr=restore]').last().click();await page.locator('[data-sheet=accept]').click();
  assert.deepEqual(await page.evaluate(()=>feedbackEvents.slice(-4)),['restore','cancel','restore','accept']);
  await page.waitForSelector('dialog',{state:'detached'});assert.equal(await page.evaluate(()=>window.loaded),1);
  assert.deepEqual(errors,[]);await page.close();cases.push({width,pass:true});console.log('PASS',engine,browser.version(),width);
 }
  const dir=process.env.CCX_BROWSER_OUTPUT;
  if(dir){
   const fs=require('node:fs');
   fs.mkdirSync(dir,{recursive:true});
   fs.writeFileSync(require('node:path').join(dir,'trace-report.json'),JSON.stringify({
    engine,browserVersion:browser.version(),cases,passed:cases.length,failed:0,errors:[]
   },null,2));
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
