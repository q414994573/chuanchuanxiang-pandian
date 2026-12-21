'use strict';
// Drive the production controller at exact media, input and timeout boundaries.
// Browser fixtures separately cover real pointer synthesis, styles and decoding.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const scriptSource=fs.readFileSync(path.join(__dirname,'../ordering/splash.js'),'utf8'),script=new vm.Script(scriptSource);
const films='abcde',key='ccx:marks5:last';
function start(id,{previous='',skip='',notice=false,brokenStore=false,hd,preferences={}}={}){
 let now=0,sequence=0,removed=0,ended=0;
 const timers=new Map(),requests=[],theme={content:'red'},store=new Map([[key,previous],['draft','keep']]);
 for(const [film,value] of Object.entries(preferences))store.set('ccx:marks5:sound:'+film,value);
 function tick(ms){
  const end=now+ms;
  for(;;){
   const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
   if(!next)break;
   timers.delete(next[0]);now=next[1].at;next[1].fn();
  }
  now=end;
 }
 function target(){
  const list=new Map();
  return {
   addEventListener(type,fn,options={}){
    if(!list.has(type))list.set(type,new Set());
    const entry={fn,once:options.once};list.get(type).add(entry);
    options.signal?.addEventListener('abort',()=>list.get(type).delete(entry),{once:true});
   },
   active:()=>[...list.values()].some(s=>s.size),
   send(type,data={}){
    let stopped=false;
    const event={target:this,timeStamp:now,preventDefault(){},stopImmediatePropagation(){stopped=true;},...data};
    for(const entry of list.get(type)||[]){
     if(entry.once)list.get(type).delete(entry);
     entry.fn(event);if(stopped)break;
    }
    return stopped;
   }
  };
 }
 const motion={...target(),matches:skip==='reduce'},window={...target(),dispatchEvent(e){assert.equal(e.type,'ccx-opening-done');ended++;}};
 const film={...target(),muted:true,currentTime:0,hasAttribute:()=>!!film.src,removeAttribute:()=>{delete film.src;},
  canPlayType:()=>'probably',load(){},pause(){},play(){
   if(film.throwOnPlay)throw Error('denied');
   return {catch:reject=>requests.push(reject)};
  }};
 const sound={...target(),hidden:true,contains:node=>node===sound,setAttribute(k,v){this[k]=v;}};
 const button={focus(){document.activeElement=this;}};sound.focus=button.focus;
 const welcome={...target(),dataset:{},classList:new Set(),remove(){removed++;},
  querySelector:s=>s==='video'?film:s==='.sound'?sound:button};
 const document={...target(),getElementById:()=>welcome,querySelector:()=>theme,hidden:skip==='hidden'};
 const choices=films.replace(previous,'');
 if(skip==='off')store.set('ccx:marks5:enabled','off');
 const released=[];
 const api=class extends URL{
  static createObjectURL(){return 'blob:'+id;}
  static revokeObjectURL(value){released.push(value);}
 };
 if(hd){
  const row=JSON.parse(scriptSource.match(/^ const hdManifest=(.*);$/m)[1])[id];
  store.set('ccx:marks5:hd:'+id,row.sha);window.caches={match:hd};
 }
 script.runInNewContext({
  document,window,URL:api,crypto,Blob,caches:window.caches,Event,AbortController,matchMedia:()=>motion,getComputedStyle:()=>({getPropertyValue:()=>'paper'}),
  location:new URL('https://ccx.invalid/ordering/'+((skip==='rescue'?'rescue.html':'')+(notice?'?notice=count-test/revision':''))),
  performance:{getEntriesByType:()=>[{type:skip}]},navigator:{onLine:true},
  localStorage:{getItem:k=>store.get(k),removeItem:k=>store.delete(k),setItem(k,v){if(brokenStore)throw Error('quota');store.set(k,v);}},
  Math:{...Object.fromEntries(['hypot','floor'].map(k=>[k,Math[k]])),random:()=>(choices.indexOf(id)+.5)/choices.length},
  setTimeout(fn,ms){timers.set(++sequence,{at:now+ms,fn});return sequence;},clearTimeout:k=>timers.delete(k)
 });
 if(!skip&&!hd){
  assert.equal(film.src,'./intro/'+id+'.mp4');
  assert.equal(window.ccxOpeningShown,true);assert.equal(theme.content,'paper');
 }
 function check(){
  assert.equal(ended,1);assert.equal(removed,1);assert.equal(theme.content,'red');
  assert.ok(!film.src&&film.muted);assert.equal(store.get('draft'),'keep');
  assert.equal(!!window.ccxOpeningShown,!skip);
  assert.equal(window.ccxOpeningState.active,false);
  tick(450);
  assert.equal(ended,1);assert.equal(timers.size,0);
  assert.ok(![document,window,motion].some(t=>t.active()),'page listeners released');
 }
 function tap(pointerType,x=100,y=200){
  const point={pointerId:7,pointerType,clientX:x,clientY:y,target:ended?document:button};
  const down=document.send('pointerdown',point),up=document.send('pointerup',point);
  const click=document.send('click',{target:document,detail:1,pointerType});
  assert.equal(down,up);assert.equal(up,click);
  return click;
 }
 return {document,window,film,released,sound,button,motion,store,requests,welcome,tick,check,tap,ended:()=>ended};
}
for(const notice of [false,true])for(const skip of ['off','reduce','hidden','reload','back_forward','rescue']){
 test('intro bypass without handoff '+skip+' notice='+notice,()=>{
  const r=start('a',{skip,notice});r.check();assert.equal(r.requests.length,0);
  assert.equal(r.window.ccxOpeningState.notice,notice);
 });
}
const notify=r=>r.window.send('ccx-notice-open');
const interrupts={
 hidden:r=>{r.document.hidden=true;r.document.send('visibilitychange');},
 reduced:r=>r.motion.send('change',{matches:true}),
 pagehide:r=>r.window.send('pagehide'),
 restored:r=>r.window.send('pageshow',{persisted:true}),
 escape:r=>r.document.send('keydown',{key:'Escape'})
};
for(const id of films){
 const probe=(name,fn)=>test('intro '+id+' '+name,fn);
 probe('cold notice plays once and warm notices never restart the film',()=>{
  const r=start(id,{notice:true});
  const state=r.window.ccxOpeningState;
  assert.ok(state.active&&state.notice&&!state.interacted);
  r.film.send('playing');r.tick(3000);notify(r);notify(r);
  assert.equal(r.ended(),0);assert.equal(r.requests.length,1);
  r.film.currentTime=3.2;r.film.send('timeupdate');r.tick(490);
  notify(r);assert.equal(r.requests.length,1);assert.equal(state.interacted,false);r.check();
 });
 for(const state of ['starting','static','playing','sound','leaving','stalled']){
  probe(state+' continues on new notice without extending the deadline',()=>{
   const r=start(id);
   const opening=r.window.ccxOpeningState;
   assert.ok(opening.active&&!opening.notice&&!opening.interacted);
   if(state==='static')r.requests[0]();
   if(!['starting','static'].includes(state))r.film.send('playing');
   if(state==='sound')r.sound.send('click');
   if(state==='leaving')r.film.send('ended');
   if(state==='stalled')r.film.send('waiting');
   const limit={starting:1280,static:380,leaving:490,stalled:600}[state]||4800;
   const calls=r.requests.length;
   r.tick(215);notify(r);notify(r);
   assert.ok(opening.active&&opening.notice);assert.equal(opening.interacted,state==='sound');
   assert.equal(r.requests.length,calls);assert.equal(r.ended(),0);
   r.tick(limit-216);assert.equal(r.ended(),0);r.tick(1);r.check();
  });
  for(const [event,stop] of Object.entries(interrupts))probe(state+' interrupted by '+event,()=>{
   const r=start(id);
   if(state==='static')r.requests[0]();
   if(!['starting','static'].includes(state))r.film.send('playing');
   if(state==='sound')r.sound.send('click');
   if(state==='leaving')r.film.send('ended');
   if(state==='stalled')r.film.send('waiting');
   r.tick(215);assert.equal(r.ended(),0);stop(r);
   assert.equal(r.ended(),1);
   if(event==='escape')assert.equal(r.window.ccxOpeningState.interacted,true);
   r.film.send('playing');r.film.send('ended');r.film.send('error');
   for(const reject of r.requests)reject();
   r.check();assert.equal(r.store.get(key),['static','starting'].includes(state)?'':id);
  });
 }
 for(const type of ['touch','pen']){
  for(const [ms,x,y,guard] of [[0,0,0,true],[90,2,9,true],[220,18,0,true],[221,0,0,false],[80,19,0,false],[80,13,13,false],[125,10,11,true],[500,0,0,false]]){
   probe(type+' repeated after '+ms+'ms offset '+x+','+y,()=>{
    const r=start(id);r.film.send('playing');
    assert.equal(r.tap(type),true);r.tick(ms);assert.equal(r.tap(type,100+x,200+y),guard);
    assert.equal(r.tap(type),false,'only one extra tap can be consumed');
    r.check();
   });
  }
 }
 for(const pointer of ['mouse','touch','pen'])for(const finish of ['up','hold','cancel','speaker']){
  probe(pointer+' '+finish+' then keyboard',()=>{
   const r=start(id);r.film.send('playing');
   const point={pointerType:pointer,pointerId:12,clientX:23,clientY:55,target:finish==='speaker'?r.sound:r.button};
   assert.equal(r.document.send('pointerdown',point),finish!=='speaker');
   assert.equal(r.window.ccxOpeningState.interacted,true);
   if(finish==='hold'||finish==='speaker'){r.film.send('ended');r.tick(510);}
   if(finish==='cancel'){r.document.send('pointercancel',point);interrupts.escape(r);}
   else assert.ok(r.document.send('pointerup',point));
   assert.equal(r.ended(),1);
   assert.ok(!r.document.send('keydown',{key:'Enter'}));
   assert.ok(!r.document.send('click',{detail:0,pointerType:''}));
   if(finish!=='cancel')assert.ok(r.document.send('click',{detail:1,pointerType:pointer}));
   assert.ok(!r.tap('mouse'));r.check();
  });
 }
 for(const first of ['waiting','pause'])for(const next of ['waiting','pause','playing']){
  for(const delay of [1,300,599])probe(first+' then '+next+' after '+delay+'ms',()=>{
   const r=start(id);r.film.send('playing');r.film.send(first);r.tick(delay);r.film.send(next);
   r.tick(599-delay);assert.equal(r.ended(),0);r.tick(1);
   if(next==='playing'){
    assert.equal(r.ended(),0);r.film.send('waiting');r.tick(599);assert.equal(r.ended(),0);r.tick(1);
   }
   r.check();
  });
 }
 for(const order of ['old','new','old-new','new-old','old-muted','throw','after-end'])probe('audio '+order,()=>{
  const r=start(id,{preferences:{[id]:'off'}});r.film.send('playing');
  const toggle=()=>r.sound.send('click');
  toggle();toggle();
  if(order==='throw')r.film.throwOnPlay=true;
  if(order!=='old-muted')toggle();
  if(order==='after-end')interrupts.pagehide(r);
  if(order==='old'||order==='old-muted'||order==='old-new')r.requests[1]();
  if(order.includes('new')||order==='after-end')r.requests[2]();
  if(order==='new-old')r.requests[1]();
  assert.equal(!r.film.muted,order==='old');
  if(!r.ended())assert.equal(r.sound['aria-pressed'],String(!r.film.muted));
  interrupts.escape(r);r.check();
 });
 for(const previous of ['',...films.replace(id,'')])for(const fail of [true,false]){
  probe('after '+(previous||'first launch')+(fail?' late frame':' just in time'),()=>{
   const r=start(id,{previous});r.tick(fail?900:899);r.film.send('playing');
   if(fail){
    assert.ok(r.welcome.classList.has('still'));r.tick(379);assert.equal(r.ended(),0);r.tick(1);
   }else{
    r.tick(3100);assert.equal(r.ended(),0);r.film.currentTime=3.2;r.film.send('timeupdate');
    assert.ok(r.welcome.classList.has('leaving'));r.tick(490);
   }
   assert.equal(r.store.get(key),fail?previous:id);r.check();
  });
 }
 probe('unwritable preferences still exit on the hard deadline',()=>{
  const r=start(id,{brokenStore:true});r.film.send('playing');r.tick(4799);
  assert.equal(r.ended(),0);r.tick(1);r.check();assert.equal(r.store.get(key),'');
 });
}

