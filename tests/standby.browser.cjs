const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium',pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-static-')),out=path.join(dir,'out');
 require('../ops/standby.cjs')(out);
 const browser=await pw[engine].launch({headless:true});
 try{
  const base='https://ccx-standby-414994573.pages.dev/';
  for(const width of [320,440]){
   const page=await browser.newPage({viewport:{width,height:850},isMobile:true,hasTouch:true});
   const errors=[],calls=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',route=>{
    const u=route.request().url();
    if([base,base+'ordering/'].includes(u))return route.fulfill({path:path.join(out,u.slice(base.length),'index.html')});
    if(u===base+'bridge/finalized'){calls.push(u);return route.fulfill({status:204});}
    if(u.includes('github.io')||u.includes('workers.dev'))errors.push('external dependency');
    return route.abort();
   });
   await page.goto(base);
   await page.waitForFunction(()=>document.querySelector('#app')?.innerText.includes('请登录'),null,{timeout:10000});
   assert.match(await page.locator('.banner').innerText(),/备用/);
   await page.evaluate(async()=>{
    window.ccxPhone.session(null,{getIdToken:async()=>'fixture'});
    await window.ccxPhone.finalized('mock','mock');await window.ccxPhone.detach();
    await window.ccxPhone.finalized('mock','mock');
   });
   assert.equal(calls.length,1);assert.deepEqual(errors,[]);
   console.log('PASS isolated standby',width,engine);await page.close();
  }
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
