'use strict';
// Reuse the real mobile UI with the Firebase boot removed, fixture-only data
// and a blocked network. Only the product TTS engine is simulated. Record the
// PCM actually submitted to the native Web Audio API, not a "play" request.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const output=process.env.CCX_BROWSER_OUTPUT||'/tmp/ccx-keypad-audio/'+engine;
const source=process.env.CCX_BROWSER_SOURCE||path.join(__dirname,'..');
const {rate,clips}=require(path.resolve(source,'redesign-preview/keypad-clips.cjs'));
const runner=path.join(__dirname,'mobile-workflow.browser.cjs');
const prelude=fs.readFileSync(runner,'utf8').split('(async()=>{\n const browser=')[0]
 .replace('localStorage.clear();','localStorage.removeItem(KEY);')
 .replace(' state(){return {screen,',`
 audioSetup(role,mode){
  sessionStorage.clear();amendment=null;amendmentCell=null;amendInput=null;
  this.setup(role,mode);
  draft.scope=['kr','cn','other','drinks'];
  peerBase=peerLatest={...peerBase,date:draft.date,draft:C.clone(draft)};
  if(order){
   peerApi.amend=()=>{throw Error('unexpected amendment submission')};
   loadAmendment(order);
  }
  render();
 },
 peerExample(){
  const incoming=C.clone(peerBase);
  incoming.revision++;incoming.draft.items['kr:8'].quantity='6';peerReceive(incoming);
 },
 deletionState(id){
  const a=currentAmendment();
  return {item:draft.items[id],seen:draft.seen[id],version:draft.contentVersion,held:heldPrev[id],
   changes:a?.changes,stored:a&&sessionStorage.getItem(a.key)};
 },
 state(){return {draftValues:C.clone(draft.items),screen,`);
