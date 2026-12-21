'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compare,expected}=require('../scripts/check-live-rules.cjs');
const prefix='projects/chuanchuanxiang-order/';
const record={name:prefix+'releases/cloud.firestore',rulesetName:prefix+'rulesets/example',updateTime:'2026-12-17T00:01:00Z'};
function fixture(content) {
 return [{...record},{name:record.rulesetName,source:{files:[{content}]}},{...record}];
}
for(const n of [149,150,151,'chat-151','chat-152'])test('readback checks the full published source, stable release and reviewed hash '+n,async()=>{
 const file=expected(n),queue=fixture(file);
 const result=await compare(n,async name=>{
  const item=queue.shift();
  assert.equal(name,item.name);
  return item;
 });
 assert.equal(queue.length,0);
 assert.equal(result.bytes,Buffer.byteLength(file));
 assert.equal(result.catalogue,n);
 assert.equal(file.includes('"other:25"'),n!==149);
 assert.equal(file.includes('"kr:68"'),n==='chat-152');
 assert.equal(file.includes('/shopAssets/orderAvatars'),typeof n==='string');
 assert.equal(file.includes('/messageReads/{key}'),typeof n==='string');
 assert.equal(file.includes('match /sharedCounts/{headId}/tracePages/{id}'),true);
 assert.equal(file.includes('match /members/{uid}'),true);
 for(const key of ['preOrders','preDrafts','preHeads'])assert.ok(file.includes('match /'+key+'/'));
});
test('readback fails closed for different source, extra file, wrong project or a racing release',async()=>{
 const file=expected('chat-152');
 for(const change of [
  q=>{q[1].source.files[0].content+=' ';},
  q=>{q[1].source.files[0].content=expected(149);},
  q=>{q[1].source.files[0].content=expected('chat-151');},
  q=>{q[1].source.files[0].content=expected(152);},
  q=>{q[1].source.files.push({content:''});},
  q=>{q[0].rulesetName='projects/other/rulesets/example';},
  q=>{q[1].name=prefix+'rulesets/other';},
  q=>{q[2].rulesetName=prefix+'rulesets/next';},
  q=>{q[2].updateTime='2026-12-17T00:02:00Z';}
 ]){
  const queue=fixture(file);change(queue);
  await assert.rejects(compare('chat-152',async()=>queue.shift()),/Unexpected|differ|changed/);
 }
});
