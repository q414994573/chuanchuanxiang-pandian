'use strict';
const Core=require('../count-core.js'),Cloud=require('../cloud/core.cjs');
const Recovery=require('../redesign-preview/recovery.cjs'),source=require('../current-order.json');
// Only the server derives the allowed order fields; never trust client totals.
function check({body,stage,localId,revision,mutationId,date}){
 if(typeof body!=='string'||new TextEncoder().encode(body).length>400000||!['draft','finalized'].includes(stage)||
    !Number.isSafeInteger(revision)||revision<1||typeof mutationId!=='string'||!/^[a-zA-Z0-9-]{10,80}$/.test(mutationId))throw Error('版本信息错误');
 const d=Recovery.validate(JSON.parse(body),source);
 if(d.id!==localId||d.date!==date||d.status!==(stage==='draft'?'draft':'reviewed'))throw Error('正文与订单头不一致');
 const proof={body,stage,localId,revision,mutationId,date};
 if(stage==='finalized'){
  const {quantities,units}=Cloud.submission(d,Core,source);
  proof.quantities=Object.keys(quantities).sort().map(id=>quantities[id]).join(',');
  proof.units=units;
 }
 return proof;
}
module.exports={check};