const {html}=Function('require','__dirname','__filename','process',prelude+'\nreturn {html};')(require,__dirname,runner,process);
const report={engine,cases:[],errors:[],limitations:['Native Web Audio with simulated product narration. No phone speaker, hardware latency or vibration measurement.']};
const signatures={};
for(const [key,b64] of Object.entries(clips)){
 const bytes=Buffer.from(b64,'base64');
 let hash=0;
 for(let i=0;i<bytes.length;i+=2)hash=(Math.imul(hash,31)+bytes.readInt16LE(i))|0;
 signatures[rate+'/'+bytes.length/2+'/'+hash]=key;
}
assert.equal(Object.keys(signatures).length,12);
function instrument(){
 const m=window.sounds={events:[],ctx:[],speaking:null,untrusted:0,active:0,overlap:0,failOnce:false};
 const native=window.AudioContext||window.webkitAudioContext;
 // WebKit can be suspended during the enabling gesture. Track resume()
 // even when that first gesture intentionally did not create a sound node.
 const resume=native.prototype.resume;
 native.prototype.resume=function(...args){
  if(!m.ctx.includes(this))m.ctx.push(this);
  return resume.apply(this,args);
 };
 const synthesis={getVoices:()=>[],speak(u){m.speaking=u;u.onstart?.({});},cancel(){const u=m.speaking;m.speaking=null;u?.onerror?.({error:'canceled'});}};
 Object.defineProperty(window,'speechSynthesis',{value:synthesis,configurable:true});
 Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(text){this.text=text;}},configurable:true});
 document.addEventListener('click',event=>{if(!event.isTrusted&&event.target.closest('[data-key]'))m.untrusted++;},true);
 for(const kind of ['createOscillator','createBufferSource']){
  const factory=native.prototype[kind];
  native.prototype[kind]=function(...args){
   if(!m.ctx.includes(this))m.ctx.push(this);
   if(kind==='createBufferSource'&&m.failOnce){m.failOnce=false;throw Error('Simulated audio failure');}
   const n=factory.apply(this,args),start=n.start.bind(n);
   n.start=(...params)=>{
    const value=start(...params);
    if(kind==='createOscillator'){m.events.push('click');return value;}
    const b=n.buffer,pcm=b.getChannelData(0);
    let hash=0;
    for(const x of pcm)hash=(Math.imul(hash,31)+Math.round(x*32768))|0;
    m.events.push(b.sampleRate+'/'+b.length+'/'+hash);
    if(m.active)m.overlap++;
    m.active++;
    let active=true;
    const ended=()=>{if(active){m.active--;active=false;}};
    n.addEventListener('ended',ended,{once:true});
    const stop=n.stop.bind(n);
    n.stop=(...args)=>{const r=stop(...args);if(!args[0]||args[0]<=n.context.currentTime)ended();return r;};
    return value;
   };
   return n;
  };
 }
}
const url='https://ccx.invalid/ordering/';
async function exercise(browser,role,width){
 const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width,height:910},serviceWorkers:'block'});
 try{
  await context.addInitScript(instrument);
  const page=await context.newPage();page.setDefaultTimeout(6000);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.route('**/*',async route=>{
   const address=route.request().url();
   if(address===url)return route.fulfill({contentType:'text/html',body:html});
   if(address===url+'assets/overlay-relief-aligned.png')return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(source,'ordering/assets/overlay-relief-aligned.png'))});
   report.errors.push('Unexpected network '+address);await route.abort();
  });
  const tap=selector=>page.locator(selector).first().tap();
  const tab=name=>tap('[data-tab="'+name+'"]');
  const action=name=>tap('[data-act="'+name+'"]');
  const openFeedback=async()=>{
   await tab('more');
   await tap('details[data-more-section="feedback"] > summary');
   await page.locator('[data-kind=digits]').waitFor({state:'visible'});
  };
  const toggle=name=>tap('[data-act="feedback-toggle"][data-kind="'+name+'"]');
  const key=k=>tap('.pad [data-key="'+k+'"]');
  const countCell='[data-act=open][data-id="kr:7"][data-field=qty]';
  const setup=mode=>page.evaluate(({role,mode})=>window.__ccx.audioSetup(role,mode),{role,mode});
  const values=()=>page.evaluate(()=>window.__ccx.state());
  const clear=()=>page.evaluate(()=>window.sounds.events.length=0);
  const events=async()=> (await page.evaluate(()=>window.sounds.events)).map(x=>signatures[x]||x);
  const ready=()=>page.waitForFunction(()=>window.sounds.ctx.some(c=>c.state==='running'));
  const mark=name=>report.cases.push({name:role+' '+width+' '+name,pass:true});
  const check=async(name,sequence)=>{assert.deepEqual(await events(),sequence,name);mark(name);await clear();};
  const deleteThroughEmpty=async(label,id,initial,amending=false)=>{
   const raw=async()=>amending?page.locator('[data-amend-qty]').inputValue():(await values()).draftValues[id].quantity;
   const snapshot=()=>page.evaluate(id=>window.__ccx.deletionState(id),id);
   assert.equal(await raw(),initial);
   for(let n=initial.length;n>0;n--){
    await key('del');
    assert.equal(await raw(),initial.slice(0,n-1));
   }
   await check(label+' plays once per erased character',Array(initial.length).fill('del'));
   const empty=await snapshot();
   for(let n=0;n<3;n++)await key('del');
   assert.equal(await raw(),'');
   assert.deepEqual(await snapshot(),empty,label+' empty taps must leave the edit unchanged');
   await check(label+' plays once per empty delete without changing data',['del','del','del']);
  };
  const clean=async()=>{
   assert.deepEqual(await page.evaluate(()=>[window.sounds.untrusted,window.sounds.overlap]),[0,0]);
   assert.equal((await values()).reads,0);
  };
  await page.goto(url);await setup('draft');
  await openFeedback();
  assert.equal(await page.locator('[data-kind=digits]').count(),1);
  await toggle('sound');await ready();
  await tab('count');await tap(countCell);await clear();
  await key('0');
  assert.equal((await values()).draftValues['kr:7'].quantity,'1');
  await check('protected original value does not read rejected zero',[]);
  for(const k of '1234567890')await key(k);
  assert.equal((await values()).draftValues['kr:7'].quantity,'1234567890');
  await check('all ten digits match their own recorded PCM with no additional tone',[...'1234567890']);
  await key('del');await page.waitForTimeout(820);
  await check('one deletion plays only the approved buzzer, no late remainder',['del']);
  await deleteThroughEmpty('count','kr:7','123456789');
  assert.equal((await values()).draftValues['kr:7'].quantity,'');
  for(const k of ['1','.','.','5','2','3','4'])await key(k);
  assert.equal((await values()).draftValues['kr:7'].quantity,'1.523');
  await check('decimal and too many fractional digits',['1','.','5','2','3']);
  for(const act of ['next','prev','close']){
   await page.waitForTimeout(80);
   await action(act);
   await check(act+' retains the ordinary oscillator',['click']);
  }
  await setup('draft');await clear();
  await page.evaluate(()=>window.__ccx.peerExample());
  assert.equal((await values()).draftValues['kr:8'].quantity,'6');
  await check('remote edits and repaint are silent',[]);
  await openFeedback();await action('speech-toggle');await tab('order');
  await tap('[data-act=edit][data-id="kr:7"]');
  assert.ok(await page.evaluate(()=>window.sounds.speaking?.text));
  await clear();await key('5');
  assert.equal(await page.evaluate(()=>window.sounds.speaking?.text||null),null);
  await key('del');await key('2');
  await check('fresh order key takes precedence over narration and delete',['5','del','2']);
  await action('order-next');
  assert.ok(await page.evaluate(()=>window.sounds.speaking?.text));
  assert.equal(await page.evaluate(()=>window.sounds.active),0);
  mark('moving to a new product ends old PCM before the next name');
  await action('close');await openFeedback();await action('speech-toggle');
  await toggle('digits');
  await clean();await page.reload();await setup('draft');
  await check('restoring preferences never autoplays',[]);
  await tab('order');await tap('[data-act=edit][data-id="kr:7"]');await ready();
  await clear();await page.waitForTimeout(80);await key('5');await key('del');
  await check('digits preference survives reload, preserves A delete',['click','del']);
  await action('close');await openFeedback();await toggle('digits');await toggle('sound');
  await tab('count');await tap(countCell);await clear();
  await key('4');await key('6');await key('del');
  assert.equal((await values()).draftValues['kr:7'].quantity,'4');
  await check('master sound off keeps editing functional',[]);
  await key('del');await key('del');
  assert.equal((await values()).draftValues['kr:7'].quantity,'');
  await check('master sound off also silences empty delete',[]);
  await action('close');await openFeedback();await toggle('sound');await ready();
  await setup('draft');await action('open-order-search');await page.locator('#find').fill('腐竹');
  await tap('[data-act=edit][data-id="cn:33"][data-field=qty]');await clear();await key('9');
  assert.equal((await values()).draftValues['cn:33'].quantity,'9');
  await check('order search uses the same approved clips',['9']);
  await page.evaluate(()=>window.sounds.failOnce=true);
  await key('2');await key('1');
  assert.equal((await values()).draftValues['cn:33'].quantity,'921');
  await check('node failure falls back to a click and never delays the next digit',['click','1']);
  await deleteThroughEmpty('draft order','cn:33','921');
  await setup('finalized');
  const original=(await values()).order;
  await tap('[data-act=amend-open][data-id="kr:7"]');await clear();
  for(const k of ['7','.','.','5','del','2'])await key(k);
  assert.equal(await page.locator('[data-amend-qty]').inputValue(),'7.2');
  assert.deepEqual((await values()).order,original);
  await check('local post-finalization editing, no submission',['7','.','5','del','2']);
  await deleteThroughEmpty('amendment','kr:7','7.2',true);
  assert.deepEqual((await values()).order,original);
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>window.sounds.active),0);await clean();
  await check('backgrounding clears playback and never replays stale input',[]);
 }finally{await context.close();}
}
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 const browser=await playwright[engine].launch({headless:true});report.browserVersion=browser.version();
 try{
  for(const [role,width] of [['owner',393],['editor',430]]){
   try{await exercise(browser,role,width);}
   catch(e){console.error(role,e);report.cases.push({name:role+' keypad audio',pass:false,error:e.stack});}
  }
 }finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(output,'keypad-audio-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({engine,passed:report.passed,failed:report.failed,pageErrors:report.errors}));
 if(report.failed||report.errors.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
