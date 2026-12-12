'use strict';
const assert=require('node:assert/strict');
const {chromium}=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const Core=require('../count-core.js'),source=require('../current-order.json'),T=require('../redesign-preview/trace.cjs');
const code=require('esbuild').buildSync({stdin:{contents:"window.T=require('./redesign-preview/trace.cjs');window.Core=require('./count-core.js')",resolveDir:process.cwd()},bundle:true,write:false}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 const base={...Core.create(source,'2026-12-11','fake'),scope:['kr']},first=Core.clone(base);
 Core.edit(first,'kr:7','decision','skip');const local=Core.clone(first);T.hint(local,'kr:7','a','next');
 T.record(base,first,Core,'a','于姐','save',local);
 const next=Core.clone(first);Core.edit(next,'kr:4','quantity','2');T.record(first,next,Core,'b','大伟');
 const d=Core.clone(next);T.record(next,d,Core,'c','老板娘','finalize');d.status='reviewed';
 for(const width of [320,360,393,440]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>');
  await page.addStyleTag({path:'redesign-preview/preview.css'});await page.addScriptTag({content:code});
  await page.evaluate(d=>{
   const old={...d,date:'2026-12-10',trace:null,id:'old'};
   const row={id:'old',snapshot:JSON.stringify(old),orderStage:'finalized'};
   const version={orderStage:'finalized',revision:1,updatedByName:'大伟',quantities:{'kr:3':2000},units:{'kr:3':'통'}};
   window.demo={onDate:async()=>[row],listPage:async()=>({records:[row]}),history:async id=>{
    if(id==='current')return new Promise(resolve=>window.resume=()=>resolve([{...version,updatedByName:'延迟返回'}]));
    return [{...version,revision:2,updatedByName:'于姐',quantities:{'kr:3':3000}},version];
   }};
   const opener=document.createElement('button');opener.textContent='盘货轨迹';document.body.append(opener);
   opener.onclick=trigger=>T.open({Core,record:{draft:d,orderId:'current'},api:demo,trigger});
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
  await page.fill('input[type=search]','大葱');assert.match(await content(),/于姐 · 直接下一项/);
  await page.click('.tr-row');await page.click('[data-tr=history]');assert.match(await content(),/未记录/);
  await page.click('[data-tr=back]');await page.fill('input[type=search]','');
  await page.click('[data-i="2"]');assert.match(await content(),/于姐 → 大伟/);assert.doesNotMatch(await content(),/大葱/);
  await page.click('[data-i="1"]');assert.match(await content(),/老板娘 · 确认整单/);
  await page.click('[data-i="3"]');assert.match(await content(),/大葱/);
  await page.click('[data-i="4"]');await page.fill('input[type=date]','2026-12-10');
  await page.waitForSelector('.cloud-version');
  await page.evaluate(()=>resume());
  assert.match(await content(),/于姐 · 定稿后修改/);assert.match(await content(),/2통 → 3통/);
  assert.match(await content(),/大伟 · 首次定稿/);assert.doesNotMatch(await content(),/延迟返回/);
  assert.equal(await page.locator('[data-tr=restore]').count(),0);
  await page.click('[data-i="0"]');await page.fill('input[type=date]','2026-12-10');await page.waitForSelector('.tr-row');
  assert.match(await content(),/操作人未记录/);
  assert(await page.evaluate(()=>[...document.querySelectorAll('dialog,main,article,nav')].every(x=>x.scrollWidth<=x.clientWidth+1)));
  await page.click('[data-tr=back]');await page.waitForSelector('dialog',{state:'detached'});
  await page.evaluate(d=>{
   window.allowed=true;
   T.open({Core,api:demo,opened:{id:'old',snapshot:JSON.stringify(d),orderStage:'pending'},canRestore:id=>id==='old'&&allowed,restore:(id,v)=>window.loaded=v.revision});
  },d);
  await page.click('[data-i="4"]');await page.waitForSelector('[data-tr=restore]');
  await page.evaluate(()=>window.allowed=false);
  await page.locator('[data-tr=restore]').last().click();assert.match(await content(),/状态已变化/);
  assert.equal(await page.evaluate(()=>window.loaded),undefined);
  await page.evaluate(()=>window.allowed=true);await page.click('[data-i="4"]');
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-tr=restore]').last().click();
  await page.waitForSelector('dialog',{state:'detached'});assert.equal(await page.evaluate(()=>window.loaded),1);
  assert.deepEqual(errors,[]);await page.close();console.log('PASS',width);
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
