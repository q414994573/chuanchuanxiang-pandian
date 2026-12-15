'use strict';
// Render the same saved pair at each width. No login, boot or outgoing requests.
const assert=require('node:assert/strict');
const {confirmedProductEdits,productEditHtml}=require('../redesign-preview/product-edits-view.cjs');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const id='kr:flower',p={id,cat:'kr',name:'꽃빵',alias:'花卷',unit:'봉'},date='2026-12-15';
const initial={id,t:1,n:'于姐',u:'a',k:'直接下一项',a:'未盘',b:'不订'};
const amend={id,t:3,n:'大伟',u:'b',k:'定稿后修改',a:'不订',b:'1봉'};
function version(n){
 const item=n===1?{decision:'skip',quantity:'',unit:'봉'}:{decision:'order',quantity:'1',unit:'봉'};
 const confirm={t:2,n:'老板娘',u:'c',k:'确认整单'};
 const d={id:'count-demo',date,items:{[id]:item},catalog:[p],scope:['kr'],trace:{id:'count-demo',events:n===1?[initial,confirm]:[initial,confirm,amend]}};
 return {id:d.id,orderStage:'finalized',date,revision:n,mutationId:'v'+n,snapshot:JSON.stringify(d),updatedBy:n===1?'c':'b',
  quantities:{[id]:n===1?0:1000},units:{[id]:p.unit},updatedByName:n===1?'老板娘':'大伟',updatedAt:date+'T12:'+(19+n)+':00Z'};
}
const v2=version(2),list=confirmedProductEdits(v2,[v2,version(1)],[p]).get(id);
async function check(browser,width){
 const page=await browser.newPage({viewport:{width,height:760},hasTouch:true,isMobile:true,offline:true});
 try{
  await page.route('**/*',r=>r.abort());
  const details=productEditHtml(p,list,date);
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"><div class="card"><div class="order"><div><b>꽃빵</b><div class="muted">花卷</div></div><div><button class="num">1봉</button></div>'+details+'</div></div></div>');
  await page.addStyleTag({path:'redesign-preview/preview.css'});
  const summary=page.locator('summary'),num=page.locator('.num');
  assert.match(await summary.innerText(),/^于姐 · 不订 → 大伟 · 1봉/);
  const box=await summary.boundingBox(),qty=await num.boundingBox();
  assert.ok(box.height>=44&&box.y>=qty.y+qty.height-1);
  await summary.tap();
  assert.match(await summary.innerText(),/花卷 · 定稿后变更 1 次/);
  assert.doesNotMatch(await summary.innerText(),/于姐|大伟/);
  assert.match(await page.locator('.edit-pair').innerText(),/不订.*于姐.*1봉.*大伟/s);
  assert.match(await page.locator('.edit-receipts').innerText(),/21:20.*老板娘确认整单.*21:21.*大伟提交改单/s);
  assert.equal((await num.boundingBox()).x,qty.x);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await summary.tap();
  assert.equal(await page.locator('ol').isVisible(),false);
  console.log('PASS product edits',engine,width);
 }finally{await page.close()}
}
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{for(const width of [320,390,440])await check(browser,width);}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
