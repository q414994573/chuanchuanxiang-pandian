'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../redesign-preview/order-thread.cjs');
const {client,source}=require('./order-audit/fixture.cjs');
const id='count-reading',pid='cn:9',base=Date.parse('2026-12-20T20:37:00+09:00');
const snapshot=JSON.stringify({catalog:[source.products.find(p=>p.id===pid)]});
const names={wei:'大伟',boss:'老板娘',yu:'于姐'};
function history(authors=['wei','wei','boss','wei']){
 return authors.map((who,i)=>({id,snapshot,date:'2026-12-20',orderStage:'finalized',revision:i+1,mutationId:'m'+(i+1),
  updatedBy:who,updatedByName:names[who],updatedAt:new Date(base+i*60000).toISOString(),
  quantities:{[pid]:[8000,5000,3000,5000][i]},units:{[pid]:'箱'}})).reverse();
}
function attach(t,options={},versions=history()){
 const thread=create({win:{},doc:{},valid:()=>true,canRead:()=>true,now:()=>base+3600000,...options});
 t.after(()=>thread.reset());
 assert.ok(thread.sync({id,key:id,uid:'yu',order:versions[0],versions,api:options.api,cats:new Set(['cn'])}));
 return thread;
}
test('the headline follows unread revisions, not the author of the newest order',t=>{
 const thread=attach(t);
 assert.match(thread.banner(),/当前第 4 版 · 3 次修改 · 1 样有变化/);
 assert.match(thread.banner(),/class="thread-unread">4</);
 thread.see('m4',pid);
 assert.match(thread.banner(),/当前第 4 版 · 还有 2 次修改未读/);
 thread.see('m2',pid);
 assert.match(thread.banner(),/第 3 版 · 老板娘 · 1 样变动未读/);
 assert.doesNotMatch(thread.banner(),/第 4 版/);
 thread.see('m3',pid);
 const firstOnly=thread.banner();
 assert.match(firstOnly,/第 1 版 · 大伟确认整单 · 未读/);
 assert.equal(firstOnly.match(/data-act="order-thread"/g).length,1);
 assert.doesNotMatch(firstOnly,/data-read-message|次修改/,'a past initial message still needs its actual content');
 thread.see('m1','whole');
 assert.match(thread.banner(),/当前第 4 版 · 已定稿/);
 assert.match(thread.banner(),/thread-unread" hidden>0</);
});
test('a self edit returning to an earlier amount cannot put an older read tag back on the order row',t=>{
 const thread=attach(t,{},history(['yu','wei','boss','yu']));
 thread.see('m3',pid);
 assert.match(thread.banner(),/第 2 版 · 大伟 · 1 样变动未读/);
 assert.equal(thread.row(thread.listChanges()[0]),'');
 assert.deepEqual(thread.unread().map(m=>m.id),['m2']);
});
test('an expired first save leaves the live amendment independent of the order badge',t=>{
 let time=base+8*3600000-1;
 const thread=attach(t,{now:()=>time},history(['wei','boss']));
 assert.match(thread.banner(),/thread-unread">2</);
 time++;
 assert.match(thread.banner(),/第 2 版 · 老板娘提交 · 1 样有变化/);
 assert.match(thread.banner(),/thread-unread">1</);
 assert.deepEqual(thread.unread().map(m=>m.id),['m2']);
});
test('an exception accessing localStorage itself leaves the actual order renderer and in-session receipts usable',()=>{
 const {h}=client('editor');
 h.ctx.versions=history(['wei','boss']);
 h.run(`orderThread.reset();releaseLocked=false;history=versions;order=history[0];
  peerLatest={...peerLatest,orderId:order.id,mutationId:order.mutationId};
  clockAnchor={epoch:sessionEpoch,source:'server',ms:Date.parse('2026-12-20T21:00:00+09:00'),tick:clockTick(),wall:Date.now(),slack:0};
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('SecurityError')}})`);
 assert.match(h.run('yellowBanner()'),/第 2 版 · 老板娘提交/);
 assert.equal(h.run("orderThread.see('m2','cn:9')"),true);
 assert.match(h.run('yellowBanner()'),/第 1 版 · 大伟确认整单 · 未读/);
});
function screen(t){
 const events={},state={time:0},sent=[];
 const rect=(top,width)=>({top,bottom:top+20,left:20,right:20+width,width,height:20});
 const name={getClientRects:()=>[rect(100,120),rect(120,50)],contains:node=>node===name,closest:()=>null};
 const row={dataset:{id:pid},firstElementChild:{querySelector:q=>q==='b'?name:null}};
 const delta={dataset:{readMessage:'m2',readPart:pid},classList:{contains:c=>c==='thread-delta'},
  closest:q=>q==='.order'?row:null,getBoundingClientRect:()=>rect(160,290),contains:node=>node===delta};
 const listen=(k,fn)=>{events[k]=fn;};
 const win={addEventListener:listen,innerWidth:360,innerHeight:880,performance:{now:()=>state.time},
  requestAnimationFrame:f=>{state.frame=f;return 1;}};
 const doc={addEventListener:listen,body:{appendChild(){}},visibilityState:'visible',hasFocus:()=>true,
  querySelector:q=>state.modal&&q.startsWith('dialog[')?{}:null,querySelectorAll:q=>q==='[data-read-message]'?[delta]:[],
  elementFromPoint(x,y){
   if(y<state.sticky||state.actorCovered&&x<50&&y>=160)return null;
   return y>=160?delta:name;
  }};
 const thread=attach(t,{win,doc,api:{markRead:(order,mid)=>sent.push([order,mid])}},history(['yu','wei']));
 function tick(ms){state.time+=ms;thread.scanSoon();state.frame();}
 return {thread,state,events,doc,tick,sent};
}
test('every line of a wrapped name and the visible actor and delta need one continuous 1500 ms interval',async t=>{
 const {thread,state,tick,sent}=screen(t);
 state.sticky=119;tick(0);tick(1600); // The top line is covered by the pinned categories.
 assert.equal(thread.unread().length,1);
 state.sticky=80;tick(1);tick(1499);
 state.actorCovered=true;tick(1);tick(1600);
 assert.equal(thread.unread().length,1);
 state.actorCovered=false;tick(1);tick(1499);
 assert.equal(thread.unread().length,1);
 tick(1);tick(2000);
 await Promise.resolve();
 assert.deepEqual(sent,[[id,'m2']]);
});
test('focus loss, a hidden tab and a modal each discard an unfinished order exposure',t=>{
 const {thread,state,events,doc,tick}=screen(t);
 tick(0);tick(1400);events.blur();tick(2000);events.focus();tick(1);tick(1400);
 doc.hidden=true;doc.visibilityState='hidden';events.visibilitychange();tick(2000);
 doc.hidden=false;doc.visibilityState='visible';events.visibilitychange();tick(1);tick(1400);
 state.modal=true;tick(200);state.modal=false;tick(1);tick(1499);
 assert.equal(thread.unread().length,1);
 tick(1);assert.equal(thread.unread().length,0);
});
