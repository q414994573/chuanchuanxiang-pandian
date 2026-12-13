// Shared isolated Sunday/Monday data and server doubles for the VM and DOM tests.
module.exports = function twoDays(sunday='06',monday='07') {
globalThis.originalPhoneClock=phoneClock;
 // Historical fixtures exercise the two server sources with the device source unavailable.
 phoneClock=async()=>{throw Error('device clock unavailable in server fixture');};
 draft=order=peerBase=peerLatest=peerSavedBase=null;peerViewing=true;sample=false;demoRole=null;screen='count';peerFlight=null;peerRestoreFlight=null;
 cloudConflict=cloudPending=localSaveFailed=localConflict=localBlocked=false;lastLocalRaw=null;
 function example(day,n){
  const d=Core().create(source,'2026-12-'+day,'count-entry-'+day);d.scope=['drinks'];d.seen={};
  for(const p of d.catalog.filter(p=>Core().inScope(d,p))){if(p.id==='other:20')Core().edit(d,p.id,'quantity',String(n));Core().finish(d,p.id,p.id!=='other:20');d.seen[p.id]=true;}
  d.status='reviewed';const data=C.submission(d,Core(),source),mutationId='approved-'+day;
  return {head:{localId:d.id,orderId:d.id,stage:'finalized',date:d.date,revision:n,mutationId,draft:d},order:{...data,id:d.id,orderStage:'finalized',updatedByName:'测试',revision:1,mutationId}};
 }
 globalThis.bizDay='2026-12-'+sunday;globalThis.fetch=async()=>({ok:true,headers:{get:k=>k==='Date'?new Date(bizDay+'T03:00:00Z').toUTCString():'0'}});today=()=>bizDay;globalThis.sun=example(sunday,2);globalThis.mon=example(monday,5);globalThis.remote=sun;
 api={read:async(id)=>{apiReads.push(id);return C.clone([sun,mon].find(x=>x.order.id===id).order);},history:async()=>[]};
 globalThis.sharedCountStore=()=>({read:async()=>C.clone(remote.head),watch:cb=>{globalThis.arrival=cb;return ()=>{}},amend(){}});
};
