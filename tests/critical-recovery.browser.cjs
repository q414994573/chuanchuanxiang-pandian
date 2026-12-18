'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright'),engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const base='https://ccx.invalid/ordering/',rescue=require('../scripts/recovery-page.cjs')(process.cwd());
(async()=>{
 const browser=await pw[engine].launch({headless:true});
 try{
  for(const mode of ['normal','empty','wrong','network']){
   const page=await browser.newPage({serviceWorkers:'block',viewport:{width:375,height:800},isMobile:true});
   let rescues=0,downloads=0;
   await page.addInitScript(()=>{if(location.pathname==='/ordering/')localStorage.setItem('fixture','kept')});
   await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!=='https://ccx.invalid'||r.request().method()!=='GET')return r.abort();
    if(url.pathname==='/ordering/rescue.html'){rescues++;return r.fulfill({body:rescue,contentType:'text/html'})}
    if(url.pathname.endsWith('/preview.bundle.js')){
     downloads++;
     if(mode==='network')return r.abort();
     if(mode!=='normal')return r.fulfill({body:mode==='wrong'?'window.stale=true;':'',contentType:'application/javascript'});
    }
    const file=path.join(process.cwd(),url.pathname+(url.pathname.endsWith('/')?'index.html':''));
    return fs.existsSync(file)?r.fulfill({path:file}):r.abort();
   });
   await page.goto(base+'?fixture=1#keep',{waitUntil:'commit'});
   await page.locator('#login input[name=account]').waitFor({timeout:15000});
   await page.locator('#login input[type=password]').waitFor({timeout:15000});
   await page.locator('#login button[type=submit]').waitFor({timeout:15000});
   assert.equal(rescues,mode==='normal'?0:1);
   assert.equal(page.url(),base+(rescues?'rescue.html':'')+'?fixture=1#keep');
   assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('fixture'),!!window.stale]),['kept',false]);
   if(mode==='normal')assert.equal(downloads,1);
   console.log(engine,mode,rescues,downloads);await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
