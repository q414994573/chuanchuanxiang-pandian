'use strict';
// Exercise the actual request arbiter, SVG and event handlers. Keep the
// clock local to each case. No shared globals, external reads or accounts.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),{createRequire}=require('node:module');
const file=require.resolve('../redesign-preview/cloud-wait.cjs');
const source=new vm.Script(fs.readFileSync(file,'utf8'),{filename:file});

function fixture(){
 let serial=0,now=0,splash=false;
 const timers=new Map(),frames=new Map(),mounted=new Set();
 function step(ms){
  const end=now+ms;
  for(;;){
   const pair=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
   if(!pair||pair[1].at>end)break;
   timers.delete(pair[0]);now=pair[1].at;pair[1].fn();
  }
  now=end;
 }
 const mod={};
 source.runInNewContext({module:mod,require:createRequire(file),
  setTimeout(fn,ms){timers.set(++serial,{fn,at:now+ms});return serial;},
  clearTimeout(id){timers.delete(id);}
 });
 function events(){
  const fns=new Map();
  return {addEventListener(name,fn){fns.set(name,fn);},emit(name){fns.get(name)?.();}};
 }
 const media={...events(),matches:false};
 const win={...events(),navigator:{onLine:true},performance:{now:()=>now},matchMedia:()=>media,
  requestAnimationFrame(fn){frames.set(++serial,fn);return serial;},
  cancelAnimationFrame(id){frames.delete(id);}
 };
 function host(id){
  return {id,open:true,isConnected:true,appendChild(node){node.parentNode=this;mounted.add(node);}};
 }
 const stats=host('stats');stats.open=false;
 const doc={...events(),body:host('body'),hidden:false,
  querySelector(s){return s==='#ccx-welcome'?splash:s.includes('#ccx-order-stats[open]')&&stats.open?stats:null;},
  createElement(){
   const children=new Map(),classes=new Set(),attrs=new Map();
   const svg={setAttribute(){}};
   const art={querySelector:s=>s==='canvas'?{getContext:()=>null}:svg,
    querySelectorAll:s=>Array.from({length:s==='.ccx-stick'?2:10},()=>svg)};
   children.set('.wait-art',art);
   return {dataset:{},setAttribute(k,v){attrs.set(k,v);},attrs,
    classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k);},contains:k=>classes.has(k)},
    remove(){mounted.delete(this);this.parentNode=null;},
    querySelector(s){if(!children.has(s))children.set(s,{});return children.get(s);}
   };
  }
 };
 const ctl=mod.exports.create(win,doc);
 function check(kind,opts={}){
  assert.equal(mounted.size,kind?1:0,'one visible indicator at most');
  if(!kind){assert.equal(frames.size,0);return;}
  const node=[...mounted][0],mode=opts.plain?'text':kind;
  assert.equal(node.dataset.wait,mode);
  assert.equal(node.dataset.request,kind);
  assert.equal(node.parentNode,opts.modal?stats:doc.body);
  assert.equal(node.attrs.get('role'),'status');
  assert.equal(node.attrs.get('aria-live'),'polite');
  assert.equal(node.querySelector('button').hidden,!opts.retry);
  assert.equal(node.querySelector('.wait-retry').hidden,!opts.retry);
  assert.equal(node.classList.contains('return-failed'),!!opts.retry&&kind!=='d');
  assert.equal(node.classList.contains('report-retry'),!!opts.retry&&kind==='d');
  assert.equal(frames.size,+(mode==='a'||mode==='d'));
  if(opts.label)assert.equal(node.querySelector('.ccx-return-label').textContent,opts.label);
  return node;
 }
 function gate(k,blocked){
  if(k==='hidden'){doc.hidden=blocked;doc.emit('visibilitychange');}
  if(k==='page')win.emit(blocked?'pagehide':'pageshow');
  if(k==='splash'){splash=blocked;if(!blocked)win.emit('ccx-opening-done');}
 }
 function online(on){win.navigator.onLine=on;win.emit(on?'online':'offline');}
 function reduced(on){media.matches=on;media.emit('change');}
 function empty(){
  check(null);assert.equal(timers.size,0);step(30000);
  win.emit('pageshow');reduced(false);online(true);check(null);
 }
 return {ctl,stats,win,doc,step,check,gate,online,reduced,empty};
}