// Real bytes and digest. Simulate the two independent decoder failure signals,
// pending local storage, and the exact timing of a handoff during a retry.
const settle=()=>new Promise(setImmediate);
for(const id of films){
 const bytes=fs.readFileSync(path.join(__dirname,'../ordering/intro/hd/'+id+'.mp4'));
 const response=()=>new Response(bytes,{headers:{'Content-Type':'video/mp4'}});
 const light='./intro/'+id+'.mp4',blob='blob:'+id;
 for(const mode of ['finish','error','reject','both','reversed','notice','skip','timeout','late-reject','both-fail']){
  test('HD '+id+' decoder '+mode,async()=>{
   const r=start(id,{hd:response});
   const end=Date.now()+5000;
   while(!r.film.src&&Date.now()<end)await new Promise(ok=>setTimeout(ok,2));
   assert.equal(r.film.src,blob);
   if(mode==='finish'){
    r.film.send('playing');r.film.send('ended');r.tick(490);
   }else if(mode==='timeout'){
    r.tick(900);r.tick(380);
   }else{
    if(mode==='reject'||mode==='reversed')r.requests[0]();
    if(mode!=='reject')r.film.send('error');
    if(mode==='both')r.requests[0]();
    if(mode==='notice'){notify(r);assert.equal(r.ended(),0);assert.equal(r.window.ccxOpeningState.notice,true);}
    if(mode==='skip')r.tap('touch');
    r.tick(0);
    if(mode!=='skip'){
     assert.equal(r.film.src,light);assert.equal(r.requests.length,2);
     if(mode==='late-reject')r.requests[0]();
     if(mode==='both-fail'){r.requests[1]();r.tick(380);}
     else{r.film.send('playing');interrupts.escape(r);}
    }
   }
   r.check();assert.deepEqual(r.released,[blob]);
  });
 }
 for(const mode of ['missing','rejected','read-failure','wrong-size','html','partial','redirect','notice','late','late-error']){
  test('HD '+id+' optional local read '+mode,async()=>{
   let resolve;
   const pending=new Promise(ok=>{resolve=ok;});
   const r=start(id,{hd:async()=>{
    if(mode==='rejected')throw Error('storage');
    if(mode==='missing')return;
    if(mode==='partial')return new Response(bytes,{status:206,headers:{'Content-Type':'video/mp4'}});
    if(mode==='html')return new Response(bytes,{headers:{'Content-Type':'text/html'}});
    if(mode==='wrong-size')return new Response('x',{headers:{'Content-Type':'video/mp4'}});
    if(mode==='redirect')return {redirected:true,status:200};
    if(mode==='read-failure')return {status:200,headers:new Headers({'Content-Type':'video/mp4'}),arrayBuffer(){throw Error('lost');}};
    return pending;
   }});
   await settle();
   if(['notice','late','late-error'].includes(mode)){
    r.tick(249);assert.equal(r.requests.length,0);
    if(mode==='notice'){notify(r);assert.equal(r.ended(),0);assert.equal(r.window.ccxOpeningState.notice,true);}
    r.tick(1);
    assert.equal(r.film.src,light);
    if(mode==='late-error')r.requests[0]();
    resolve(null);await settle();
    if(mode==='late-error')r.tick(380);
   }else assert.equal(r.store.has('ccx:marks5:hd:'+id),false);
   if(!r.ended()){assert.equal(r.film.src,light);r.film.send('playing');interrupts.escape(r);}
   r.check();assert.equal(r.requests.length,1);assert.deepEqual(r.released,[]);
  });
 }
}

