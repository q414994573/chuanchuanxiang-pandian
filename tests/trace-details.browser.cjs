'use strict';
// Exercise the real trace dialog with synthetic records, without a cloud session.
const assert=require('node:assert/strict');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const code=require('esbuild').buildSync({entryPoints:['redesign-preview/trace-view.cjs'],globalName:'openTrace',bundle:true,write:false}).outputFiles[0].text;

function fixture({test=false,long=false}){
 const date='2026-12-15',id='kr:sample',t=m=>Date.parse(date+'T21:'+m+':00+09:00');
 const events=[
  {id,t:t('05'),n:'于姐',u:'a',k:'直接下一项',a:'未盘',b:'不订'},
  {t:t('20'),n:'老板娘',u:'c',k:'确认整单'},
  {id,t:t('21'),n:'大伟',u:'b',k:'定稿后修改',a:'不订',b:'1봉'}
 ];
 if(long){
  for(let i=0;i<12;i++)events.push({id,t:t('21'),n:'大伟',u:'b',k:'定稿后修改',a:i%2?'待定1봉':'1봉',b:i%2?'1봉':'待定1봉'});
 }
 const d={id:'count-sample',scope:['kr'],status:'reviewed',date,catalog:[{id,cat:'kr',name:'꽃빵',alias:'花卷',unit:'봉'}],
  items:{[id]:{quantity:'1',decision:'order',unit:'봉'}},trace:{id:'count-sample',events}};
 const row={id:'count-real',date,revision:1,orderStage:'finalized',snapshot:JSON.stringify(d),updatedAt:t('22')};
 const mock={...row,id:'test-count-demo',revision:7};
 window.feedback=[];
 window.openTrace({test,Core:{inScope:()=>true},record:{orderId:test?mock.id:row.id,draft:d,updatedAt:t('22')},
  feedback:e=>feedback.push(e.target.closest('[data-tr]')?.dataset.tr||'change'),
  api:{
   history:async()=>[{...row,revision:3,updatedByName:'第三人'},row],
   onDate:async day=>[row,mock].map(x=>({...x,date:day,quantities:{[id]:x.revision*1000},units:{[id]:'봉'}})),
   listPage:async cursor=>cursor?{records:[mock,row]}:{records:[test?row:mock],hasMore:true,cursor:'next'}
  }});
}
async function check(browser,width){
 const page=await browser.newPage({viewport:{width,height:784},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{errors.push('Unexpected network request');return r.abort()});
 const el=s=>page.locator(s),tap=k=>page.tap('[data-tr="'+k+'"]'),tab=i=>page.tap('[data-i="'+i+'"]');
 const text=()=>el('article').innerText();
 try{
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">');
  await page.addStyleTag({path:'redesign-preview/preview.css'});
  await page.addScriptTag({content:code});
  for(const test of [false,true]){
   await page.evaluate(fixture,{test,long:test});
   assert.match(await text(),/最近整单定稿人 老板娘 21:20/);
   assert.match(await el('.tr-row').innerText(),/大伟 · 定稿后修改 · 21:21/);
   await tap('item');
   assert.deepEqual(await page.evaluate(()=>feedback),['item']);
   assert.equal(await el('.tr-row').count(),1);
   assert.equal(await el('.tr-details li').count(),test?8:2);
   assert.doesNotMatch(await el('.tr-row').innerText(),/大伟|定稿后修改/);
   assert.equal(await el('.tr-event em').count(),1);
   assert.match(await el('.tr-event').last().innerText(),/不订 → 1봉|待定（原为1봉） → 1봉/);
   assert.equal(await page.evaluate(()=>{
    const q=s=>document.querySelector(s);
    return q('.tr-meta').getBoundingClientRect().left>q('.tr-row strong').getBoundingClientRect().left+15&&
     Number(getComputedStyle(q('.tr-meta')).fontWeight)<Number(getComputedStyle(q('.tr-row strong')).fontWeight)&&
     [...document.querySelectorAll('article,section,.tr-row,.tr-details,li,button')].every(el=>el.scrollWidth<=el.clientWidth+1);
   }),true);
   if(test){
    await tap('earlier');
    assert.equal(await el('.tr-details li').count(),14);
    assert.equal(await el('.tr-event em').count(),1);
    assert.deepEqual(await page.evaluate(()=>feedback),['item','earlier']);
   }
   assert.match(await el('.tr-event').first().innerText(),/21:05.*于姐 · 直接下一项/);
   assert.doesNotMatch(await el('.tr-details').innerText(),/确认整单/);
   await tap('history');
   assert.match(await text(),/本页未找到/);
   await tap('more');
   assert.match(await text(),test?/第 7 版/:/第 1 版/);
   assert.doesNotMatch(await text(),test?/第 1 版/:/第 7 版/);
   await tap('back');
   assert.equal(await el('.tr-details li').count(),test?14:2);
   await tap('item');assert.equal(await el('.tr-details').count(),0);
   await page.selectOption('[aria-label="操作人"]','a');
   await page.selectOption('[aria-label="订货状态"]',{label:'不订'});
   assert.equal(await el('.tr-row').count(),0);
   assert.match(await el('#tr-scope').innerText(),/最后操作人/);
   await tab(1);
   assert.match(await el('#tr-scope').innerText(),/当时操作人/);
   assert.equal(await el('.tr-event').count(),1);
   assert.match(await el('.tr-event').innerText(),/21:05.*于姐/);
   await tab(4);assert.match(await text(),/中间版本不完整/);assert.doesNotMatch(await text(),/第三人 · 定稿后修改/);
   await tab(0);await page.fill('[aria-label="订单日期"]','2026-12-14');
   await el('.tr-row').waitFor();
   assert.equal(await el('[aria-label="选择盘货"] option').count(),1);
   assert.equal(await el('.tr-row b').innerText(),test?'7봉':'1봉');
   await tap('back');await el('dialog').waitFor({state:'detached'});
  }
  assert.deepEqual(errors,[]);console.log('PASS trace details',engine,width);
 }finally{await page.close();}
}
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{for(const width of [320,390,440])await check(browser,width);}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
