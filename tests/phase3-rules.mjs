// Local-only contract tests. Both the order and the rules are exercised by Firestore.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDocFromServer,updateDoc,deleteDoc,getDocs,collection,serverTimestamp,Timestamp} from 'firebase/firestore';
import {emulatorAddress} from './emulator-address.mjs';
import {sharedCountStore} from '../cloud/shared-count.js';
import {store} from '../cloud/store.js';
import Core from '../count-core.js';
import Trace from '../redesign-preview/trace.cjs';
import Cloud from '../cloud/core.cjs';
import Recovery from '../redesign-preview/recovery.cjs';
import phase3 from '../scripts/phase3-rules.cjs';
import catalogues from '../scripts/generate-rules.cjs';
import {verify} from '../notifications/verified.mjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):[0-9]+$/);
const projectId='demo-ccx-phase3';
const source=JSON.parse(readFileSync('current-order.json','utf8'));
const profile=process.argv[2]||'candidate';
assert(['candidate','proof','clock'].includes(profile));
const strict=profile==='proof',clock=profile==='clock';
const candidate=readFileSync(phase3.candidate,'utf8');
assert.equal(candidate,phase3.generate());
assert(!candidate.includes('testClock')&&!candidate.includes('countChecks/'));
let rules=strict?phase3.generate({proof:true}):candidate;
// Only this in-memory test copy has a controlled clock. Never persist this profile.
if(clock)rules=rules.replace('let local=request.time+', 'let local=get(/databases/$(database)/documents/testClock/time).data.now+');
if(clock)assert.notEqual(rules,candidate);
process.env.GCLOUD_PROJECT=projectId;
const env=await initializeTestEnvironment({projectId,firestore:{...emulatorAddress,rules}});
const profiles=[['alpha','甲','owner'],['bravo','乙','editor'],['charlie','丙','owner']];
const root='sharedCounts/current';
const seed=(path,value)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),value));
const member=(i,active=true)=>seed('members/'+profiles[i][0],{name:profiles[i][1],role:profiles[i][2],active});
const setClock=stamp=>seed('testClock/time',{now:Timestamp.fromMillis(Date.parse(stamp+'+09:00'))});
const date=offset=>new Date(Date.now()+32400000+offset*86400000).toISOString().slice(0,10);
const blank=(day,tag=crypto.randomUUID(),catalogue=source)=>{
 const d=Core.create(catalogue,day,'count-'+tag);d.scope=['kr'];d.seen={};d.ackWrong={};return d;
};
function reviewed(head){
 const d=Core.clone(head.draft);
 for(const p of d.catalog)if(Core.inScope(d,p)){
  if(p.id==='kr:4')Core.edit(d,p.id,'quantity','2');
  Core.finish(d,p.id,p.id!=='kr:4');d.seen[p.id]=true;
 }
 d.status='reviewed';d.reviewedAt=new Date().toISOString();return d;
}
const uuid=()=>crypto.randomUUID();
let refusals=0,approvals=0;
async function denied(op){
 await assert.rejects(op,e=>e.code==='permission-denied'&&!/maximum of 1000|too many (?:calls|expressions)/i.test(e.message));
 refusals++;
}
let validator,admin;
try{
 await env.clearFirestore();
 if(strict){
  const require=createRequire(new URL('../validator/index.cjs',import.meta.url));
  validator=require('./dist/index.cjs').validateCount;
  admin=require('firebase-admin/firestore').getFirestore();
 }
 for(let i=0;i<3;i++)await member(i);
 const peers=profiles.map(([id,name])=>{
  const db=env.authenticatedContext(id).firestore();
  const approve=async data=>{
   verify(data); // Same recalculation as the current request handler, offline.
   if(strict)await validator.run({auth:{uid:id},data});
   approvals++;
  };
  const connect=check=>sharedCountStore(db,id,name,Core,source,false,check);
  return {id,name,db,connect,approve,client:connect(approve),api:store(db,id,'orders',name)};
 });
 const [a,b,c]=peers;
 const raw=async(path,db=a.db)=>(await getDocFromServer(doc(db,path))).data();
 const edit=(head,who,amount=2000,quantity='3',key=uuid())=>who.client.amend(head.orderId,[{id:'kr:4',base:{amount,unit:head.draft.items['kr:4'].unit},quantity,unit:head.draft.items['kr:4'].unit}],key);
 const keep=async (task,head)=>{
  const prior=await raw(root),path='orders/'+head.orderId,order=await raw(path);
  await denied(task());
  assert.deepEqual(await raw(root),prior);assert.deepEqual(await raw(path),order);
 };
 if(clock){
  await setClock('2026-12-31T23:59:00');
  let head=await a.client.start(blank('2026-12-31'));
  await setClock('2027-01-01T02:59:59.999');
  head=await b.client.finalize(head,reviewed(head));
  head=await edit(head,c);head=await c.client.reopen(head);
  head=await a.client.finalize(head,reviewed(head));
  for(const time of ['03:00:00','08:00:00']){
   await setClock('2027-01-01T'+time);
   await keep(()=>a.client.reopen(head),head);
   await keep(()=>edit(head,b),head);
   await keep(()=>c.client.newBlank(blank('2026-12-31'),head),head);
  }
  assert.equal((await a.api.history(head.orderId)).length,4);
  head=await a.client.newBlank(blank('2027-01-01'),head);
  await setClock('2027-01-02T03:00:00');
  await keep(()=>b.client.finalize(head,reviewed(head)),head);
  const saved=Core.clone(head.draft);Core.edit(saved,'kr:4','quantity','9');
  head=await a.client.save(head,saved);
  await setClock('2027-02-28T15:00:00');
  const invalid=blank('2027-02-29');
  await keep(()=>setDoc(doc(b.db,root),{schema:'ccx-shared-1',stage:'draft',localId:invalid.id,orderId:invalid.id,
   date:invalid.date,body:JSON.stringify(invalid),updatedAt:serverTimestamp(),updatedBy:b.id,updatedByName:b.name,
   mutationId:uuid(),revision:head.revision+1}),head);
  await setClock('2028-02-28T23:59:59');
  head=await a.client.newBlank(blank('2028-02-29'),head);
  await keep(()=>c.client.finalize(head,reviewed(head)),head);
  await setClock('2028-02-29T00:00:00');
  head=await c.client.finalize(head,reviewed(head));
  await setClock('2028-03-01T02:59:59.999');
  head=await a.client.reopen(head);
  await setClock('2028-03-01T03:00:00');
  await keep(()=>b.client.finalize(head,reviewed(head)),head);
  console.log('PASS 02:59:59.999, 03:00, 08:00, expiry of a draft, New Year, future, leap day');
 }else{
  let head=await a.client.start(blank(date(0)));
  if(strict){
   const submit=client=>client.finalize(head,reviewed(head));
   await keep(()=>submit(a.connect(null)),head);
   await denied(setDoc(doc(a.db,'countChecks/'+a.id),{stage:'finalized'}));
   for(const [key,value] of Object.entries({body:'{}',units:{},quantities:'0',expires:new Date(0),revision:0,mutationId:'other-approval',date:date(-1),localId:'count-other',stage:'draft'})){
    const changed=a.connect(async data=>{await a.approve(data);await admin.doc('countChecks/'+a.id).update({[key]:value});});
    await keep(()=>submit(changed),head);
   }
   await keep(()=>submit(b.connect(a.approve)),head);
   console.log('PASS proof is tied to member, expiry, stage, order, date, revision, mutation, body, quantities, units');
  }
  for(const p of peers){
   const {client,api,db,id,name}=p;
   const first=await client.finalize(head,reviewed(head));
   if(strict){
    const expired={...p,client:p.connect(null)};
    await keep(()=>edit(first,expired),first);
    assert.equal((await api.history(first.orderId)).length,1);
   }
   const key=uuid(),changed=await edit(first,p,2000,'3',key);
   const same=await edit(first,p,2000,'3',key);assert.equal(same.revision,changed.revision);
   if(!strict){
    const reports=await api.statistics(first.date,first.date);
    const confirmed=reports.filter(o=>o.id===first.orderId);
    assert.equal(confirmed.length,1);assert.equal(confirmed[0].quantities['kr:4'],3000);
    assert.equal(confirmed[0].orderStage,'finalized');
    await assert.rejects(api.statistics('2026-12-13','2027-01-13'));
   }
   const path='orders/'+first.orderId,revision=path+'/revisions/'+key;
   const o=await raw(path,db);assert.equal(o.updatedBy,id);assert.equal(o.updatedByName,name);
   assert.deepEqual(await raw(revision),o);
   await denied(updateDoc(doc(db,revision),{revision:99}));
   await denied(deleteDoc(doc(db,revision)));await denied(deleteDoc(doc(db,path)));
   head=await client.reopen(changed);
   if(!strict)assert(!(await api.statistics(first.date,first.date)).some(o=>o.id===first.orderId));
   head=await client.finalize(head,reviewed(head));
   assert.equal((await api.history(head.orderId)).length,4);
   const old=await api.read(head.orderId);
   head=await client.newBlank(blank(date(0)),head);
   await denied(api.finalize(old.id,old,uuid(),'pending'));
   assert.deepEqual(await api.read(old.id),old);
   assert.equal((await api.history(old.id)).length,4);
  }
  console.log('PASS three actors, final, retry, amend, reopen, re-final, immutable history and revisions');
  if(!strict){
   // A former team member loses fresh server access; the other two can carry on.
   const off=env.unauthenticatedContext().firestore();
   const viewer=env.authenticatedContext('observer').firestore();
   await seed('members/observer',{active:true,name:'丁',role:'viewer'});
   for(const p of peers){
    await seed('liveCountDrafts/'+p.id,{body:'private-'+p.id});
    if(profiles.find(x=>x[0]===p.id)[2]==='editor')await denied(raw('liveCountDrafts/'+p.id,p.db));
    else assert.equal((await raw('liveCountDrafts/'+p.id,p.db)).body,'private-'+p.id);
    for(const q of peers)if(q!==p)await denied(raw('liveCountDrafts/'+p.id,q.db));
    await denied(getDocs(collection(p.db,'members')));
    await denied(updateDoc(doc(p.db,'members',p.id),{name:'changed'}));
   }
   await member(1,false);
   for(const db of [off,viewer,b.db]){
    await denied(raw(root,db));await denied(getDocs(collection(db,'orders')));
    await denied(raw('liveCountDrafts/alpha',db));
   }
   const next=Core.clone(head.draft);Core.edit(next,'kr:4','quantity','7');
   await keep(()=>b.client.save(head,next),head);
   head=await c.client.save(head,next);assert.equal(head.updatedBy,c.id);
   await member(1);assert.equal((await b.client.read()).revision,head.revision);
   const tooLong='名'.repeat(21);
   await seed('members/invalid',{active:true,name:tooLong,role:'editor'});
   const bad=sharedCountStore(env.authenticatedContext('invalid').firestore(),'invalid',tooLong,Core,source);
   await keep(()=>bad.newBlank(blank(date(0)),head),head);
   await keep(()=>sharedCountStore(b.db,b.id,a.name,Core,source).newBlank(blank(date(0)),head),head);
   console.log('PASS member visibility, private drafts, disabled account, re-enable, name identity and length');

   for(const offset of [-2,8,365])await keep(()=>a.client.newBlank(blank(date(offset)),head),head);
   const old=head;
   head=await c.client.newBlank(blank(date(7)),head);
   await keep(()=>b.client.finalize(head,reviewed(head)),head);
   const changedDate=Core.clone(head.draft);changedDate.date=date(0);
   await keep(()=>a.client.save(head,changedDate),head);
   const path=root+'/archives/'+old.orderId;
   const backup=await raw(path);assert.equal(JSON.parse(backup.body).items['kr:4'].quantity,'7');
   await denied(updateDoc(doc(b.db,path),{date:date(-1)}));await denied(deleteDoc(doc(b.db,path)));
   head=await c.client.newBlank(blank(date(0)),head);
   await keep(()=>a.api.create('count-detached',Cloud.submission(reviewed(head),Core,source),uuid()),head);
   assert.equal(await raw('orders/count-detached'),undefined);
   console.log('PASS bounded date, current-only creation, backup on replacement, old draft immutable');

   // Real submission path with a wrong fixed unit must abort atomically even in
   // the compatibility profile. Neither order nor matching revision can survive.
   const wrong=reviewed(head);wrong.items['kr:4'].unit='wrong';
   await keep(()=>a.connect(null).finalize(head,wrong),head);
   assert.equal((await a.api.history(head.orderId)).length,0);
   const choices=blank(date(0));choices.scope=['kr','cn','other','drinks'];
   head=await b.client.newBlank(choices,head);
   const all=Core.clone(head.draft);
   for(const p of all.catalog){
    if(p.id==='cn:45')Core.edit(all,p.id,'unit','봉');
    if(p.id==='other:11')Core.edit(all,p.id,'unit','세트');
    Core.finish(all,p.id,true);all.seen[p.id]=true;
   }
   head=await c.client.save(head,all);
   all.status='reviewed';all.reviewedAt=new Date().toISOString();
   head=await c.client.finalize(head,all);
   head=await b.client.amend(head.orderId,[
    {id:'cn:45',base:{amount:0,unit:'봉'},quantity:'1',unit:'박스'},
    {id:'other:11',base:{amount:0,unit:'세트'},quantity:'2',unit:'몸통만'}
   ],uuid());
   const updated=await a.api.read(head.orderId);
   assert.equal(updated.units['cn:45'],'박스');assert.equal(updated.units['other:11'],'몸통만');
   console.log('PASS fixed unit validation and both permitted unit changes');

   // Fill the live segment to its boundary. The next confirmation must also
   // seal the segment and commit the matching revision in the same transaction.
   head=await b.client.newBlank(blank(date(0)),head);
   let count=0;
   for(let i=1;count<800;i++){
    const d=Core.clone(head.draft);
    for(const p of d.catalog)if(count<800&&Core.inScope(d,p)){
     Core.edit(d,p.id,'quantity',String(i));d.seen[p.id]=true;count++;
    }
    head=await a.client.save(head,d);
   }
   assert.equal(Trace.events(head.draft).length,800);
   const key=head.mutationId,done=Core.clone(head.draft);
   for(const p of done.catalog)if(Core.inScope(done,p))Core.finish(done,p.id,false);
   done.status='reviewed';done.reviewedAt=new Date().toISOString();
   head=await b.client.finalize(head,done);
   assert.equal(head.draft.trace.previous,key);
   const full=await Trace.expand(head.draft,a.client.readTracePage);
   assert.equal(Trace.events(full).length,801);
   const page=doc(c.db,root+'/tracePages/'+key);
   await denied(deleteDoc(page));await denied(updateDoc(page,{revision:7}));
   assert.equal((await a.api.history(head.orderId)).length,1);
   console.log('PASS atomic linked revision and trace rollover at event 801');

   for(const rows of catalogues.versions){
    const size=rows.length;
    head=await a.client.newBlank(blank(date(0),'cat-'+size,{...source,products:rows}),head);
    head=await b.client.finalize(head,reviewed(head));assert.equal(head.draft.catalog.length,size);
    assert.equal(Object.keys((await c.api.read(head.orderId)).units).length,size);
    head=await edit(head,c);
    const prior=await a.api.read(head.orderId);
    const draft=Recovery.fromOrder(prior,source).draft;
    assert.equal(draft.catalog.length,size);assert.equal(draft.items['kr:4'].quantity,'3');
    const restored=Recovery.restore(JSON.stringify({draft}),source,'count-restored-'+size);
    const origin=head.orderId;
    head=await a.client.newBlank(restored,head);
    assert.equal(head.localId,restored.id);assert.equal(head.draft.catalog.length,size);
    assert.equal(head.draft.items['kr:4'].quantity,'3');assert.equal(head.draft.status,'draft');
    assert.equal(head.draft.deferred['kr:4'],true);assert.deepEqual(await a.api.read(origin),prior);
    assert.equal((await a.api.history(origin)).length,2);
    console.log('PASS catalogue recovery',size);
   }
   // Read-only history copied exactly. Seed an old record offline as a prior release would have left it.
   const legacy=blank('2026-12-12','historical'),d=reviewed({draft:legacy});
   const payload=Cloud.submission(d,Core,source),when=Timestamp.fromMillis(Date.parse('2026-12-12T11:00:00Z'));
   const sealed={...payload,orderStage:'finalized',revision:1,mutationId:uuid(),createdBy:a.id,updatedBy:a.id,createdAt:when,updatedAt:when,updatedByName:a.name,
    quantities:Object.keys(payload.quantities).sort().map(id=>payload.quantities[id]).join(',')};
   const oldPath='orders/'+d.id,dest='preOrders/'+d.id;
   await seed(oldPath,sealed);await seed(oldPath+'/revisions/'+sealed.mutationId,sealed);
   assert.equal((await b.api.sealHistory()).created,2);
   assert.equal((await a.api.sealHistory()).created,0);
   assert.deepEqual(await raw(dest),sealed);assert.deepEqual(await raw(dest+'/revisions/'+sealed.mutationId),sealed);
   await denied(updateDoc(doc(c.db,dest),{revision:2}));await denied(deleteDoc(doc(c.db,dest)));
   await denied(a.api.finalize(d.id,await a.api.read(d.id),uuid(),'pending'));
   assert.deepEqual(await raw(oldPath),sealed);
   const last=await raw(root);
   for(const change of [{localId:'count-mismatch'},{orderId:'count-mismatch'},{date:date(-5)},{stage:'finalized'},{body:'incomplete'}]){
    await seed(root,{...last,...change});
    await assert.rejects(b.client.read(),/请保留本机/);
    assert.deepEqual(await raw(root),{...last,...change});
   }
   await seed(root,last);
   assert.equal((await b.client.read()).revision,last.revision);
   console.log('PASS malformed or mismatched records stop on read, no attempted rewrite');
   console.log('PASS original and revision sealed, idempotent, historical data unchanged');
  }
 }
 console.log('PASS',profile,'expected denials',refusals,'local validator invocations',approvals);
}finally{await env.cleanup();if(admin)await admin.terminate();}