const kinds='abcd';
// Interleavings of browser visibility, page cache and the opening curtain.
// An online or media change must not resurrect anything behind those gates.
for(const kind of kinds)for(const gate of ['hidden','page','splash'])
for(const at of [0,299,370])for(const change of ['offline','reduce','plain','stop','reset','supersede']){
 test('wait '+kind+' behind '+gate+' at '+at+'ms, '+change,()=>{
  const f=fixture(),job=f.ctl.begin(kind,{label:'original'});
  f.step(at);f.check(at>=300?kind:null);
  f.gate(gate,true);job.update({label:'working'});f.check(null);
  if(change==='offline')f.online(false);
  if(change==='reduce')f.reduced(true);
  if(change==='plain')job.update({plain:true});
  if(change==='stop')job.stop();
  if(change==='reset')f.ctl.reset();
  let next;
  if(change==='supersede'){
   next=f.ctl.begin(kind,{label:'new'});job.stop();
  }
  f.step(420);f.check(null);
  f.gate(gate,false);
  if(change==='stop'||change==='reset'){
   job.update({ready:true,label:'obsolete'});job.stop();f.empty();return;
  }
  if(next){
   job.update({problem:true});f.check(kind,{label:'new'});next.stop();f.empty();return;
  }
  const label=change==='offline'&&kind==='b'?'正在等待云端确认，请勿重复提交':'working';
  f.check(kind,{plain:true,label});
  if(change==='offline')f.online(true);
  if(change==='reduce')f.reduced(false);
  if(change==='plain')job.update({plain:false});
  f.check(kind,{label:'working'});job.stop();f.empty();
 });
}

// Stats and notifications share the visible dialog. The only retry
// button must belong to the failed order, even while the stats move.
for(const order of ['cd','dc'])for(const network of ['online','offline','reduce','both'])
for(const at of [0,210,300,900])for(const finish of ['retry','close','stats','notice','logout']){
 test('modal '+order+' '+network+' failure at +'+at+'ms, then '+finish,()=>{
  const f=fixture(),reduced=network==='reduce'||network==='both',offline=network==='offline'||network==='both';
  const plain=offline||reduced;
  f.online(!offline);f.reduced(reduced);
  let notices=0,c,d;
  for(const k of order){
   if(k==='c')c=f.ctl.begin('c',{label:'checking'});
   else {f.stats.open=true;d=f.ctl.begin('d',{host:f.stats,label:'statistics'});}
   if(k===order[0])f.step(351);
  }
  f.step(at);
  const first=at<300?order[0]:'c';
  f.check(first,{modal:true,plain});
  c.update({problem:true,ready:true,label:'order unavailable',retry(){notices++;}});
  if(order==='cd'&&at<300)f.check('c',{modal:true,plain:true,retry:true,label:'order unavailable'});
  f.step(301);
  const panel=f.check('d',{modal:true,plain,retry:true,label:'statistics'});
  assert.equal(panel.querySelector('.wait-retry span').textContent,'order unavailable');
  if(finish==='retry'){
   panel.querySelector('button').onclick();assert.equal(notices,1);
   c.update({problem:false,label:'checking again'});
   f.check('c',{modal:true,plain,label:'checking again'});
   c.stop();f.check('d',{modal:true,plain});d.stop();
  }else if(finish==='close'){
   f.stats.open=false;f.doc.emit('close');d.stop();
   f.check('c',{plain:true,retry:true,label:'order unavailable'});c.stop();
  }else if(finish==='stats'){
   d.stop();f.check('c',{modal:true,plain:true,retry:true,label:'order unavailable'});c.stop();
  }else if(finish==='notice'){
   c.stop();f.check('d',{modal:true,plain});d.stop();
  }else {
   f.ctl.reset();c.update({label:'old'});d.update({label:'stale'});c.stop();d.stop();
  }
  assert.equal(notices,+(finish==='retry'));f.empty();
 });
}

// Existing work stays visible until the incoming request is actually
// ready. Media/online changes or a pageshow can force an early repaint.
for(const first of kinds)for(const second of kinds)for(const repaint of ['pageshow','reduce','offline']){
 test('deferred '+first+'→'+second+' with '+repaint+' before threshold',()=>{
  const f=fixture(),rank='adcb';
  const a=f.ctl.begin(first,{label:'first'});f.step(310);
  const b=f.ctl.begin(second,{label:'second'});f.step(299);
  if(repaint==='pageshow')f.win.emit('pageshow');
  if(repaint==='reduce')f.reduced(true);
  if(repaint==='offline')f.online(false);
  const expect=(k,label)=>f.check(k,{plain:repaint!=='pageshow',label:repaint==='offline'&&k==='b'?'正在等待云端确认，请勿重复提交':label});
  expect(first,'first');f.step(1);
  if(rank.indexOf(first)>rank.indexOf(second))expect(first,'first');else expect(second,'second');
  a.stop();expect(second,'second');b.stop();f.empty();
 });
}
