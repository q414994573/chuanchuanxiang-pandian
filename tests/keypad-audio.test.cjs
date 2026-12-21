'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),fs=require('node:fs'),vm=require('node:vm');
const Feedback=require('../redesign-preview/interaction-feedback.cjs');
const {rate,clips}=require('../redesign-preview/keypad-clips.cjs');
const Cleanup=require('../redesign-preview/storage-cleanup.cjs');
const Core=require('../count-core.js'),source=require('../current-order.json');
const hash=x=>createHash('sha256').update(x).digest('hex');
const tap=()=>({isTrusted:true});
const names=[...'0123456789.','del'];
// Fingerprints of the accepted voices and the short, equalized A buzzer. Prevent silent
// remapping even if both the controller and the browser fixture load new data.
const ids=['33243ccb503fe8dc','8603334bd35f1a8f','78d19f9ce825cf99','11e3c9fe65a07fd1',
 '3cd40709b3e70f8b','b93f8b09c3bdb502','1478109dfa70e42e','ca2fcf6d5856ca65',
 '99889673f5b4af63','13fe72ba2d2a60af','40a94efea80071fb','0a002b09f22a915b'];
function device({store=new Map(),state='running',fail='',talking=false}={}){
 let current=null;
 const d={starts:[],ended:[],resumes:[],contexts:[],interrupts:0,gains:[],alerts:[],talking,store};
 const win=d.win={atob,document:{visibilityState:'visible'},performance:{now:()=>123},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
  navigator:{vibrate:n=>d.alerts.push(n)},
  webkitAudioContext:class{
   constructor(){this.state=state;this.currentTime=1;this.destination={};d.contexts.push(this);}
   close(){this.state='closed';}
   resume(){return new Promise(r=>d.resumes.push(()=>{this.state='running';r();}));}
   createBuffer(n,count,hz){
    if(fail==='buffer')throw Error('unavailable');
    const pcm=new Float32Array(count);
    return {pcm,hz,getChannelData:()=>pcm};
   }
   createGain(){return {connect(){},disconnect(){},gain:{setValueAtTime(v){d.gains.push(v);},linearRampToValueAtTime(v){d.gains.push(v);}}};}
   createOscillator(){return {frequency:{setValueAtTime(){}},start(){d.starts.push('click');},stop(){},connect(){},disconnect(){}};}
   createBufferSource(){
    return {connect(){},disconnect(){},start(){
     if(fail==='start')throw Error('rejected');
     if(current)d.overlap=true;
     current=this;d.starts.push(this.buffer);d.ended.push(this.onended);
    },stop(){if(current===this)current=null;}};
   }
  }};
 d.f=Feedback.create(win,{key:'dev',soundMuted:()=>d.talking,interruptSpeech(){d.interrupts++;d.talking=false;}});
 return d;
}
for(const [i,name] of names.entries())test('accepted keypad audio and one event per tap: '+name,()=>{
 const d=device({talking:true}),event=tap();d.f.set('sound',true);d.f.set('vibration',true);
 d.f.play(event,name);d.f.play(event,name);
 assert.equal(d.starts.length,1);assert.deepEqual(d.alerts,[8]);assert.equal(d.interrupts,1);
 const {pcm,hz}=d.starts[0];assert.equal(hz,22050);
 const bytes=Buffer.alloc(pcm.length*2);
 pcm.forEach((v,i)=>bytes.writeInt16LE(Math.round(v*32768),i*2));
 assert.equal(hash(bytes).slice(0,16),ids[i]);
 if(name==='del')assert.ok(Math.abs(pcm.length/hz-.132)<.0001);
 else assert.ok(pcm.length/hz<.4&&pcm.length/hz>.2);
});
test('delete has a distinct loud onset, audible upper harmonics and short decay for fast taps',()=>{
 const d=device();d.f.set('sound',true);
 for(let n=0;n<20;n++)d.f.play(tap(),'del');
 assert.equal(d.starts.length,20);assert.equal(d.overlap,undefined);
 const {pcm,hz}=d.starts[0],gain=d.gains[0];
 function rms(from,to,upper=false){
  let sum=0,low=0;
  const start=Math.round(from*hz),end=Math.round(to*hz),alpha=1-Math.exp(-2*Math.PI*800/hz);
  for(let i=start;i<end;i++){
   const x=pcm[i]*gain;
   low+=alpha*(x-low);
   sum+=Math.pow(upper?x-low:x,2);
  }
  return Math.sqrt(sum/(end-start));
 }
 // Old A was ~0.31 RMS for the first 80 ms. Peak is separately checked below.
 assert.ok(rms(0,.08)>.50);
 assert.ok(rms(0,.08,true)>.22);
 assert.ok(rms(.11,.132)<.10);
});
for(const first of names)test('new taps take priority without stale onended dropping the new key: '+first,()=>{
 const d=device();d.f.set('sound',true);d.f.play(tap(),first);
 for(const [i,next] of names.entries()){
  d.f.play(tap(),next);d.ended[i]();
 }
 assert.equal(d.overlap,undefined);assert.equal(d.starts.length,13);
 assert.equal(d.starts[0],d.starts[1+names.indexOf(first)]);
 d.f.play(tap(),'del');assert.equal(d.overlap,undefined);
 assert.equal(d.contexts.length,1);
});
for(const sound of [true,false])for(const digits of [true,false])for(const vibe of [true,false]){
 test('independent sound, numeric voice and vibration '+[sound,digits,vibe],()=>{
  const d=device();assert.equal(d.f.digitsEnabled(),true);
  d.f.set('sound',sound);d.f.setDigits(digits);d.f.set('vibration',vibe);
  const other=device({store:d.store});assert.equal(other.f.digitsEnabled(),digits);
  assert.equal(device().f.digitsEnabled(),true);
  for(const k of ['7','.','del'])other.f.play(tap(),k);
  assert.deepEqual(other.alerts,vibe?[8,8,8]:[]);
  assert.deepEqual(other.starts.map(x=>typeof x==='string'?x:'recording'),
   sound?[digits?'recording':'click',digits?'recording':'click','recording']:[]);
  if(!sound)assert.equal(other.contexts.length,0);
 });
}
for(const fail of ['start','buffer','decode'])test('ordinary click fallback if keypad audio fails at '+fail,()=>{
 const d=device({fail});if(fail==='decode')d.win.atob=()=>{throw Error('bad data');};
 d.f.set('sound',true);d.f.play(tap(),'del');assert.deepEqual(d.starts,['click']);
});
test('late permission cannot replay an old digit or a deleted value',async()=>{
 const d=device({state:'suspended'});d.f.set('sound',true);
 d.f.prepareKeypad(tap());d.f.play(tap(),'1');d.f.play(tap(),'del');
 assert.equal(d.resumes.length,1);d.resumes[0]();await Promise.resolve();assert.deepEqual(d.starts,[]);
 d.f.play(tap(),'2');assert.equal(d.starts.length,1);
});
test('only trusted visible keyboard events can play, and audio stops on hiding',()=>{
 const d=device();d.f.set('sound',true);
 d.f.prepareKeypad({});d.f.play({isTrusted:false},'9');assert.equal(d.contexts.length,0);
 d.f.play(tap(),'1');d.win.document.visibilityState='hidden';d.f.play(tap(),'del');
 assert.equal(d.starts.length,1);assert.equal(d.contexts[0].state,'closed');
});
test('daily and manual cleanup preserve all media preferences, clips and loader assets',async()=>{
 const key='ccx-ordering-draft-v1',current=Core.create(source,'2026-12-18','count-current');
 const raw=JSON.stringify({draft:current}),store=new Map([[key,raw],[key+':before-shared:1',raw]]);
 const prefs=new Map([[key+':feedback:digits','off'],[key+':feedback','{"sound":true}'],['ccx-persistence-asked','1'],['ccx:release:later','aabbccddeeff0011']]);
 for(const id of 'abcde'){
  prefs.set('ccx:marks5:sound:'+id,'off');prefs.set('ccx:marks5:hd:'+id,'ready');
 }
 for(const [p,v] of prefs)store.set(p,v);
 const s={get length(){return store.size;},key:i=>[...store.keys()][i],getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const opts={key,source,legacy:true};
 assert.equal(Cleanup.dailyDuplicates(s,opts).removed,1);
 const old=Core.create(source,'2026-12-16','count-old');
 store.set(key+':recovery:2',JSON.stringify({draft:old}));
 const plan=await Cleanup.verifyArchives(Cleanup.inspect(s,opts),source,async id=>({localId:id,draft:old}));
 assert.equal(Cleanup.execute(s,plan).removed,1);
 for(const [p,v] of prefs)assert.equal(store.get(p),v);
 assert.equal(store.get(key),raw);
 const worker=fs.readFileSync(require.resolve('../ordering/phone-service.js'),'utf8');
 const manifest=JSON.parse(worker.match(/^const shellManifest=(.*);$/m)[1]);
 for(const file of ['../redesign-preview/preview.bundle.js','../redesign-preview/preview.css','./assets/emblem-small.png','./assets/overlay-relief-aligned.png']){
  const bytes=fs.readFileSync(__dirname+'/../ordering/'+file);
  assert.equal(manifest.digests[Object.keys(manifest.digests).find(k=>k.split('?')[0]===file)],hash(bytes));
  if(file.endsWith('.js'))for(const clip of Object.values(clips))assert.ok(bytes.includes(clip));
 }
 // Simulate activation in the presence of the current shell, its predecessor
 // and the independent video/notification caches.
 const keep='ccx-ordering-opening-'+manifest.version;
 const caches=new Set([keep,'ccx-intro-media-v1','ccx-notification-receipts-v1','ccx-ordering-opening-old']);
 const events={};
 // A boolean hit no longer proves integrity. Supply each real cached
 // response and explicitly model natural activation after the last tab exits.
 const scope='https://ccx.invalid/ordering/';
 const assets=new Map(Object.keys(manifest.digests).map(file=>[
  new URL(file,scope).href,fs.readFileSync(__dirname+'/../ordering/'+file.split('?')[0])
 ]));
 const read=new Set();
 vm.runInNewContext(worker,{URL,crypto:globalThis.crypto,Response,clients:{matchAll:async()=>[]},
  self:{registration:{scope},addEventListener:(k,v)=>events[k]=v},indexedDB:{},
  caches:{open:async key=>({match:async url=>{
   assert.equal(key,keep);read.add(url);return new Response(assets.get(url));
  }}),keys:async()=>[...caches],delete:async k=>caches.delete(k)}});
 let task;events.activate({waitUntil:p=>task=p});await task;
 assert.deepEqual(read,new Set(assets.keys()));
 assert.deepEqual([...caches],[keep,'ccx-intro-media-v1','ccx-notification-receipts-v1']);
});

test('all approved recordings survive both emergency boot paths and standby recovery',t=>{
 const root=require('node:path').resolve(__dirname,'..');
 const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'ccx-voice-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const output=dir+'/standby';
 require('../ops/standby.cjs')(output);
 const main=fs.readFileSync(root+'/redesign-preview/preview.bundle.js');
 const mirror=fs.readFileSync(output+'/recovery/'+hash(main)+'.bin');
 assert.ok(mirror.equals(main));
 for(const file of [require('../scripts/recovery-page.cjs')(root),fs.readFileSync(output+'/ordering/index.html','utf8')]){
  for(const name of names)assert.ok(file.includes(clips[name]),'missing recording '+name);
 }
});

test('a canceled first press after backgrounding may unlock sound but cannot speak',()=>{
 const d=device();d.f.set('sound',true);d.f.play(tap(),'4');d.f.stop();
 d.f.prepareKeypad(tap());
 assert.equal(d.contexts.length,2);assert.equal(d.contexts[0].state,'closed');
 assert.equal(d.starts.length,1);assert.equal(d.interrupts,1);
 d.f.play(tap(),'7');assert.equal(d.starts.length,2);
});

test('an interrupted and stalled audio context can recover on a fresh trusted tap without replay',async()=>{
 const d=device();let now=0;d.win.performance.now=()=>now;
 d.f.set('sound',true);d.f.play(tap(),'1');
 d.contexts[0].state='interrupted';now=10;
 d.f.play(tap(),'2');assert.equal(d.resumes.length,1);
 now=400;d.f.prepareKeypad(tap());
 assert.equal(d.contexts.length,2);assert.equal(d.contexts[0].state,'closed');
 d.f.play(tap(),'3');d.resumes[0]();await Promise.resolve();
 assert.equal(d.starts.length,2);assert.equal(d.contexts[1].state,'running');
});
test('all approved recording gains are higher yet PCM peaks remain below clipping',()=>{
 for(const name of names){
  const d=device();d.f.set('sound',true);d.f.play(tap(),name);
  const gain=d.gains[0];assert.equal(gain,name==='del'?2.3:1.65);
  const peak=d.starts[0].pcm.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  assert.ok(peak*gain<=0.9,'unclipped '+name);
 }
});
