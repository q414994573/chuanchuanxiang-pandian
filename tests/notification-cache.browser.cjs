'use strict';

// Real browser CacheStorage and Service Worker activation, with local push and display fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const playwright = require(process.env.CCX_PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.CCX_BROWSER_ENGINE || 'chromium';
const output = process.env.CCX_BROWSER_OUTPUT || '/tmp/ccx-notification-cache';
const source = fs.readFileSync(require.resolve('../ordering/phone-service.js'), 'utf8');

const assets=new Map(Object.keys(JSON.parse(source.match(/const shellManifest=(.*);/)[1]).digests)
 .map(p=>[new URL(p,'http://localhost/').pathname,path.join(__dirname,'../ordering',p.split('?')[0])]));
const instrument = `
// Only the isolated push fixture swaps workers immediately.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
const fixture = { full:false, shown:[], stages:[] };
const add = self.addEventListener.bind(self);
let handlePush;
self.addEventListener = function(name, handler, ...rest) {
  if (name === 'push') handlePush = handler;
  add(name, handler, ...rest);
};
const nativePut = Cache.prototype.put;
Cache.prototype.put = function(key, value) {
  if (fixture.full) return Promise.reject(new DOMException('fixture', 'QuotaExceededError'));
  return nativePut.call(this, key, value);
};
Object.defineProperties(self.registration, {
  showNotification: { value:async (_title, options) => { fixture.shown.push(options.tag); } },
  getNotifications: { value:async ({tag}) => fixture.shown.filter(t => t === tag).map(t => ({tag:t})) }
});
const nativeFetch=self.fetch.bind(self);
self.fetch = async (url, options) => {
  if (typeof url==='string' && new URL(url).origin===location.origin && options?.method!=='POST' && new URL(url).pathname!=='/order-receipt')return nativeFetch(url,options);
  if (new URL(url).pathname !== '/order-receipt') throw Error('unexpected request');
  fixture.stages.push(JSON.parse(options.body).stage);
  return new Response(null, {status:204});
};
add('message', event => event.waitUntil((async () => {
  if(event.data==='ccx-shell-status')return;
  try {
    const {full, payload} = event.data;
    fixture.full = full;
    let work;
    handlePush({data:{json:() => payload}, waitUntil:promise => { work = promise; }});
    await work;
    event.ports[0].postMessage({shown:fixture.shown, stages:fixture.stages});
  } catch (err) { event.ports[0].postMessage({error:String(err)}); }
})()));
`;

(async () => {
 const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Cache-Control', 'no-store');
  if (url.pathname === '/sw.js') {
   res.setHeader('Content-Type', 'application/javascript');
   const script=url.searchParams.get('v')==='3'?source.replace(/("index.html":")[a-f0-9]{64}/,(_,head)=>head+'0'.repeat(64)):source;
   res.end(instrument + '\n' + script + '\n// fixture version ' + Number(url.searchParams.get('v')));
  } else if (assets.has(url.pathname)) {
   res.end(fs.readFileSync(assets.get(url.pathname)));
  } else if (url.pathname === '/') {
   res.setHeader('Content-Type', 'text/html');
   res.end('<!doctype html><title>Isolated notification cache fixture</title>');
  } else { res.writeHead(404); res.end(); }
 });
 server.listen(0, '127.0.0.1');
 await once(server, 'listening');
 const report = {engine, cases:[], errors:[]};
 let browser;
 try {
  browser = await playwright[engine].launch({headless:true});
  report.browserVersion = browser.version();
  const page = await browser.newPage();
  page.on('pageerror', err => report.errors.push(err.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  async function activate(version) {
   await page.evaluate(async v => {
    const url = new URL('/sw.js?v=' + v, location.href).href;
    const reg = await navigator.serviceWorker.register(url);
    const w = [reg.installing, reg.waiting, reg.active].find(worker => worker?.scriptURL === url);
    if (!w) throw Error('new worker missing');
    await new Promise((resolve, reject) => {
     const timer = setTimeout(() => reject(Error('worker activation timed out')), 10000);
     function changed() {
      if (w.state === 'activated') { clearTimeout(timer); resolve(); }
      if (w.state === 'redundant') { clearTimeout(timer); reject(Error('worker became redundant')); }
     }
     w.addEventListener('statechange', changed);
     changed();
    });
    window.testWorker = w;
   }, version);
  }
  function push(revision, full = false) {
   const payload = {title:'Fictional order',body:'One item',tag:'count-fixture/'+revision,
    orderReceipt:{id:randomUUID(), token:randomUUID()}};
   return page.evaluate(data => new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => reject(Error('background push timed out')), 10000);
    channel.port1.onmessage = ({data:reply}) => {
     clearTimeout(timer); channel.port1.close();
     if (reply.error) reject(Error(reply.error)); else resolve(reply);
    };
    window.testWorker.postMessage(data, [channel.port2]);
   }), {full, payload});
  }
  async function check(name, run) {
   try { await run(); report.cases.push({name,pass:true}); }
   catch (error) { report.cases.push({name,pass:false,error:error.message}); }
  }
  await activate(1);
  await check('quota rejection after successful display suppresses the second attempt in the running worker', async () => {
   await push('first', true);
   const r = await push('first', true);
   assert.deepEqual(r.shown, ['count-fixture/first']);
   assert.deepEqual(r.stages, ['received','displayed','received','duplicate']);
  });
  await check('restored cache saves the unpersisted tag and the next revision into real browser storage', async () => {
   await push('second');
   const tags = await page.evaluate(async () => {
    const cache = await caches.open('ccx-notification-receipts-v1');
    const entries = await (await cache.match('/recent-notifications')).json();
    return entries.map(e => e.tag);
   });
   assert.deepEqual(tags.sort(), ['count-fixture/first','count-fixture/second']);
  });
  await check('replacement worker keeps both revisions silent and displays a genuinely new one', async () => {
   await activate(2);
   await push('first');
   await push('second');
   const r = await push('third');
   assert.deepEqual(r.shown,['count-fixture/third']);
   assert.equal(r.stages.filter(s => s === 'duplicate').length,2);
  });
  await check('invalid new build cannot replace the active shell or disrupt push',async()=>{
   await assert.rejects(activate(3),/worker became redundant/);
   const active=await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.getRegistration();
    const channel=new MessageChannel();
    const status=await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error('cache status timeout')),5000);
     channel.port1.onmessage=event=>{clearTimeout(timer);resolve(event.data);};
     registration.active.postMessage('ccx-shell-status',[channel.port2]);
    });
    return {url:registration.active.scriptURL,status};
   });
   assert.match(active.url,/sw.js\?v=2$/);
   assert.equal(active.status.ok,true);
   assert.deepEqual((await push('fourth')).shown,['count-fixture/third','count-fixture/fourth']);
  });
 } finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  report.passed = report.cases.filter(c => c.pass).length;
  report.failed = report.cases.length - report.passed;
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'notification-cache-report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
 }
 assert.equal(report.passed,4);
 assert.equal(report.failed,0);
 assert.deepEqual(report.errors,[]);
})().catch(err => { console.error(err); process.exitCode=1; });
