'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Time=require('../redesign-preview/display-time.cjs');
const {client}=require('./order-audit/fixture.cjs');
const iso='2026-12-12T15:07:59.999Z',ms=Date.parse(iso);
for(const [name,v] of Object.entries({
 iso,ms,offset:'2026-12-13T00:07:59+09:00',date:new Date(ms),
 server:{toMillis:()=>ms},snapshot:{toDate:()=>new Date(ms)},
 cached:{seconds:Math.floor(ms/1000),nanoseconds:999999999},
 precise:{seconds:Math.floor(ms/1000),nanoseconds:999999999,toMillis:()=>ms+1}
}))test('Seoul 24-hour minute for '+name,()=>{
 assert.equal(Time.show(v),'2026-12-13 00:07');
 assert.equal(Time.show(v,'2026-12-13'),'00:07');
 assert.equal(Time.show(v,'2026-12-12'),'12-13 00:07');
 assert.equal(Time.show(v,'2025-12-31'),'2026-12-13 00:07');
});
test('do not round up at midnight, 03:00 or the start of a new year',()=>{
 assert.equal(Time.show('2026-12-31T14:59:59.999Z'),'2026-12-31 23:59');
 assert.equal(Time.show('2026-12-31T15:00:00Z','2026-12-31'),'2027-01-01 00:00');
 assert.equal(Time.show('2026-12-12T17:59:59.999Z'),'2026-12-13 02:59');
 assert.equal(Time.show('2026-12-12T18:00:00Z'),'2026-12-13 03:00');
});
test('missing timestamps do not become midnight, the device clock or another event',()=>{
 for(const t of [null,undefined,0,'','2026-12-12','2026-12-12T12:34','2026-02-30T15:10:00Z',NaN,Infinity,1e19,new Date(NaN),{seconds:1,nanoseconds:-1},{toMillis(){throw Error()}}]){
  assert.equal(Time.show(t),'时间未记录');
  assert.equal(Time.update({date:'2026-12-12',updatedAt:t}),'时间未记录');
 }
 assert.equal(Time.update({date:'2026-12-12',createdAt:iso}),'12-13 00:07 创建');
});
test('current and historical records each use their own time',()=>{
 const {h}=client();
 h.run(`shopEpoch=sessionEpoch;order.date='2026-12-11';order.updatedAt='2026-12-11T13:29:18Z';
  peerLatest={...peerLatest,date:'2026-12-12',orderId:'other-id',updatedAt:'${iso}'};
  latestOrder={...order,id:'other-id',date:peerLatest.date,updatedAt:peerLatest.updatedAt};directoryRecords=[order,latestOrder];`);
 assert.match(h.run('pinnedStatusHtml()'),/历史订单 2026-12-11 · 22:29 更新.*当前共同单 2026-12-12.*12-13 00:07 更新/);
 assert.match(h.run('entryHtml()'),/12月12日（周六）.*12-13 00:07 更新/);
 assert.match(h.run('directoryHtml()'),/2026-12-11 · 22:29 更新.*2026-12-12 · 12-13 00:07 更新/);
 assert.match(h.run('latestText()'),/2026-12-12 · 12-13 00:07 更新/);
 assert.match(h.run('moreHtml()'),/当前打开的订单：2026-12-11 · 22:29 更新/);
});
test('local saves, backup, archives, diagnostics and saved item changes use the relevant time',()=>{
 const {h}=client();
 h.run(`draft.date='2026-12-12';draft.savedAt=${ms};cloudAt=${ms};
  peerArchiveDetail={draft,date:draft.date,updatedAt:'2026-12-12T12:15:28Z'};
  peerArchivePage={records:[{...peerArchiveDetail,id:'one',revision:3}]};`);
 assert.match(h.run('localOnlyHtml()'),/2026-12-12 · 12-13 00:07 保存/);
 assert.match(h.run('countSummary86(draft)'),/12-13 00:07 保存/);
 assert.equal(h.run('peerArchivesHtml()').split('21:15 更新').length,3);
 assert.match(h.run('toolsHealth()'),/最近同步 2026-12-13 00:07</);
 assert.match(h.run(`productEditHtml({name:'示例'},[{previousRevision:1,before:'不订',after:'1包',actor:'测试',label:'不订 → 1包',at:'${iso}',revision:2}])`),/12-13 00:07<\/time>/);
});
test('a late transaction reply cannot erase the server time or take it from a different save',()=>{
 const {h}=client();
 h.run(`peerLatest={...peerLatest,updatedAt:'${iso}'};globalThis.reply={...peerLatest,updatedAt:null}`);
 assert.equal(h.run('timedHead(reply).updatedAt'),iso);
 for(const diff of ["revision:20","localId:'old'","mutationId:'different'"])
  assert.equal(h.run('timedHead({...reply,'+diff+'}).updatedAt'),null);
 assert.equal(h.run('reply.updatedAt'),null);
});
test('notification detail shows the exact revision time, not the currently open order time',async()=>{
 const {h}=client();
 // The stored revision crosses midnight. Advance only this fixture clock
 // so the same revision can also be checked at its own expiry boundary.
 let now=ms+120000;
 h.ctx.Date=class extends Date{static now(){return now;}};
 const id=h.run(`order.date='2026-12-12';order.updatedAt=${ms}+60000;api.readRevision=async()=>({...order,updatedAt:'${iso}'});order.id+'/'+order.mutationId`);
 assert.match(await h.run('readNotifiedRevision('+JSON.stringify(id)+')'),/2026-12-12 · 定稿记录（只读） · 12-13 00:07 更新/);
 now=ms+8*3600000;
 await assert.rejects(h.run('readNotifiedRevision('+JSON.stringify(id)+')'),/已过期/);
});

test('version history preserves editors, changes, timestamps and restore controls',()=>{
 const original=Object.freeze({revision:1,updatedByName:'<甲>',quantities:{x:1000},units:{x:'包'},updatedAt:iso});
 const next={...original,revision:2,updatedByName:'乙',quantities:{x:3000},updatedAt:ms+60000};
 for(const allowed of [true,false]){
  const html=Time.historyHtml([{id:'x',name:'样品'}],[next,original],allowed);
  assert.match(html,/版本 2 · 乙 · 2026-12-13 00:08/);
  assert.match(html,/版本 1 · &lt;甲&gt; · 2026-12-13 00:07/);
  assert.match(html,/1包 → 3包/);
  assert.equal(html.includes('data-cloud="restore"'),allowed);
  assert.doesNotMatch(html,/\d\d:\d\d:\d\d/);
 }
 assert.equal(original.updatedAt,iso);
});

test('missing revisions cannot be presented as one edit or break restoration of accessible versions',()=>{
 const v=n=>({revision:n,updatedByName:'甲',quantities:{x:n*1000},units:{x:'包'}});
 const html=Time.historyHtml([{id:'x',name:'测试'}],[v(4),v(3),v(1)],true);
 assert.match(html,/3包 → 4包/);
 assert.match(html,/版本不完整/);
 assert.doesNotMatch(html,/1包 → 3包/);
 assert.equal(html.match(/data-cloud="restore"/g).length,3);
});
