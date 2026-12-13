'use strict';
// Reuse the existing isolated actual-app fixture; no live Firebase requests.
const fs=require('node:fs'),path=require('node:path');
let fixture=fs.readFileSync(path.join(__dirname,'mobile-layout.browser.cjs'),'utf8').split('const report={baseline,')[0];
fixture=fixture.replace(' state(){return',' emptyOrder(){order=null;draft.status="draft";for(const r of Object.values(draft.items)){r.quantity="";r.decision="none";}screen="order";render();}, tab(value){screen=value;render();},\n state(){return');
for(const file of ['ordering/index.html','redesign-preview/index.html']){const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8');require('node:assert/strict').doesNotMatch(html,/apple-mobile-web-app-status-bar-style/);}
const run=String.raw`
(async()=>{
 const browser=await playwright[process.env.CCX_BROWSER_ENGINE||'chromium'].launch();let passed=0,backgroundCases=0;
 try{for(const [width,initialHeight] of [[320,844],[390,844],[430,844],[393,852],[440,956],[344,882],[360,880],[412,915]])for(const mode of ['draft','finalized']){
 const page=await browser.newPage({viewport:{width,height:initialHeight},isMobile:true,hasTouch:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url()==='https://fixture.invalid/redesign-preview/'?r.fulfill({contentType:'text/html',body:html}):r.request().url().includes('overlay-relief-aligned.png')?r.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(repo,'ordering/assets/overlay-relief-aligned.png'))}):r.abort());
 await page.goto('https://fixture.invalid/redesign-preview/');
 await page.evaluate(m=>window.__ccx.setup('owner',m),mode);
 const colors=()=>page.evaluate(()=>[getComputedStyle(document.documentElement).backgroundColor,getComputedStyle(document.body).backgroundColor]);
 const normalColors=await colors();assert.equal(normalColors[0],'rgb(187, 24, 39)');
 await page.evaluate(()=>{const e=document.createElement('div');e.id='ccx-welcome';document.body.append(e);});
 assert.deepEqual(await colors(),['rgb(168, 0, 28)','rgb(168, 0, 28)']);
 await page.evaluate(()=>document.getElementById('ccx-welcome').remove());assert.deepEqual(await colors(),normalColors);

 await page.evaluate(()=>{
   document.documentElement.style.setProperty('--safe-top','59px');
   // This isolated UI fixture replaces the real app script with a synthetic
   // counting app. Run its header-height sync explicitly here; the production
   // ResizeObserver itself is checked by the v77 source contract tests.
   const banner=document.querySelector('.banner');
   document.documentElement.style.setProperty('--banner',Math.ceil(banner.getBoundingClientRect().height)+'px');
 });
 await page.waitForFunction(()=>{const bar=document.querySelector('.bar'),banner=document.querySelector('.banner');return !bar||Math.abs(parseFloat(getComputedStyle(bar).top)-banner.getBoundingClientRect().height)<=1;});
 const safe=await page.evaluate(()=>({padding:getComputedStyle(document.querySelector('.banner')).paddingTop,bar:document.querySelector('.bar')&&parseFloat(getComputedStyle(document.querySelector('.bar')).top),bannerHeight:document.querySelector('.banner').getBoundingClientRect().height}));
 assert.equal(safe.padding,'66px');if(safe.bar!=null)assert.ok(Math.abs(safe.bar-safe.bannerHeight)<=1,'sticky bar uses actual header height, not a hardcoded 117px');
 await page.evaluate(()=>{
   document.documentElement.style.removeProperty('--safe-top');
   const banner=document.querySelector('.banner');
   document.documentElement.style.setProperty('--banner',Math.ceil(banner.getBoundingClientRect().height)+'px');
 });
 await page.waitForFunction(()=>{const bar=document.querySelector('.bar'),banner=document.querySelector('.banner');return !bar||Math.abs(parseFloat(getComputedStyle(bar).top)-banner.getBoundingClientRect().height)<=1;});
 const before=await page.evaluate(()=>JSON.stringify(window.__ccx.state().draftValues));
 for(const tab of ['count','order','more']){
 await page.evaluate(t=>window.__ccx.tab(t),tab);
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 const geometry=()=>page.evaluate(()=>{const s=getComputedStyle(document.body,'::before');return {display:s.display,pointer:s.pointerEvents,width:parseFloat(s.width),left:parseFloat(s.left),top:parseFloat(s.top),position:s.position,transform:s.transform,z:s.zIndex,opacity:s.opacity,appZ:getComputedStyle(document.getElementById('app')).zIndex,old:getComputedStyle(document.getElementById('app'),'::after').content,overflow:document.documentElement.scrollWidth>innerWidth};});
 const result=await geometry();
 assert.ok(Math.abs(result.width-Math.max(210,Math.min(width*.648,276)))<.1,'watermark matches opening width');assert.equal(result.display,'block');assert.equal(result.pointer,'none');assert.equal(result.position,'fixed');assert.equal(result.left,width/2);assert.equal(result.top,initialHeight/2);assert.equal(result.z,'0');assert.ok(Number(result.z)<Number(result.appZ),'watermark stays behind text');assert.equal(result.opacity,'0.12');assert.equal(result.appZ,'1');assert.equal(result.old,'none');assert.equal(result.overflow,false);
 await page.evaluate(()=>{const b=document.createElement('button');b.id='overlay-click-probe';b.style.cssText='position:fixed;left:calc(50% - 15px);top:calc(50% - 15px);width:30px;height:30px';b.onclick=()=>b.dataset.clicked='yes';document.getElementById('app').append(b);});
 await page.mouse.click(width/2,initialHeight/2);assert.equal(await page.locator('#overlay-click-probe').getAttribute('data-clicked'),'yes');await page.locator('#overlay-click-probe').evaluate(e=>e.remove());
 await page.evaluate(()=>window.scrollTo(0,0));assert.deepEqual(await geometry(),result,'scroll must not move background mark');
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 if(width===390&&mode==='finalized'){
  await page.waitForTimeout(150);await page.screenshot({path:path.join(outputDir,'center-'+tab+'.png')});
  // Reveal the background alone for visual review without changing stored data.
  await page.evaluate(()=>document.getElementById('app').style.visibility='hidden');
  await page.screenshot({path:path.join(outputDir,'background-'+tab+'.png')});
  await page.evaluate(()=>document.getElementById('app').style.visibility='');
 }
 for(const cls of ['key-open','text-mode','order-search']){assert.equal(await page.evaluate(c=>{document.body.classList.add(c);const d=getComputedStyle(document.body,'::before').display;document.body.classList.remove(c);return d;},cls),'none');}
 assert.equal(await page.evaluate(()=>JSON.stringify(window.__ccx.state().draftValues)),before,'decoration must preserve inventory values');passed++;
 }
 await page.locator('[data-tab="count"]').click();assert.equal(await page.evaluate(()=>window.__ccx.state().screen),'count');assert.deepEqual(errors,[]);
 for(const height of [844,956]){
  await page.setViewportSize({width,height});
  await page.evaluate(m=>window.__ccx.setup('owner',m),mode);
  await page.locator('[data-tab="count"]').click();
  await page.locator('[data-act="jumpcat"][data-cat="drinks"]').click();
  for(const scene of ['drinks','empty-order']){
   if(scene==='empty-order')await page.evaluate(()=>window.__ccx.emptyOrder());
   await page.evaluate(()=>window.scrollTo(0,0));
   const coverage=await page.evaluate(()=>({height:document.body.getBoundingClientRect().height,viewport:innerHeight,color:getComputedStyle(document.body).backgroundColor}));
   assert.ok(coverage.height>=coverage.viewport-1,scene+' background must cover viewport');assert.equal(coverage.color,'rgb(243, 240, 238)');
   if(width===390&&mode==='draft'&&height===956)await page.screenshot({path:path.join(outputDir,'short-'+scene+'.png')});
   if(scene==='empty-order'&&height===956){
    const old=await page.evaluate(()=>{document.body.style.minHeight='0';const h=document.body.getBoundingClientRect().height;document.body.style.removeProperty('min-height');return h;});
    assert.ok(old<height,'negative control reproduces red canvas exposure without minimum height');
   }
   backgroundCases++;
  }
 }
 await page.close();
 }}finally{await browser.close();}
 const report={engine:process.env.CCX_BROWSER_ENGINE||'chromium',passed:passed+backgroundCases,failed:0,errors:[],footerCases:passed,backgroundCases};fs.writeFileSync(path.join(outputDir,'footer-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
})().catch(e=>{console.error(e);process.exitCode=1;});`;
new Function('require','__dirname',fixture+run)(require,__dirname);
