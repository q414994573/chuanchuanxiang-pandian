'use strict';
// Real touch events, keypad, recordings, visibility listeners and draft state.
// The OS lock, audio interruption and fold are controlled simulations. This
// complements keypad-audio.browser.cjs, which exercises the native Web Audio API.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const {profiles,contextOptions,launchDeviceBrowser}=require('./store-devices.cjs');
const devices=profiles.filter(p=>p.engine===engine);
const root=process.env.CCX_BROWSER_SOURCE||path.join(__dirname,'..');
const output=process.env.CCX_BROWSER_OUTPUT||path.join('/tmp/ccx-store-audio',engine);
const fixturePath=path.join(__dirname,'mobile-workflow.browser.cjs');
const fixture=fs.readFileSync(fixturePath,'utf8').split('(async()=>{\n const browser=')[0]
 .replace(' state(){return {screen,',`
 setupAudio(role){
  this.setup(role,'draft');
  draft.scope=['kr','cn','other','drinks'];
  peerBase=peerLatest={...peerBase,date:draft.date,draft:C.clone(draft)};
  peerApi.read=async()=>{this.reads++;return C.clone(peerBase)};
  render();
 },
 status(){return {quantity:draft.items['kr:7'].quantity,reads:this.reads,
  edit:{row:draft.items['kr:7'],seen:draft.seen['kr:7'],version:draft.contentVersion},
  verified:!wakeRead&&!wakeFailed&&!cloudConflict&&!localConflict};},
 state(){return {screen,`);
