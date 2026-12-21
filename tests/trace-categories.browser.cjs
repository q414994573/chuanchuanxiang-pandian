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
  const base=Core.create(source,'2026-12-12','count-demo');
  const first=Core.clone(base);
  for(const id of ['kr:7','other:18']){
   Core.edit(first,id,'decision','skip');T.hint(first,id,'a','next');
  }
  T.record(base,first,Core,'a','甲','save',Core.clone(first));
  const d=Core.clone(first);Core.edit(d,'kr:4','quantity','3');T.record(first,d,Core,'b','乙');
  for(const width of [320,360,393,440]){
   const page=await browser.newPage({viewport:{width,height:740},isMobile:true,hasTouch:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>');
   await page.addStyleTag({path:'redesign-preview/preview.css'});await page.addScriptTag({content:code});
   await page.evaluate(d=>{
    window.reads=[];
    window.demo={
     onDate:async date=>['old','another'].map((id,i)=>({id,date,orderStage:'finalized',revision:2,
      snapshot:JSON.stringify({...d,date,id,scope:i?['kr']:['kr','other'],trace:null})})),
     listPage:async()=>({records:[]}),
     history:async(id,rev)=>{
      reads.push([id,rev]);
      if(id==='old'&&rev===1)return new Promise(r=>window.late=()=>r([{revision:1,orderStage:'finalized',updatedByName:'迟到的甲'}]));
      return id==='another'?[{revision:1,orderStage:'finalized',updatedByName:'乙'}]:[];
     }
    };
    const launch=document.createElement('button');launch.id='launch';launch.textContent='盘货轨迹';
    launch.onclick=trigger=>T.open({trigger,Core,record:{draft:d,orderId:'current'},api:demo});
    document.body.append(launch);
   },d);
   await page.tap('#launch');
   assert.equal(await page.locator('[data-tr=back]').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
   const bar=page.locator('.tr-categories'),rows=page.locator('.tr-row'),body=page.locator('article');
   const counts=()=>bar.locator('small').evaluateAll(els=>els.map(e=>+e.innerText));
   const cat=id=>page.locator('[data-cat="'+id+'"]').tap();
   const tab=i=>page.locator('[data-i="'+i+'"]').tap();
   const name=page.locator('[type=search]');
   assert.deepEqual(await counts(),[152,55,76,16,5]);
   assert(await page.evaluate(()=>[...document.querySelectorAll('dialog,main,nav,article,.tr-categories,.tr-categories button')].every(e=>e.scrollWidth<=e.clientWidth+1)));
   if(process.env.CCX_TRACE_SCREEN)await page.screenshot({path:process.env.CCX_TRACE_SCREEN+'/'+engine+width+'.png'});
   await cat('drinks');assert.equal(await rows.count(),5);
   await page.selectOption('[aria-label="操作人"]','a');await page.selectOption('[aria-label="订货状态"]',{label:'不订'});
   assert.deepEqual(await counts(),[2,1,0,0,1]);assert.equal(await rows.count(),1);
   assert.match(await body.innerText(),/雪碧/);
   await name.fill('大葱');assert.equal(await rows.count(),0);
   assert.match(await body.innerText(),/没有符合/);assert.deepEqual(await counts(),[1,1,0,0,0]);
   await cat('');assert.equal(await rows.count(),1);await name.fill('');
   await tab(3);assert.equal(await rows.count(),2);
   await cat('kr');assert.equal(await rows.count(),1);
   await rows.first().tap();await page.tap('[data-tr=history]');await page.tap('[data-tr=back]');
   assert.equal(await bar.locator('[aria-pressed=true]').getAttribute('data-cat'),'kr');
   await tab(2);assert(await bar.isHidden());assert.match(await body.innerText(),/甲 → 乙/);
   await tab(1);assert.match(await body.innerText(),/大葱/);
   await page.selectOption('[aria-label="操作人"]','');await page.selectOption('[aria-label="订货状态"]',{label:'全部状态'});
   await cat('cn');assert.match(await body.innerText(),/甲 → 乙/);
   await tab(4);assert(await bar.isHidden());
   await tab(0);await page.fill('input[type=date]','2026-12-11');
   await rows.first().waitFor();assert.deepEqual(await counts(),[71,55,16]);
   assert.equal(await rows.count(),71);
   await page.selectOption('[aria-label="选择盘货"]','1');assert(await bar.isHidden());
   await page.evaluate(()=>late());assert.match(await body.innerText(),/首次定稿人 乙/);
   assert.doesNotMatch(await body.innerText(),/迟到的甲/);
   assert.match(await body.innerText(),/没有保存逐项盘货轨迹/);assert.doesNotMatch(await rows.first().innerText(),/操作人未记录|0 条/);
   await page.selectOption('[aria-label="选择盘货"]','0');assert.match(await body.innerText(),/首次定稿人 迟到的甲/);
   assert.deepEqual(await page.evaluate(()=>reads),[['current',Number.MAX_SAFE_INTEGER],['old',1],['another',1]]);
   assert.deepEqual(errors,[]);await page.close();cases.push({width,pass:true});console.log('PASS',engine,browser.version(),width);
  }
  const dir=process.env.CCX_BROWSER_OUTPUT;
  if(dir){
   const fs=require('node:fs');
   fs.mkdirSync(dir,{recursive:true});
   fs.writeFileSync(require('node:path').join(dir,'trace-categories-report.json'),JSON.stringify({
    engine,browserVersion:browser.version(),cases,passed:cases.length,failed:0,errors:[]
   },null,2));
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
