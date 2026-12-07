const {test}=require('node:test'),a=require('node:assert/strict'),core=require('../count-core.js'),flow=require('../redesign-preview/count-flow.cjs'),cloud=require('../cloud/core.cjs'),restore=require('../redesign-preview/recovery.cjs'),src=require('../current-order.json');
const cats=['kr','cn','other','drinks'];
for(let mask=1;mask<16;mask++)test('v84 scope '+mask+' includes exactly chosen categories through finalization and backup restoration',()=>{
 const d=core.create(src,'2026-12-07','count-scope');d.scope=cats.filter((_,i)=>mask&(1<<i));const rows=d.catalog.filter(p=>core.inScope(d,p));a.equal(rows.length,[51,76,15,5].reduce((n,v,i)=>n+((mask&(1<<i))?v:0),0));
 const outside=d.catalog.find(p=>!core.inScope(d,p));if(outside){core.edit(d,outside.id,'quantity','3');a.equal(core.validate(d,src),false);core.edit(d,outside.id,'quantity','');}
 a.equal(core.validate(d,src),true);for(const p of rows){a.equal(flow.progressSeen(d,p.id),false);if(p===rows[0])core.edit(d,p.id,'quantity','1.05');core.finish(d,p.id,p!==rows[0]);a.equal(flow.progressSeen(d,p.id),true);}
 d.status='reviewed';const order=cloud.submission(d,core,src);a.equal(order.quantities[rows[0].id],1050);a.equal(Object.values(order.quantities).filter(x=>x>0).length,1);
 const recovered=restore.restore(JSON.stringify({draft:d}),src,'count-restored');a.deepEqual(recovered.scope,d.scope);a.equal(flow.progressSeen(recovered,rows[0].id),false);
});
