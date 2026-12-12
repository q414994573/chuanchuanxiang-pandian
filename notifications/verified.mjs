import validator from '../validator/check.cjs';
const equalMap=(a,b)=>b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
export function verify(data){
 const proof=validator.check(data);
 if(data.stage!=='finalized'||data.snapshot!==proof.body||data.quantities!==proof.quantities||!equalMap(proof.units,data.units))throw Error('order-mismatch');
 return proof;
}
export async function validateRequest(req,reply){
 if(Number(req.headers.get('content-length'))>2500000)return reply(413);
 try{
  const data=await req.json();
  const proof=verify(data);
  return reply(200,{ok:true,mutationId:proof.mutationId,revision:proof.revision});
 }catch{return reply(422,{ok:false});}
}
const schema='CREATE TABLE IF NOT EXISTS verified_counts (revision INTEGER PRIMARY KEY, saved INTEGER NOT NULL, payload TEXT NOT NULL)';
const decode=fields=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.mapValue?decode(v.mapValue.fields||{}):v.integerValue!=null?Number(v.integerValue):v.stringValue??v.timestampValue]));
export async function archive(db,read){
 await db.prepare(schema).run();
 const h=decode(await read('sharedCounts/current'));
 const last=await db.prepare('SELECT MAX(revision) AS rev FROM verified_counts').first();
 if(last?.rev>=h.revision)return;
 if(!/^count-[a-zA-Z0-9-]{1,80}$/.test(h.localId)||h.orderId!==h.localId)throw Error('unexpected-order');
 let snapshot;
 if(h.stage==='finalized'){
  const o=decode(await read('orders/'+h.localId));
  if(o.mutationId!==h.mutationId||o.date!==h.date||o.orderStage!==h.stage)throw Error('order-advanced');
  verify({...h,snapshot:o.snapshot,units:o.units,quantities:o.quantities});
  snapshot=o;
 }else validator.check(h);
 const payload=JSON.stringify({head:h,order:snapshot});
 await db.batch([
  db.prepare('INSERT OR IGNORE INTO verified_counts(revision,saved,payload) VALUES(?,?,?)').bind(h.revision,Date.now(),payload),
  db.prepare('DELETE FROM verified_counts WHERE revision NOT IN (SELECT revision FROM verified_counts ORDER BY revision DESC LIMIT 3)')
 ]);
}
export async function backupStatus(db){
 try{
  const r=await db.prepare('SELECT MAX(saved) AS saved FROM verified_counts').first();
  return !!r?.saved;
 }catch{return false;}
}