// The actual production controller, with exact policy denial and isolation.
for(const id of films)for(const pref of [undefined,'on','off','unknown'])for(const policy of ['allowed','denied','denied-twice'])for(const brokenStore of [false,true]){
 test('sound preference '+id+' '+pref+' '+policy+' '+brokenStore,()=>{
  const preferences=Object.fromEntries([...films].filter(x=>x!==id).map(x=>[x,'off']));
  if(pref!==undefined)preferences[id]=pref;
  const r=start(id,{preferences,brokenStore}),soundKey='ccx:marks5:sound:'+id;
  const initial=pref!=='off';
  assert.equal(r.film.muted,!initial);
  assert.equal(r.window.ccxOpeningAudio.enabled(id),initial);
  if(initial&&policy!=='allowed'){
   r.requests[0]({name:'NotAllowedError'});
   assert.equal(r.film.muted,true);assert.equal(r.requests.length,2);
   assert.equal(r.store.get(soundKey),pref);
   if(policy==='denied-twice'){
    r.requests[1]({name:'NotAllowedError'});r.tick(380);r.check();return;
   }
  }
  r.film.send('playing');
  assert.equal(r.sound['aria-pressed'],String(!r.film.muted));
  for(let i=0;i<4;i++){
   const on=r.film.muted;r.sound.send('click');
   assert.equal(r.film.muted,!on);
   assert.equal(r.sound['aria-pressed'],String(on));
   assert.equal(r.store.get(soundKey),brokenStore?pref:on?'on':'off');
   for(const x of films)if(x!==id)assert.equal(r.store.get('ccx:marks5:sound:'+x),'off');
  }
  assert.equal(r.window.ccxOpeningAudio.set('invalid',true),false);
  assert.equal(r.store.has('ccx:marks5:sound:invalid'),false);
  interrupts.escape(r);r.check();
 });
}
test('first load already exposes accessible recovery links while installation script is pending',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../ordering/index.html'),'utf8');
 const at=html.indexOf('<script src="./install.js?');
 assert.ok(at>0);
 const before=html.slice(0,at),help=before.match(/<div id="app"><div id="ccx-start-help">([\s\S]*?)<\/div><\/div>/);
 assert.ok(help,'slow synchronous installer must not block parsing the recovery links');
 assert.match(help[1],/href="\.\/rescue\.html"/);
 assert.match(help[1],/href="https:\/\/[^"]+"[^>]*>[^<]*备用/);
 assert.equal(html.split('id="app"').length,2);
});
