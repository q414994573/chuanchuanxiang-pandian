'use strict';
// Launch the shipped app with no login. Only checked-in public resources are
// served. Installed-mode, storage permission and Android install UI are mocks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {profiles,contextOptions,launchDeviceBrowser,setDisplayMode}=require('./store-devices.cjs');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const repo=path.join(__dirname,'..'),allow=new Set(require('../scripts/site-files.cjs'));
const origin='https://device-entry.invalid',key='ccx-ordering-draft-v1';
const Core=require('../count-core.js'),data=require('../current-order.json');
const draft=Core.create(data,'2026-12-20','count-local-test');
Core.edit(draft,'kr:67','quantity','7.05');
const saved=JSON.stringify({draft,pos:0,field:'qty'});
const cases=[],errors=[];
async function exercise(browser,profile,standalone){
 const ctx=await browser.newContext({...contextOptions(profile),serviceWorkers:'block'});
 const label=profile.model+' '+(standalone?'home':'tab');
 try{
  const seen=new Set();
  await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(!['GET','HEAD'].includes(req.method()))errors.push(label+' unexpected '+req.method());
   if(url.origin!==origin||!['GET','HEAD'].includes(req.method()))return route.abort();
   const file=url.pathname.slice(1).replace(/\/$/,'/index.html');
   if(!allow.has(file))return route.fulfill({status:404,body:''});
   seen.add(file);
   return route.fulfill({path:path.join(repo,file)});
  });
  await setDisplayMode(ctx,profile,standalone);
  await ctx.addInitScript(({key,saved})=>{
   if(!sessionStorage.getItem('ccx-fixture-seeded')){
    localStorage.setItem(key,saved);sessionStorage.setItem('ccx-fixture-seeded','1');
   }
   window.storageRequests=0;
   Object.defineProperty(navigator,'storage',{configurable:true,value:{
    persisted:async()=>false,persist:async()=>{window.storageRequests++;return false;}
   }});
  },{key,saved});
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(label+' '+e.message));
  for(const first of [true,false]){
   if(first)await page.goto(origin+'/ordering/',{waitUntil:'domcontentloaded'});
   else await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('#ccx-welcome').waitFor({state:'detached'});
   await page.locator('#login input[name=account]').waitFor();
   await page.locator('#login input[type=password]').waitFor();
   const submit=page.locator('#login button[type=submit]');await submit.waitFor();
   assert.ok(await submit.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.height>=40;}));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.equal(await page.evaluate(()=>storageRequests),first&&standalone?1:0);
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),saved,'startup must not replace an unsynced draft');
   assert.equal(await page.locator('.order .num').count(),0);
   assert.ok(seen.has('redesign-preview/preview.bundle.js')&&seen.has('ordering/install.js'));
   if(profile.id==='boss'&&first){
    await page.evaluate(()=>{
     window.installations=0;
     const e=new Event('beforeinstallprompt',{cancelable:true});
     e.prompt=async()=>{window.installations++;};dispatchEvent(e);
    });
    const button=page.locator('#ccx-install');
    assert.equal(await button.isVisible(),!standalone);
    if(!standalone)await button.tap();
    assert.equal(await button.isVisible(),false);
    assert.equal(await page.evaluate(()=>window.installations),standalone?0:1);
   }
   cases.push(label+(first?' first launch':' reopen')+' shipped sign-in and unsynced draft intact');
  }
 }finally{await ctx.close();}
}
(async()=>{
 const devices=profiles.filter(p=>p.engine===engine);
 assert.ok(devices.length);
 const browser=await launchDeviceBrowser(pw,engine);
 try{for(const p of devices)for(const mode of [false,true]){
  try{await exercise(browser,p,mode);}
  catch(e){errors.push(p.id+' standalone='+mode+' '+e.stack);}
 }}finally{await browser.close();}
 const dest=process.env.CCX_BROWSER_OUTPUT;
 const log=JSON.stringify({engine,cases,errors});
 if(dest){fs.mkdirSync(dest,{recursive:true});fs.writeFileSync(path.join(dest,'store-device-entry.json'),log);}
 console.log(log);assert.deepEqual(errors,[]);assert.equal(cases.length,devices.length*4);
})().catch(e=>{console.error(e);process.exitCode=1;});
