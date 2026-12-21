'use strict';
// Execute the shipped HTML and bundle without removing boot() or Firebase code.
// Every request is routed to this checkout or explicitly aborted. No real login.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const repo=path.resolve(__dirname,'..'),Core=require(repo+'/count-core.js'),source=require(repo+'/current-order.json');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium',output=process.env.CCX_BROWSER_OUTPUT||'/tmp/ccx-boot-round2';fs.mkdirSync(output,{recursive:true});
const cases=[],pageErrors=[];const key='ccx-ordering-draft-v1';
const draft=Core.create(source,'2026-10-26','count-boot-local');Core.edit(draft,'cn:9','quantity','18');draft.seen={'cn:9':true};
const saved=JSON.stringify({draft,pos:0,field:'stock'});
const scenarios=[
 {name:'shipped production bundle boots to login and preserves saved local draft',mode:'normal',match:'请登录'},
 {name:'missing cloud config locks production entry and preserves original local bytes',mode:'config404',match:'重新连接'},
 {name:'136-product catalog refuses startup and preserves original local bytes',mode:'catalog136',match:'商品目录应为'+Core.catalogSize+'种'},
 {name:'previous 149-product catalog is rejected as a current download without losing saved data',mode:'stale149',match:'商品目录应为152种'},
 {name:'previous 151-product catalog is rejected as a current download without losing saved data',mode:'stale151',match:'商品目录应为152种'},
 {name:'malformed alias response fails safely without overwriting local draft',mode:'aliasMalformed',match:null}
];
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{for(const scenario of scenarios){
  const context=await browser.newContext({viewport:{width:430,height:932},isMobile:true,hasTouch:true});
  await context.addInitScript(({key,saved})=>localStorage.setItem(key,saved),{key,saved});
  const page=await context.newPage(),requested=[],blocked=[];page.on('pageerror',e=>pageErrors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());requested.push({path:url.pathname,method:route.request().method()});
   if(url.origin!=='https://ccx.invalid'){blocked.push(url.origin);await route.abort();return;}
   let rel=url.pathname.replace(/^\//,'');if(rel.endsWith('/'))rel+='index.html';
   if(scenario.mode==='config404'&&rel==='ordering/firebase-config.json'){await route.fulfill({status:404,body:'missing'});return;}
   if(scenario.mode==='stale149'&&rel==='current-order.json'){await route.fulfill({contentType:'application/json',body:fs.readFileSync(path.join(repo,'catalog-v149.json'))});return;}
   if(scenario.mode==='stale151'&&rel==='current-order.json'){await route.fulfill({contentType:'application/json',body:fs.readFileSync(path.join(repo,'catalog-v151.json'))});return;}
   if(scenario.mode==='catalog136'&&rel==='current-order.json'){await route.fulfill({contentType:'application/json',body:JSON.stringify({...source,products:source.products.slice(0,136)})});return;}
   if(scenario.mode==='aliasMalformed'&&rel==='redesign-preview/aliases.json'){await route.fulfill({contentType:'application/json',body:'{invalid-alias'});return;}
   const file=path.resolve(repo,rel);assert.ok(file.startsWith(repo+path.sep));
   if(!fs.existsSync(file)){await route.fulfill({status:404,body:'not found'});return;}
   const type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':file.endsWith('.jpg')?'image/jpeg':file.endsWith('.png')?'image/png':'text/html';
   await route.fulfill({contentType:type,body:fs.readFileSync(file)});
  });
  try{
   await page.goto('https://ccx.invalid/ordering/');
   if(scenario.match)await page.waitForFunction(text=>document.querySelector('#app')?.textContent.includes(text),scenario.match,{timeout:10000});
   else await page.waitForFunction(()=>{const s=document.querySelector('#app')?.textContent;return s&&!s.includes('正在核对入口状态');},{timeout:10000});
   assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),saved);
   assert.equal(requested.some(x=>x.method!=='GET'),false,'startup must not write to any service');
   const text=await page.locator('#app').innerText();
   if(scenario.mode==='aliasMalformed'){assert.ok(text.trim().length>0);assert.equal(text.includes('请登录'),false);assert.equal(await page.locator('.line').count(),0);}
   if(scenario.mode==='normal'){
    assert.ok(requested.some(x=>x.path==='/redesign-preview/preview.bundle.js'));assert.ok(requested.some(x=>x.path==='/current-order.json'));
    const banner=page.locator('.banner'),logo=banner.locator('img');
    assert.equal((await banner.innerText()).trim(),'川川香');
    assert.equal(await logo.count(),1);
    assert.equal(await logo.getAttribute('alt'),'');
    const mark=await logo.evaluate(async img=>{
     await img.decode();
     const rect=img.getBoundingClientRect(),style=getComputedStyle(img.closest('.banner'));
     const contentHeight=img.closest('.banner').getBoundingClientRect().height-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
     return {width:rect.width,height:rect.height,contentHeight,fontSize:parseFloat(style.fontSize)};
    });
    assert.ok(mark.width>0&&mark.height>0&&mark.width<=2*mark.fontSize&&mark.height<=2*mark.fontSize,'visible, compact brand mark');
    assert.ok(mark.contentHeight<=2*mark.fontSize,'title and mark occupy one compact row');
    const headerGeometry=()=>page.evaluate(()=>{
     const banner=document.querySelector('.banner');
     return {height:banner.getBoundingClientRect().height,padding:parseFloat(getComputedStyle(banner).paddingTop)};
    });
    const waitForStickyOffset=()=>page.waitForFunction(()=>{
     const height=document.querySelector('.banner').getBoundingClientRect().height;
     return Math.ceil(height)===parseFloat(document.documentElement.style.getPropertyValue('--banner'));
    },null,{timeout:2500});
    await waitForStickyOffset();
    // Let the initial observer delivery finish before changing only the padding.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const initial=await headerGeometry();
    await page.evaluate(()=>document.documentElement.style.setProperty('--safe-top','59px'));
    const inset=await headerGeometry();
    assert.ok(inset.padding>initial.padding);
    assert.ok(Math.abs(inset.height-initial.height-(inset.padding-initial.padding))<=1);
    await waitForStickyOffset();
    await page.evaluate(()=>document.documentElement.style.removeProperty('--safe-top'));
    await waitForStickyOffset();
    assert.deepEqual(await headerGeometry(),initial);
    // The login form can mount under the opening. Verify what an operator
    // actually sees when the cover has left before capturing the artifact.
    await page.locator('#ccx-welcome').waitFor({state:'detached',timeout:10000});
    await page.locator('#login input[name=account]').waitFor({state:'visible',timeout:5000});
    await page.locator('#login input[type=password]').waitFor({state:'visible',timeout:5000});
    await page.locator('#login button[type=submit]').waitFor({state:'visible',timeout:5000});
    assert.equal(await page.locator('#ccx-return-state').count(),0);
    await page.screenshot({path:path.join(output,'production-login.png')});
   }
   if(scenario.mode==='normal'){
    // An old sample link must never select demo data at a production URL.
    await page.goto('https://ccx.invalid/ordering/?sample=order');
    await page.waitForFunction(()=>document.querySelector('#app')?.textContent.includes('请登录'));
    assert.equal(new URL(page.url()).search,'');
    assert.equal(await page.locator('.order .num').count(),0);
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),saved);
    for(const [width,height] of [[393,660],[440,956]]){
     await page.setViewportSize({width,height});
     await page.goto('https://ccx.invalid/redesign-preview/?test=1&sample=order');
     await page.locator('.order .num').first().click();
     await page.waitForFunction(()=>{
      // The pad mounts before keyboard-fit applies compact layout on the
      // next animation frame. Both conditions must hold in the same frame.
      if(!document.body.classList.contains('compact-keyboard'))return false;
      const top=document.querySelector('.bar').getBoundingClientRect().bottom;
      const pad=document.querySelector('.pad');if(!pad)return false;
      const rows=[...document.querySelectorAll('#rows .order')].filter(row=>{
       const r=row.getBoundingClientRect();return r.top>=top-1&&r.bottom<=pad.getBoundingClientRect().top+1;
      });
      return rows.length>=3&&rows.some(row=>row.classList.contains('on'));
     },null,{timeout:5000});
     assert.equal(await page.locator('body.compact-keyboard').count(),1);
    }
   }
   cases.push({name:scenario.name,pass:true,blockedOrigins:blocked,requests:requested});
  }catch(e){cases.push({name:scenario.name,pass:false,error:e.stack});console.error('FAIL',scenario.name,e.message);}
  finally{await context.close();}
 }}finally{await browser.close();}
 const hashes=Object.fromEntries(['ordering/index.html','redesign-preview/preview.bundle.js','count-core.js','current-order.json'].map(p=>[p,crypto.createHash('sha256').update(fs.readFileSync(path.join(repo,p))).digest('hex')]));
 const report={engine,cases,sourceInputs:hashes,passed:cases.filter(x=>x.pass).length,failed:cases.filter(x=>!x.pass).length,pageErrors};
 fs.writeFileSync(path.join(output,'deployed-boot-round2-report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 if(report.failed||pageErrors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
