'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const init=require('../redesign-preview/intro-idle.cjs');
const origin='https://fixture.invalid/rest/ordering/';
const warm=new vm.Script('('+init.toString()+')(hd,appIdle)');
function model(o={}){
 let time=0,sequence=0,notify,blocked=false;
 const queue=new Map(),seen=[],put=[],records=new Map(),hints=new Map([['draft','keep'],['ccx:marks5:enabled',o.enabled]]);
 const target=()=>Object.assign(new EventTarget(),{fire(type){this.dispatchEvent(new Event(type));}});
 const motion=Object.assign(target(),{matches:!!o.reduce});
 const connection=Object.assign(target(),{type:'wifi',effectiveType:'4g',...o.network});
 const d=Object.assign(target(),{readyState:o.loading?'loading':'complete',hidden:!!o.hidden,
  createElement:()=>({canPlayType:()=>o.noPlayer?'':'probably'}),querySelector:()=>o.focus});
 const nav={connection:o.unknown?undefined:connection,onLine:!o.offline,
  storage:{estimate:()=>({usage:100,quota:o.quota??1e9})},
  locks:o.noLock?undefined:{request:(key,opts,fn)=>{assert.equal(opts.ifAvailable,true);return fn(!o.locked);}}};
 const hd={cache:'ccx-intro-media-v1',path:id=>'./intro/hd/'+id+'.mp4',key:id=>'ccx:marks5:hd:'+id,
  manifest:Object.fromEntries([...'abcde'].map((id,i)=>[id,{size:i+1,sha:id}])),
  verify:async(id,r)=>r?.value===id?new Uint8Array([id.charCodeAt(0)]):null};
 const cache={
  keys:()=>Array.from(records.keys(),ref=>({url:new URL(ref,origin).href})),match:ref=>{if(o.unreadable)throw Error('unreadable');return records.get(ref);},
  async put(ref,r){
   if(o.full)throw Error('full');
   const value=String.fromCharCode(...new Uint8Array(await r.arrayBuffer()));
   put.push(value);records.set(ref,{value});
  }
 };
 const caches={open:name=>{if(o.forbidden)throw Error('blocked');assert.equal(name,hd.cache);return cache;}};
 const data={getItem:k=>{if(o.denied)throw Error('blocked');return hints.get(k);},setItem:(k,v)=>hints.set(k,v)};
 const w=Object.assign(target(),{URL,crypto,AbortController,caches:o.noCache?null:caches});
 const setTimeout=(fn,ms)=>{queue.set(++sequence,{fn,at:time+ms});return sequence;};
 if(o.idle){
  w.requestIdleCallback=fn=>setTimeout(fn,100);
  w.cancelIdleCallback=id=>queue.delete(id);
 }
 warm.runInNewContext({document:d,window:w,navigator:nav,location:new URL(origin+(o.entry||'')),matchMedia:()=>motion,
  URL,Response,AbortController,localStorage:data,hd,caches,appIdle:()=>!o.busy,setTimeout,clearTimeout:id=>queue.delete(id),
  fetch:(ref,opts)=>{
   const id=ref.split('/').at(-1)[0];seen.push({id,opts,time});
   if(o.netError)throw Error('transport');
   if(o.hang){
    blocked=true;
    return new Promise((ok,no)=>{
     notify=()=>{blocked=false;ok({value:id});};
     if(!o.late)opts.signal.addEventListener('abort',()=>{blocked=false;no(Error('cancel'));});
    });
   }
   return {value:o.bad===id?'bad':id};
  }});
 async function tick(ms){
  const end=time+ms;
  for(let guard=0;guard<100;guard++){
   await new Promise(setImmediate);
   const row=[...queue].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!row||row[1].at>end){time=end;assert.equal(hints.get('draft'),'keep');return;}
   queue.delete(row[0]);time=row[1].at;row[1].fn();
  }
  assert.fail('retry loop');
 }
 return {d,w,nav,connection,motion,tick,seen,put,hints,hd,records,options:o,
  release:()=>notify(),blocked:()=>blocked,count:()=>queue.size};
}
test('wait for load, then quiet time, then idle. Download only one public movie at a time',async()=>{
 const m=model({loading:true,idle:true});
 await m.tick(60000);m.w.fire('load');await m.tick(12099);assert.equal(m.seen.length,0);
 await m.tick(1);assert.deepEqual(m.put,['a']);
 for(let i=1;i<5;i++){await m.tick(4099);assert.equal(m.put.length,i);await m.tick(1);assert.equal(m.put.length,i+1);}
 await m.tick(60000);
 assert.equal(m.count(),0);assert.equal(m.seen.length,5);
 for(const {opts,id} of m.seen){
  assert.equal(m.hints.get(m.hd.key(id)),id);
  assert.deepEqual([opts.cache,opts.priority,opts.credentials,opts.referrerPolicy,opts.redirect],['no-store','low','omit','no-referrer','error']);
 }
});
test('unreported connection, no idle API or web locks: conservative delay, then resume partial and evicted cache',async()=>{
 const m=model({unknown:true,noLock:true});
 m.records.set(m.hd.path('b'),{value:'b'});m.records.set(m.hd.path('e'),{value:'old'});
 m.hints.set(m.hd.key('d'),'d');m.hints.set(m.hd.key('e'),'old');
 await m.tick(19999);assert.deepEqual(m.seen,[]);
 await m.tick(1);assert.deepEqual(m.put,['a']);
 await m.tick(50000);assert.deepEqual(m.put,['a','c','d','e']);assert.equal(m.hints.get(m.hd.key('b')),'b');
});
for(const options of [{hidden:true},{noCache:true},{noPlayer:true},{locked:true},{quota:1024},{reduce:true},{offline:true},
 {entry:'?notice=count-test/rev'},{entry:'rescue.html'},{forbidden:true},{denied:true},{enabled:'off'},{focus:true},{busy:true},
 ...[{type:'cellular'},{type:'none'},{effectiveType:'slow-2g'},{effectiveType:'2g'},{effectiveType:'3g'},
 {rtt:800},{downlink:1.3},{saveData:true}].map(network=>({network}))]){
 test('no download '+JSON.stringify(options),async()=>{
  const m=model(options);await m.tick(90000);assert.equal(m.seen.length,0);
 });
}
for(const options of [{full:true},{netError:true},{hang:true}]){
 test('optional failure has no ready hint or spinning retry '+JSON.stringify(options),async()=>{
  const m=model(options);await m.tick(120000);assert.equal(m.seen.length,1);
  assert.equal(m.blocked(),false);assert.equal(m.count(),0);assert.equal(m.hints.has(m.hd.key('a')),false);
 });
}
for(const bad of 'abcde')test('bad file '+bad+' cannot poison or starve other films',async()=>{
 const m=model({bad});await m.tick(60000);
 assert.equal(m.seen.length,5);assert.deepEqual(m.put,[...'abcde'.replace(bad,'')]);
 assert.equal(m.hints.has(m.hd.key(bad)),false);
});
for(const trigger of ['pointerdown','input','keydown','wheel','touchstart','scroll','offline','visibilitychange','pagehide',
 'ccx-notice-open','storage','motion','connection'])for(const late of [false,true]){
 test('interrupt '+trigger+' even with late completion '+late,async()=>{
  const m=model({hang:true,late});await m.tick(12000);assert.equal(m.blocked(),true);
  if(trigger==='visibilitychange'){m.d.hidden=true;m.d.fire(trigger);}
  else if(trigger==='connection'){m.connection.saveData=true;m.connection.fire('change');}
  else if(trigger==='motion'){m.motion.matches=true;m.motion.fire('change');}
  else{if(trigger==='offline')m.nav.onLine=false;m.w.fire(trigger);}
  assert.equal(m.seen[0].opts.signal.aborted,true);
  if(late)m.release();
  await m.tick(11999);assert.deepEqual(m.put,[]);assert.equal(m.seen.length,1);
  m.options.hang=false;
  if(trigger==='visibilitychange'){m.d.hidden=false;m.d.fire(trigger);}
  if(trigger==='connection'){m.connection.saveData=false;m.connection.fire('change');}
  if(trigger==='motion'){m.motion.matches=false;m.motion.fire('change');}
  if(trigger==='offline'){m.nav.onLine=true;m.w.fire('online');}
  if(trigger==='pagehide'){await m.tick(60000);assert.equal(m.seen.length,1);m.w.fire('pageshow');}
  await m.tick(60000);
  assert.deepEqual(m.put,trigger==='ccx-notice-open'?[]:[...'abcde']);
 });
}

test('listed but unreadable entry is replaced, and the queue moves on',async()=>{
 const m=model({unreadable:true});m.records.set(m.hd.path('a'),{value:'old'});
 await m.tick(48000);assert.deepEqual(m.put,[...'abcde']);assert.equal(m.hints.get(m.hd.key('a')),'a');
});
