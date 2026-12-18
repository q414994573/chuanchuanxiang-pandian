'use strict';
// Use the production UI and real settings element with an isolated, unsubscribed phone.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const runner=path.join(__dirname,'mobile-workflow.browser.cjs');
const prelude=fs.readFileSync(runner,'utf8').split('(async()=>{\n const browser=')[0].replace(' state(){return {screen,',`
 panels(role){
  this.setup(role,'draft');
  phonePushUrl='https://ccx.invalid';
  api.listPage=async()=>({records:[],hasMore:false});api.onDate=async()=>[];
  screen='count';render();
  return ccxPhone.session(phonePushUrl,{uid:user.uid,getIdToken:async()=>'fixture'});
 },
 redraw(){render();},
 snapshot(){return JSON.stringify([draft,order,peerLatest]);},
 state(){return {screen,`);
const {playwright,html,outputDir,engine,settle}=Function('require','__dirname','__filename','process',prelude+
 '\nreturn {playwright,html,outputDir,engine:report.engine,settle};')(require,__dirname,runner,process);
const root='https://ccx.invalid/ordering/',errors=[];
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{
  for(const [width,role] of [[320,'editor'],[360,'owner'],[440,'editor']]){
   const ctx=await browser.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul'});
   const page=await ctx.newPage(),calls=[];
   page.setDefaultTimeout(5000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===root)return route.fulfill({contentType:'text/html',body:html});
    if(url==='https://ccx.invalid/order-notice/version')return route.fulfill({json:{version:'order8'}});
    if(url==='https://ccx.invalid/key'){calls.push('key');return route.fulfill({json:{key:'YQ'}});}
    const file=new URL(url).pathname.slice(1);
    if(url==='https://ccx.invalid/'+file&&['assets/storefront.jpg','redesign-preview/logo.jpg','ordering/assets/overlay-relief-aligned.png','ordering/assets/emblem-small.png'].includes(file))
     return route.fulfill({path:path.join(__dirname,'..',file)});
    errors.push(url);return route.abort();
   });
   await page.addInitScript(()=>{
    const reg={pushManager:{getSubscription:async()=>null,subscribe:async()=>{window.unexpected=true;}}};
    Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg)}});
    Object.defineProperty(window,'Notification',{value:{permission:'default',requestPermission:async()=>{window.unexpected=true;}}});
    window.ccxOpeningAudio={titles:{sample:'示例'},enabled:id=>localStorage.getItem(id)!=='off',
     set(id,on){localStorage.setItem(id,on?'on':'off');return true;}};
   });
   await page.goto(root);
   await page.addScriptTag({path:path.join(__dirname,'../ordering/phone-push.js')});
   await page.evaluate(role=>window.__ccx.panels(role),role);
   const snapshot=()=>page.evaluate(()=>window.__ccx.snapshot()),before=await snapshot();
   const tap=async selector=>{await page.locator(selector).tap();await settle(page);};
   const feedback='details[data-more-section=feedback]',phone='details[data-more-section=notifications]';
   const digits=page.locator(feedback+' [data-kind=digits]'),button=page.locator('ccx-phone-settings .card>button').first();
   const check=async(f,n)=>{
    assert.equal(await page.locator(feedback).evaluate(el=>el.open),f);
    assert.equal(await page.locator(phone).evaluate(el=>el.open),n);
    assert.equal(await digits.isVisible(),f);assert.equal(await button.isVisible(),n);
   };
   await tap('[data-tab=more]');
   await check(false,false);
   assert.equal(await button.textContent(),'开启本机通知');
   assert.equal(await button.isEnabled(),true);
   const rows=await page.locator([feedback,phone,'details[data-more-section=account]'].map(s=>s+'>summary').join(',')).evaluateAll(nodes=>
    nodes.map(el=>({name:el.textContent,height:el.offsetHeight,width:el.offsetWidth,weight:getComputedStyle(el).fontWeight})));
   assert.deepEqual(rows.map(row=>row.name),['操作反馈','定稿通知','账号设置']);
   assert.ok(rows.every(r=>r.height>=44&&r.height===rows[2].height&&r.width===rows[2].width&&r.weight===rows[2].weight));
   await page.locator(feedback).scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(outputDir,'more-closed-'+width+'.png')});
   await tap(phone+'>summary');await check(false,true);
   assert.equal(await page.locator('ccx-phone-settings h2').isVisible(),false);
   await page.evaluate(()=>document.querySelector('ccx-phone-settings').paint());
   await check(false,true);
   await tap('ccx-phone-settings details>summary');
   assert.equal(await page.locator('ccx-phone-settings details>p').isVisible(),true);
   await tap(feedback+'>summary');await check(true,true);
   await tap('.opening-music>summary');
   await tap('[data-act=intro-sound]');
   const old=await digits.getAttribute('aria-pressed');
   await tap(feedback+' [data-kind=digits]');await check(true,true);
   const changed=await digits.getAttribute('aria-pressed');assert.notEqual(changed,old);
   assert.equal(await page.locator('[data-act=intro-sound]').isVisible(),true);
   assert.equal(await page.locator('[data-act=intro-sound]').getAttribute('aria-checked'),'false');
   await page.evaluate(()=>window.__ccx.redraw());await settle(page);await check(true,true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await tap(phone+'>summary');await check(true,false);
   await tap(phone+'>summary');await tap(feedback+'>summary');await check(false,true);
   await tap(feedback+'>summary');await check(true,true);
   await tap('[data-tab=count]');await tap('[data-tab=more]');await check(false,false);
   await tap(feedback+'>summary');await check(true,false);
   assert.equal(await digits.getAttribute('aria-pressed'),changed);
   assert.equal(await page.locator('[data-act=intro-sound]').getAttribute('aria-checked'),'false');
   assert.equal(await page.evaluate(()=>!!window.unexpected),false);
   assert.deepEqual(calls,['key']);assert.deepEqual(errors,[]);assert.equal(await snapshot(),before);
   await ctx.close();
   console.log(engine,width,role,'PASS settings panels, refresh, preferences and re-entry');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e,errors);process.exitCode=1;});