const {html}=Function('require','__dirname','__filename','process',fixture+'\nreturn {html};')(require,__dirname,fixturePath,process);
const {clips,rate}=require(path.resolve(root,'redesign-preview/keypad-clips.cjs'));
const expected=Object.fromEntries(Object.entries(clips).map(([name,raw])=>{
 const bytes=Buffer.from(raw,'base64');
 let hash=0;
 for(let i=0;i<bytes.length;i+=2)hash=(Math.imul(hash,31)+bytes.readInt16LE(i))|0;
 return [rate+'/'+bytes.length/2+'/'+hash,name];
}));
assert.equal(Object.keys(expected).length,12);
function installAudioProbe(){
 const probe=window.probe={events:[],touches:[],contexts:[],pending:[],stalled:null,active:0,hidden:false};
 // Playwright tap sends a physical-style touch in both engines. Inspect the
 // accepted click rather than assuming WebKit also exposes a pointerType.
 document.addEventListener('click',e=>{
  if(e.target.closest('.pad [data-key]'))probe.touches.push(e.isTrusted);
 },true);
 Object.defineProperties(document,{
  hidden:{get:()=>probe.hidden,configurable:true},
  visibilityState:{get:()=>probe.hidden?'hidden':'visible',configurable:true}
 });
 probe.visibility=hidden=>{probe.hidden=hidden;document.dispatchEvent(new Event('visibilitychange'));};
 class ProbeContext{
  constructor(){
   this.id=probe.contexts.length;
   this.state=probe.stalled||'running';probe.stalled=null;
   this.currentTime=0;this.destination={};
   probe.contexts.push(this);
  }
  close(){this.state='closed';return Promise.resolve();}
  resume(){return new Promise((resolve,reject)=>probe.pending.push({resolve,reject}));}
  createBuffer(channels,length,sampleRate){
   const channel=new Float32Array(length);
   return {sampleRate,length,getChannelData:()=>channel};
  }
  createGain(){
   return {gain:{setValueAtTime(value){this.value=value;},linearRampToValueAtTime(){}},connect(){},disconnect(){}};
  }
  createOscillator(){return {frequency:{setValueAtTime(){}},start(){},stop(){},connect(){},disconnect(){}};}
  createBufferSource(){
   const ctx=this;
   return {
    connect(node){this.gain=node.gain;},disconnect(){},
    start(){
     let hash=0;
     for(const value of this.buffer.getChannelData(0))hash=(Math.imul(hash,31)+Math.round(value*32768))|0;
     probe.active++;this.playing=true;
     probe.events.push([this.buffer.sampleRate+'/'+this.buffer.length+'/'+hash,
      this.gain.value,ctx.id,ctx.state,probe.active,document.hidden]);
    },
    stop(){if(this.playing)probe.active--;this.playing=false;}
   };
  }
 }
 Object.defineProperty(window,'AudioContext',{configurable:true,value:ProbeContext});
}
const report={engine,devices:[],errors:[],limits:'Emulated lock, visibility, viewport, audio suspension. No handset, speaker or Android system service.'};
async function exercise(browser,profile){
 const context=await browser.newContext({...contextOptions(profile),serviceWorkers:'block'});
 const url='https://device-audio.invalid/ordering/';
 const checks=[];
 try{
  await context.route('**/*',route=>{
   const address=route.request().url();
   if(address===url)return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(address===url+'assets/overlay-relief-aligned.png')return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(root,'ordering/assets/overlay-relief-aligned.png'))});
   report.errors.push('Unexpected network '+address);return route.abort();
  });
  await context.addInitScript(installAudioProbe);
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(url);
  await page.evaluate(role=>window.__ccx.setupAudio(role),profile.id==='boss'?'owner':'editor');
  const tap=s=>page.locator(s).first().tap();
  const key=k=>tap('.pad [data-key="'+k+'"]');
  const state=()=>page.evaluate(()=>({
   ...window.__ccx.status(),contexts:probe.contexts.map(c=>c.state),events:probe.events,
   pending:probe.pending.length,active:probe.active,touches:probe.touches
  }));
  const verify=async(quantity,sequence)=>{
   const s=await state();
   assert.equal(s.quantity,quantity);
   assert.deepEqual(s.events.map(([pcm,...rest])=>[expected[pcm],...rest]),sequence.map(([k,id])=>[k,k==='del'?2.3:1.65,id,'running',1,false]));
   assert.ok(s.touches.every(trusted=>trusted===true));
   return s;
  };
  await tap('[data-tab=more]');await tap('details[data-more-section=feedback] > summary');
  await tap('[data-act=feedback-toggle][data-kind=sound]');
  await tap('[data-tab=count]');await tap('[data-act=open][data-id="kr:7"][data-field=qty]');
  await key('2');
  const sequence=[['2',0]];
  const start=await verify('2',sequence);
  assert.equal(start.touches.length,1);
  assert.equal(start.active,1);
  checks.push('trusted keypad touch emits only the accepted recording');
  await page.evaluate(()=>probe.visibility(true));
  assert.equal((await verify('2',sequence)).active,0);
  await page.evaluate(()=>probe.visibility(false));
  await page.waitForFunction(reads=>{const s=window.__ccx.status();return s.reads>reads&&s.verified;},start.reads);
  assert.deepEqual((await verify('2',sequence)).contexts,['closed']);
  await key('6');sequence.push(['6',1]);
  assert.deepEqual((await verify('26',sequence)).contexts,['closed','running']);
  checks.push('first fresh gesture after a normal wake speaks once and appends to the same quantity');
  let value='26';
  for(const [cycle,settlement] of ['resolve','reject'].entries()){
   const before=await state();
   await page.evaluate(()=>probe.visibility(true));
   const hidden=await verify(value,sequence);
   assert.equal(hidden.active,0);
   assert.equal(hidden.contexts.at(-1),'closed');
   if(profile.id==='boss'){
    // Simulate a compact viewport and a changed, unfolded viewport while hidden.
    await page.setViewportSize({width:344,height:375});
    await page.setViewportSize({width:cycle?profile.width:412,height:cycle?profile.height:915});
   }
   const stalled=profile.engine==='webkit'?'interrupted':'suspended';
   await page.evaluate(stalled=>{probe.stalled=stalled;probe.visibility(false);},stalled);
   await page.waitForFunction(reads=>{const s=window.__ccx.status();return s.reads>reads&&s.verified;},before.reads);
   const resumed=await verify(value,sequence);
   assert.equal(resumed.contexts.length,before.contexts.length,'return alone must not play or allocate audio');
   await key('3');value+='3';
   const waiting=await verify(value,sequence);
   assert.equal(waiting.pending,1);
   assert.equal(waiting.contexts.at(-1),stalled);
   // A pending resume must not hold up digit input or start a timer-based replay.
   await page.waitForTimeout(420);
   const idle=await verify(value,sequence);
   assert.equal(idle.contexts.length,waiting.contexts.length);
   await key('4');value+='4';
   const fresh=waiting.contexts.length;
   sequence.push(['4',fresh]);
   const replaced=await verify(value,sequence);
   assert.deepEqual(replaced.contexts.slice(-2),['closed','running']);
   await page.evaluate(settlement=>probe.pending.shift()[settlement](),settlement);
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.equal((await verify(value,sequence)).contexts.at(-1),'running');
   await key('del');value=value.slice(0,-1);sequence.push(['del',fresh]);
   const after=await verify(value,sequence);
   assert.equal(after.touches.length,before.touches.length+3);
   assert.equal(after.pending,0);
   checks.push(stalled+' after '+(profile.id==='boss'?'fold/return':'lock/return')+' keeps input; late '+settlement+' cannot replay or stop fresh audio');
  }
  const beforeDeletes=await state();
  const contextId=beforeDeletes.contexts.length-1;
  assert.ok(value.length>1);
  while(value){
   await key('del');value=value.slice(0,-1);sequence.push(['del',contextId]);
  }
  const empty=await verify('',sequence);
  assert.equal(empty.touches.length,beforeDeletes.touches.length+beforeDeletes.quantity.length);
  for(let n=0;n<4;n++){
   await key('del');sequence.push(['del',contextId]);
  }
  const repeated=await verify('',sequence);
  assert.equal(repeated.touches.length,empty.touches.length+4);
  assert.deepEqual(repeated.edit,empty.edit);
  checks.push('after wake every consecutive delete plays once, even on an empty cell without changing its state');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  const end=await verify(value,sequence);
  assert.equal(end.active,0);
  assert.ok(end.contexts.every(status=>status==='closed'));
  checks.push('page exit closes all contexts and silences remaining playback');
  report.devices.push({id:profile.id,checks,acceptedTaps:end.touches.length});
 }finally{await context.close();}
}
(async()=>{
 assert.ok(devices.length,'no fixed store device for '+engine);
 const browser=await launchDeviceBrowser(pw,engine);
 try{
  for(const profile of devices){
   try{await exercise(browser,profile);}
   catch(error){report.errors.push(profile.id+': '+error.stack);}
  }
 }finally{await browser.close();}
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'store-device-audio.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 if(report.errors.length||report.devices.length!==devices.length)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
