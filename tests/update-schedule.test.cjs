'use strict';
// A controllable foreground clock, the production scheduler and no push API.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const raw=fs.readFileSync('ordering/install.js','utf8');
const release=JSON.parse(fs.readFileSync('ordering/release.json'));
const worker=fs.readFileSync('ordering/phone-service.js','utf8');
const shell=JSON.parse(worker.match(/^const shellManifest=(.*);$/m)[1]);
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
test('public release binds the running build, shell digest and verified entry',()=>{
 const html=fs.readFileSync('ordering/index.html','utf8');
 assert.ok(html.includes('<meta name="ccx-version" content="'+release.build+'">'));
 assert.ok(html.includes('./install.js?v='+hash(raw).slice(0,16)));
 assert.equal(release.entry,hash(html));
 assert.equal(shell.digests['index.html'],release.entry);
 assert.equal(release.build,shell.build);
 assert.equal(release.version,shell.version);
 assert.equal(hash(JSON.stringify(shell.digests)).slice(0,16),release.version);
 assert(!Object.keys(shell.digests).some(key=>key.includes('release.json')));
 assert(require('../scripts/site-files.cjs').includes('ordering/release.json'));
 assert.deepEqual(Object.keys(release).sort(),['build','entry','summary','version']);
 assert.doesNotMatch(raw,/requestPermission|showNotification|pushManager|sendBeacon|\.subscribe\(|\.unregister\(|location\.replace|localStorage\.clear/);
});
function clock({broken=false,hidden=false}={}){
 const window=new EventTarget(),document=new EventTarget(),navigator={onLine:true,serviceWorker:{}};
 document.hidden=hidden;
 const timers=new Map(),calls=[];let now=50000000,id=0;
 const setup={window,document,navigator,Event,AbortSignal,MessageChannel,URL,Date:{now:()=>now},
  location:{href:'https://ccx.invalid/ordering/?private=test'},
  localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null,removeItem(){}},
  setTimeout(fn,gap){timers.set(++id,{at:now+gap,fn});return id;},clearTimeout:k=>timers.delete(k),
  async fetch(path,opts){
   calls.push({path,opts});if(broken)throw Error('fixture');
   return {ok:true,json:async()=>release};
  }
 };
 vm.runInNewContext(raw.slice(raw.indexOf('function monitorReleases'))+
  '\nmonitorReleases(Promise.resolve(null),"'+release.build+'");',setup);
 const flush=()=>new Promise(r=>setImmediate(r));
 const fire=name=>window.dispatchEvent(new Event(name));
 return {calls,api:window.ccxUpdate,flush,fire,heal:()=>broken=false,
  async tick(ms){
   now+=ms;
   for(const [k,t] of [...timers])if(t.at<=now){timers.delete(k);t.fn();}
   await flush();
  },
  hidden(value){document.hidden=value;document.dispatchEvent(new Event('visibilitychange'));},
  online(value){navigator.onLine=value;fire(value?'online':'offline');}
 };
}
test('one launch check even on focus + manual request, no URL or account forwarded',async()=>{
 const f=clock();f.fire('focus');f.api.check();await f.flush();
 assert.equal(f.calls.length,1);
 const [{path,opts}]=f.calls;
 assert.equal(path,'./release.json');
 assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');
 assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
 assert.equal(f.api.getState().latest,release.build);
 assert.equal(f.api.getState().ready,'');
});
test('return at 4:59 does not check; return at 5:00 checks only once',async()=>{
 const f=clock();await f.flush();f.hidden(true);await f.tick(299999);
 f.hidden(false);f.fire('focus');await f.flush();assert.equal(f.calls.length,1);
 f.hidden(true);await f.tick(1);f.hidden(false);f.fire('focus');await f.flush();assert.equal(f.calls.length,2);
});
test('15-minute visible schedule sleeps when hidden, resumes once',async()=>{
 const f=clock();await f.flush();await f.tick(899999);assert.equal(f.calls.length,1);
 await f.tick(1);assert.equal(f.calls.length,2);
 f.hidden(true);await f.tick(3600000);assert.equal(f.calls.length,2);
 f.hidden(false);await f.flush();assert.equal(f.calls.length,3);
});
test('offline invalidates freshness, reconnect restores it with one lookup',async()=>{
 const f=clock();await f.flush();f.online(false);assert(!f.api.getState().verified);
 await f.tick(3600000);assert.equal(f.calls.length,1);
 f.online(true);f.fire('focus');await f.flush();
 assert(f.api.getState().verified);assert.equal(f.calls.length,2);
});
test('failed lookups use backoff, manual retry bypasses it',async()=>{
 const f=clock({broken:true});await f.flush();f.fire('focus');await f.tick(29999);assert.equal(f.calls.length,1);
 await f.tick(1);assert.equal(f.calls.length,2);await f.tick(59999);assert.equal(f.calls.length,2);
 await f.tick(1);assert.equal(f.calls.length,3);
 assert(!f.api.getState().verified);f.heal();await f.api.check();assert(f.api.getState().verified);
});
test('a launch in the background checks on visibility, never during background work',async()=>{
 const f=clock({hidden:true});await f.tick(1800000);assert.equal(f.calls.length,0);
 f.hidden(false);await f.flush();assert.equal(f.calls.length,1);
});
