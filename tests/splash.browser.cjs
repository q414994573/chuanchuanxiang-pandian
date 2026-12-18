'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),output=process.env.CCX_BROWSER_OUTPUT||path.join(root,'../test-output/splash');fs.mkdirSync(output,{recursive:true});
const report={engine:process.env.CCX_BROWSER_ENGINE||'chromium',cases:[],errors:[],movies:[]};
const source=fs.readFileSync(path.join(root,'ordering/index.html'),'utf8');
const code=source.match(/<script id="ccx-opening">([\s\S]*?)<\/script>/)[1].trim();
assert.equal(code,fs.readFileSync(path.join(root,'ordering/splash.js'),'utf8').trim());
const example=delay=>`setTimeout(()=>{document.getElementById('app').innerHTML='<button style="position:fixed;inset:0" id="fixture-action">测试盘货按钮</button>';document.getElementById('fixture-action').onclick=()=>window.clicked=(window.clicked||0)+1;},${delay});`;
const makeHTML=delay=>require('./fixture-entry.cjs')(example(delay));
const url='https://ccx.invalid/ordering/';
async function simulate(browser,width,height,mode,index=0){
 const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:mode==='reduce'?'reduce':'no-preference'});
 try{
 const page=await context.newPage();page.setDefaultTimeout(3500);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Control media events only. Keep the actual HTML, JavaScript, CSS, pointer
 // events, storage, transitions, safe-area geometry and timers.
 await page.addInitScript(({mode,index})=>{
  localStorage.setItem('splash-test-order','unchanged');
  if(mode==='sound')localStorage.setItem('ccx:marks5:sound:a','off');
  if(mode==='disabled')localStorage.setItem('ccx:marks5:enabled','off');
  if(mode==='no-repeat')localStorage.setItem('ccx:marks5:last','a');
  if(mode==='storage-failure')Object.defineProperty(window,'localStorage',{get(){throw Error('disabled');}});
  if(mode==='save-data')Object.defineProperty(navigator,'connection',{value:{saveData:true}});
  window.ends=0;window.plays=0;window.calls=[];
  addEventListener('ccx-opening-done',()=>window.ends++);
  Math.random=()=>(index+.1)/5;
  const proto=HTMLMediaElement.prototype;
  proto.canPlayType=()=>mode==='no-decoder'?'':'probably';
  proto.play=function(){
   window.plays++;window.calls.push(this.getAttribute('src'));window.movie=this;
   if(mode==='blocked')return Promise.reject(Error('denied'));
   if(mode==='late')return new Promise(()=>{});
   this.dispatchEvent(new Event(mode==='bad-file'?'error':'playing'));return Promise.resolve();
  };
 },{mode,index});
 const delay=mode==='slow-app'?1100:5;
 await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.pathname==='/ordering/'||u.pathname.endsWith('rescue.html')){
   let html=makeHTML(delay);
   if(mode==='missing-script')html=html.replace(/<script id="ccx-opening">[\s\S]*?<\/script>/,'');
   return r.fulfill({contentType:'text/html',body:html});
  }
  if(u.pathname.endsWith('/notice-navigation.js')&&mode==='notice')return r.fulfill({contentType:'text/javascript',path:path.join(root,u.pathname)});
  if(u.pathname.endsWith('preview.bundle.js'))return r.fulfill({contentType:'text/javascript',body:example(delay)});
  if(u.pathname.endsWith('preview.css'))return r.fulfill({contentType:'text/css',body:fs.readFileSync(path.join(root,'redesign-preview/preview.css'))});
  if(u.pathname.endsWith('.mp4'))return r.fulfill({contentType:'video/mp4',path:path.join(root,u.pathname)});
  return r.fulfill({contentType:'text/javascript',body:''});
 });
 await page.goto(url+(mode==='notice'?'?notice=count-sample/initial':mode==='rescue'?'rescue.html':''),{waitUntil:'domcontentloaded'});
 const active=page.locator('#ccx-welcome');
 if(mode==='geometry')await require('./splash-edges.cjs')(page,width,height,'abcde'[index]);
 else if(['disabled','reduce','rescue'].includes(mode)){
  assert.equal(await active.count(),0);assert.equal(await page.evaluate(()=>window.plays),0);
 }else if(mode==='missing-script'){
  await active.waitFor({state:'hidden',timeout:7400});
 }else if(['blocked','bad-file','no-decoder','save-data','late'].includes(mode)){
  if(mode==='save-data'||mode==='no-decoder')assert.equal(await page.evaluate(()=>window.plays),0);
  await active.waitFor({state:'detached',timeout:2600});
  if(mode==='late')await page.evaluate(()=>window.movie.dispatchEvent(new Event('playing')));
 }else{
  await page.locator('#fixture-action').waitFor({state:'attached'});
  assert.equal(await active.count(),1,mode);
  if(mode==='return')await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  else if(mode==='hide')await page.evaluate(()=>dispatchEvent(new Event('pagehide')));
  else if(mode==='warm-notice'||mode==='notice'){
   if(mode==='notice'){
    assert.equal(await page.evaluate(()=>window.ccxNoticeNavigation.hasPending()&&!location.search),true);
    assert.equal(await page.evaluate(()=>window.ccxOpeningState.notice),true);
   }
   assert.deepEqual(await page.evaluate(()=>{
    dispatchEvent(new Event('ccx-notice-open'));dispatchEvent(new Event('ccx-notice-open'));
    return [window.ends,window.plays,window.ccxOpeningState.active,window.ccxOpeningState.notice];
   }),[0,1,true,true]);
   await page.evaluate(()=>window.movie.dispatchEvent(new Event('ended')));
   await active.waitFor({state:'detached'});
   assert.deepEqual(await page.evaluate(()=>{
    dispatchEvent(new Event('ccx-notice-open'));
    return [window.ends,window.plays,window.ccxOpeningState.active,window.ccxOpeningState.interacted];
   }),[1,1,false,false]);
  }
  else if(mode==='reload'){
   // An update uses location.reload(). The new document must not replay
   // the movie, and the next ordinary launch still gets its own opening.
   assert.equal(await page.evaluate(()=>window.plays),1);
   await page.evaluate(()=>window.movie.dispatchEvent(new Event('ended')));
   await active.waitFor({state:'detached'});
   await page.reload({waitUntil:'domcontentloaded'});
   assert.deepEqual(await page.evaluate(()=>[window.plays,window.ends,window.ccxOpeningState.active]),[0,1,false]);
   await page.goto(url+'?fixture=new-launch',{waitUntil:'domcontentloaded'});
   assert.deepEqual(await page.evaluate(()=>[window.plays,window.ends,window.ccxOpeningState.active]),[1,0,true]);
   await page.evaluate(()=>window.movie.dispatchEvent(new Event('ended')));
  }
  else if(mode==='stall')await page.evaluate(()=>window.movie.dispatchEvent(new Event('waiting')));
  else if(mode==='keyboard'){await page.locator('.skip').focus();await page.keyboard.press('Enter');}
  else if(mode==='hold'){
   await page.mouse.move(150,400);await page.mouse.down();
   await page.evaluate(()=>window.movie.dispatchEvent(new Event('ended')));
   await active.waitFor({state:'detached'});await page.mouse.up();
  }else if(mode==='touch')await page.touchscreen.tap(150,400);
  else if(mode==='sound'){
   await page.locator('.sound').tap();
   assert.equal(await page.evaluate(()=>window.movie.muted),false);
   assert.equal(await page.evaluate(()=>localStorage.getItem('ccx:marks5:sound:a')),'on');
   assert.equal(await page.locator('.sound').getAttribute('aria-pressed'),'true');
   await page.locator('.sound').tap();assert.equal(await page.evaluate(()=>window.movie.muted),true);
   assert.equal(await page.evaluate(()=>localStorage.getItem('ccx:marks5:sound:a')),'off');
   await page.locator('.sound').tap();await page.touchscreen.tap(150,400);
   assert.equal(await page.evaluate(()=>window.movie.muted&&!window.movie.hasAttribute('src')),true);
  }else if(mode==='expiry')await active.waitFor({state:'detached',timeout:7000});
  else{
   if(mode==='no-repeat')assert.equal(await active.getAttribute('data-film'),'b');
   if(mode==='slow-app')assert.equal(await page.evaluate(()=>window.plays),1);
   await page.mouse.click(150,400);
  }
 }
 if(mode!=='missing-script'){
  await active.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.ends),1);
 }
 if(['mouse','touch','keyboard','hold','sound'].includes(mode))assert.equal(await page.evaluate(()=>window.ccxOpeningState.interacted),true);
 assert.equal(await page.evaluate(()=>window.clicked||0),0,'skip must not reach the order');
 await page.locator('#fixture-action').click();
 assert.equal(await page.evaluate(()=>window.clicked),1);
 await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
 assert.equal(await active.isVisible(),false);assert.ok(await page.evaluate(()=>new Set(window.calls).size<=1));
 if(mode!=='storage-failure')assert.equal(await page.evaluate(()=>localStorage.getItem('splash-test-order')),'unchanged');
 assert.deepEqual(errors,[]);
 }finally{await context.close();}
}
// Loopback with byte ranges. Some Playwright binaries do not ship H.264/AAC.
// Exercise their static fallback, and report actual decoder results separately.
async function real(browser){
 const seen=new Set();
 const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname;
  if(file==='/ordering/')return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(makeHTML(10));
  if(file.endsWith('preview.bundle.js'))return res.writeHead(200,{'Content-Type':'text/javascript'}).end(example(10));
  if(!/^\/ordering\/intro\/[a-e]\.mp4$/.test(file))return res.writeHead(200,{'Content-Type':file.endsWith('.css')?'text/css':'text/javascript'}).end('');
  seen.add(file);
  const b=fs.readFileSync(path.join(root,file)),m=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  res.setHeader('Content-Type','video/mp4');res.setHeader('Accept-Ranges','bytes');
  if(!m)return res.end(b);
  const start=+m[1],end=Math.min(b.length-1,m[2]?+m[2]:b.length-1);
  res.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+b.length,'Content-Length':end-start+1});res.end(b.subarray(start,end+1));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
 for(const [i,id] of [...'abcde'].entries()){
  const p=await browser.newPage({viewport:{width:393,height:852},isMobile:true,hasTouch:true});
  try{
   seen.clear();p.on('pageerror',e=>report.errors.push(e.message));
   await p.addInitScript(i=>{
    Math.random=()=>(i+.1)/5;window.framesSeen=0;
    document.addEventListener('playing',e=>{window.framesSeen=e.target.videoWidth;window.clipDuration=e.target.duration;},true);
    window.addEventListener('ccx-opening-done',()=>window.closedAt=performance.now());
   },i);
   await p.goto('http://127.0.0.1:'+server.address().port+'/ordering/',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>window.closedAt||window.framesSeen,null,{timeout:6000});
   const meta=await p.evaluate(()=>[window.framesSeen,window.clipDuration]);
   if(meta[0]){
    assert.equal(meta[1],3.6);
    await p.waitForTimeout(1450);
    await p.screenshot({path:path.join(output,id+'.png')});
   }
   await p.waitForFunction(()=>window.closedAt,null,{timeout:6400});
   assert.ok(await p.evaluate(()=>window.closedAt<5900&&!document.querySelector('#ccx-welcome')));
   assert.ok([...seen].every(x=>x==='/ordering/intro/'+id+'.mp4'));
   report.movies.push({id,width:meta[0],decoded:!!meta[0],loaded:[...seen]});
   if(process.env.CCX_REQUIRE_H264==='1')assert.ok(meta[0],'expected H.264 decoding');
   await p.locator('#fixture-action').click({timeout:2400});
  }finally{await p.close();}
 }
 }finally{server.close();}
}
(async()=>{
 const browser=await playwright[report.engine].launch({headless:true});
 try{
 const devices=[[320,844],[390,844],[430,844],[393,852],[440,956],[344,882],[360,880],[412,915],[844,390],[768,1024]];
 const run=async(w,h,m,i=0)=>{
  try{await simulate(browser,w,h,m,i);report.cases.push({w,h,m,pass:true});}
  catch(e){report.errors.push({w,h,m,error:e.stack.slice(0,600)});}
 };
 for(const [i,[w,h]] of devices.entries())await run(w,h,'geometry',i%5);
 for(const width of [320,390,430])for(const mode of ['mouse','touch','keyboard','hold','sound','return','blocked','bad-file','reduce','slow-app'])await run(width,844,mode);
 for(const mode of ['late','save-data','no-decoder','expiry','missing-script','hide','warm-notice','notice','reload','rescue','no-repeat','disabled','storage-failure','stall'])await run(393,852,mode);
 await real(browser);
 }finally{await browser.close();}
 report.passed=report.cases.length;fs.writeFileSync(path.join(output,'splash-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
