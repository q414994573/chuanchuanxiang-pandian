'use strict';
// Exercise the actual ordering entry and notice UI with an isolated session adapter.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium',repo=path.resolve(__dirname,'..');
// Keep only the read-only dialog binding from the deferred preview bundle.
// This fixture deliberately omits login, Firestore, and the actual order UI.
const binding=require('esbuild').buildSync({stdin:{resolveDir:repo,
 contents:'require("./redesign-preview/outside-tap.cjs").bindNotice(document.getElementById("notice-detail"));'},
 bundle:true,format:'iife',write:false}).outputFiles[0].text;
const base='https://ccx.invalid/ordering/', current='count-current/v2', old='count-old/v1';
(async()=>{
 const browser=await playwright[engine].launch({headless:true}),errors=[],cases=[];
 try{
  const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  let loads=0;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==new URL(base).origin)return route.abort();
   if(url.pathname==='/ordering/'){loads++;return route.fulfill({body:require('./fixture-entry.cjs')(binding),contentType:'text/html'});}
   if(url.pathname==='/redesign-preview/preview.bundle.js')return route.fulfill({body:binding,contentType:'text/javascript'});
   if(url.pathname==='/ordering/notice-navigation.js')return route.fulfill({path:path.join(repo,url.pathname),contentType:'text/javascript'});
   return route.fulfill({body:'',contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript'});
  });
  await page.addInitScript(()=>{
   window.prepare=()=>{
    document.querySelector('#app').innerHTML='<input id="qty" aria-label="测试数量" value="1.05">';
    window.opened=0;window.reads=[];
    window.ccxNoticeNavigation.ready({
     editing:()=>window.editing,
     openCurrent:tag=>{if(tag!=='count-current/v2')return false;window.opened++;return true;},
     read:async tag=>{window.reads.push(tag);if(window.offline)throw Error('请联网后重试');return '12月6日 · 历史定稿记录（只读） '+tag;}
    });
   };
   window.tap=tag=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{origin:location.origin,data:{type:'ccx-order-notice',tag}}));
  });
  await page.goto(base);await page.evaluate(()=>window.prepare());
  await page.evaluate(tag=>window.tap(tag),current);
  assert.equal(await page.evaluate(()=>window.opened),1);assert.equal(loads,1);cases.push('open order stays in this document');
  await page.evaluate(tag=>{window.editing=true;const input=document.querySelector('#qty');input.focus();input.setSelectionRange(1,2);window.tap(tag);},old);
  assert.deepEqual(await page.evaluate(()=>[document.activeElement.id,qty.value,qty.selectionStart,qty.selectionEnd]),['qty','1.05',1,2]);
  assert.equal(await page.locator('#notice-hint').isVisible(),true);cases.push('notification keeps editing focus and range');
  await page.getByRole('button',{name:'查看',exact:true}).click();await page.locator('dialog[open]').waitFor();
  assert.match(await page.locator('dialog').innerText(),/count-old\/v1/);await page.getByText('返回',{exact:true}).click();
  assert.equal(await page.locator('#qty').inputValue(),'1.05');assert.equal(loads,1);cases.push('explicit historical preview preserves quantity');
  await page.getByText('收起',{exact:true}).click();await page.evaluate(()=>window.tap('ccx-local-display-test'));
  assert.equal(await page.locator('#notice-hint').isVisible(),false);cases.push('local test has no order destination');
  await page.goto(base+'?notice='+encodeURIComponent(old)+'&lang=zh#main');
  assert.equal(page.url(),base+'?lang=zh#main');assert.equal(await page.locator('dialog').isVisible(),false);
  await page.evaluate(()=>window.prepare());await page.locator('dialog[open]').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.reads),[old]);cases.push('cold historical notice waits for login');
  await page.evaluate(()=>{window.ccxNoticeNavigation.reset();});assert.equal(await page.locator('dialog').isVisible(),false);
  assert.equal(await page.locator('#notice-detail div').textContent(),'');cases.push('account switch clears historical details');
  await page.evaluate(tag=>{window.prepare();window.offline=true;window.tap(tag);},old);await page.getByText('请联网后重试').waitFor();
  await page.getByText('返回',{exact:true}).click();await page.evaluate(()=>window.offline=false);
  await page.getByRole('button',{name:'查看',exact:true}).click();assert.match(await page.locator('dialog').innerText(),/count-old\/v1/);
  cases.push('offline preview retries the same revision');
  await page.getByText('返回',{exact:true}).click();
  const amendment='count-current/amend-saved-four';
  await page.evaluate(tag=>window.tap(tag),amendment);
  await page.locator('dialog[open]').waitFor();
  assert.match(await page.locator('dialog').innerText(),/count-current\/amend-saved-four/);
  assert.equal(await page.locator('#notice-hint span').textContent(),'查看这次改单明细');
  assert.equal(await page.evaluate(()=>window.opened),0);
  cases.push('legacy adapter supports explicit read-only history');
  await page.getByText('返回',{exact:true}).click();
  await page.evaluate(()=>{
   window.ccxNoticeNavigation.reset();
   window.ccxNoticeNavigation.ready({
    latest:async tag=>tag.endsWith('/v2')?'current':tag.includes('/amend-')?'amendment':'updated',
    read:async tag=>'只读历史 · '+tag
   });
  });
  await page.evaluate(tag=>window.tap(tag),'count-current/v1');
  await page.getByRole('button',{name:'原记录',exact:true}).waitFor();
  assert.equal(await page.locator('dialog').isVisible(),false);
  assert.match(await page.locator('#notice-hint span').innerText(),/更新后的订单/);
  await page.getByRole('button',{name:'原记录',exact:true}).click();
  assert.match(await page.locator('dialog').innerText(),/count-current\/v1/);
  // The dialog itself is the event target in both its padding and its
  // native backdrop. Only a complete outside tap may dismiss it.
  const record=page.locator('#notice-detail');
  const box=await record.boundingBox();
  await page.touchscreen.tap(box.x+box.width/2,box.y+5);
  assert.equal(await record.isVisible(),true);
  const under=await page.evaluate(()=>{
   const b=document.createElement('button');b.textContent='底层操作';
   b.style.cssText='position:fixed;bottom:8px;left:20px;height:56px;width:100px';
   window.underClicks=0;b.onclick=()=>window.underClicks++;
   document.body.appendChild(b);
   const r=b.getBoundingClientRect();return [r.left+20,r.top+20];
  });
  assert.ok(under[1]>box.y+box.height);
  await page.touchscreen.tap(...under);
  await record.waitFor({state:'hidden',timeout:2500});
  assert.deepEqual(await page.evaluate(()=>[window.underClicks,window.ccxNoticeNavigation.hasPending(),qty.value]),[0,true,'1.05']);
  await page.getByRole('button',{name:'原记录',exact:true}).click();
  await record.waitFor();
  assert.match(await record.innerText(),/count-current\/v1/);
  await page.getByText('返回',{exact:true}).click();
  await page.touchscreen.tap(...under);
  assert.equal(await page.evaluate(()=>window.underClicks),1);
  cases.push('backdrop only closes the notification detail, keeps record reachable and blocks the button underneath');
  await page.evaluate(tag=>window.tap(tag),amendment);
  await page.getByRole('button',{name:'改单明细',exact:true}).waitFor();
  assert.equal(await page.locator('dialog').isVisible(),false);
  await page.evaluate(tag=>window.tap(tag),current);
  await page.locator('#notice-hint').waitFor({state:'hidden'});
  cases.push('current order first, history and amendment details only on demand');
  await page.goto(base+'?notice=expired&lang=zh#main');
  assert.equal(page.url(),base+'?lang=zh#main');
  await page.getByText('这条订货群消息已过期').waitFor();
  assert.equal(await page.locator('#notice-hint button').first().isVisible(),false);
  assert.equal(await page.evaluate(()=>window.ccxNoticeNavigation.hasPending()),false);
  await page.getByText('收起',{exact:true}).click();
  await page.evaluate(()=>{
   window.threadTargets=[];
   window.ccxNoticeNavigation.ready({
    latest:async tag=>tag.endsWith('/v2')?'current':'updated',
    thread:async(tag,result,active)=>{
     if(tag.endsWith('/v1'))return 'expired';
     window.threadTargets.push([tag,result,active()]);return true;
    }
   });
  });
  await page.evaluate(tag=>window.tap(tag),'count-current/v1');
  await page.getByText('这条订货群消息已过期').waitFor();
  await page.evaluate(tag=>window.tap(tag),amendment);
  await page.locator('#notice-hint').waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.threadTargets),[[amendment,'updated',true]]);
  assert.equal(await page.locator('dialog[open]').count(),0);
  cases.push('expired cold and legacy taps reveal no details and a later valid tap targets the exact message');
  assert.deepEqual(errors,[]);
  const output=process.env.CCX_BROWSER_OUTPUT;
  if(output){fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'notification-report.json'),JSON.stringify({passed:cases.length,failed:0,pageErrors:errors,browserVersion:browser.version(),cases}));}
  console.log(cases);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
