import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {doc,setDoc,getDoc,getDocs,updateDoc,deleteDoc,writeBatch,serverTimestamp,collection,runTransaction,Timestamp} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {onLog} from 'firebase/app';
import {store} from '../cloud/store.js';
import Backup from '../redesign-preview/draft-backup.cjs';
let budgetWarnings=0;
onLog(({message})=>{if(message.includes('maximum of 1000 expressions'))budgetWarnings++;});
const env=await initializeTestEnvironment({projectId:'demo-ccx-collaboration',firestore:{rules:readFileSync('firestore.rules','utf8'),...emulatorAddress}});
try{
await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'members','chef'),{role:'owner',active:true,name:'大伟',account:'dawei'});await setDoc(doc(c.firestore(),'members','boss'),{role:'editor',active:true,name:'老板娘',account:'laobanniang'});await setDoc(doc(c.firestore(),'members','paused'),{role:'editor',active:false,name:'停用'});});
const chef=env.authenticatedContext('chef').firestore(),boss=env.authenticatedContext('boss').firestore(),stranger=env.authenticatedContext('stranger').firestore(),anon=env.unauthenticatedContext().firestore(),paused=env.authenticatedContext('paused').firestore();
const a=store(chef,'chef','sandboxOrders','大伟'),b=store(boss,'boss','sandboxOrders','老板娘');
const p={schema:'ccx-cloud-1',date:'2026-10-19',snapshot:JSON.stringify({test:true,stock:['','0','3']}),quantities:{'test:a':5000,'test:b':0,'test:c':1000},units:{'test:a':'袋','test:b':'包','test:c':'个'}};
const v1=await a.create('test-order',p,'mutation-create-001');assert.equal(v1.revision,1);
const repeated=await a.create('test-order',p,'mutation-repeat-001');assert.equal(repeated.revision,1);
const v2=await b.save('test-order',v1,{...v1.quantities,'test:a':3000},'mutation-boss-001');assert.equal(v2.quantities['test:a'],3000);assert.equal(v2.updatedByName,'老板娘');assert.equal((await a.read('test-order')).snapshot,p.snapshot);await b.create('editor-can-create',p,'mutation-editor-create');await assert.rejects(store(chef,'chef','sandboxOrders','老板娘').save('test-order',v2,v2.quantities,'mutation-spoof-name'),e=>e.code==='permission-denied');
await assert.rejects(a.save('test-order',v1,{...v1.quantities,'test:b':1000},'mutation-stale-001'),/较新版本/);
await assertFails(getDoc(doc(anon,'sandboxOrders','test-order')));await assertFails(getDocs(collection(anon,'sandboxOrders')));await assertFails(getDoc(doc(stranger,'sandboxOrders','test-order')));await assertFails(getDoc(doc(paused,'sandboxOrders','test-order')));
await assertFails(setDoc(doc(stranger,'members','stranger'),{active:true,role:'owner',name:'陌生人'}));
await assertFails(setDoc(doc(chef,'members','extra'),{active:true,role:'editor',name:'老板娘'}));
await assertFails(updateDoc(doc(boss,'members','boss'),{role:'owner'}));
await assertFails(updateDoc(doc(boss,'sandboxOrders','test-order'),{snapshot:'changed'}));
await assertFails(updateDoc(doc(boss,'sandboxOrders','test-order'),{quantities:'9000,0,1000',revision:3,updatedBy:'boss',updatedAt:serverTimestamp(),mutationId:'mutation-no-audit'}));
await assertFails(deleteDoc(doc(chef,'sandboxOrders','test-order')));
await assertFails(updateDoc(doc(chef,'sandboxOrders','test-order','revisions','mutation-create-001'),{snapshot:'changed'}));
assert.equal((await a.history('test-order')).length,2);
await env.withSecurityRulesDisabled(async context=>{
 const db=context.firestore(),batch=writeBatch(db);
 for(let revision=1;revision<=55;revision++)batch.set(doc(db,'sandboxOrders','long-history','revisions','v'+revision),
  {...p,revision,quantities:'5000,0,1000',orderStage:'finalized'});
 await batch.commit();
});
assert.deepEqual((await b.history('long-history',53)).map(row=>row.revision),Array.from({length:53},(_,i)=>53-i));
assert.equal((await a.history('long-history')).length,50);
console.log('PASS product history retains early revisions and excludes later saves');
const race=await Promise.allSettled([a.save('test-order',v2,{...v2.quantities,'test:a':4000},'mutation-race-chef'),b.save('test-order',v2,{...v2.quantities,'test:a':6000},'mutation-race-boss')]);assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
console.log('PASS simulated three-product chain, reread, duplicate, audit, permissions and simultaneous conflict');
const stockStart=await a.create('test-inventory',p,'inventory-create-001');
const stockBoss=await b.save(stockStart.id,stockStart,stockStart.quantities,'inventory-boss-001',{stockEdits:{'test:a':'0'}});
assert.equal(stockBoss.stockEdits['test:a'],'0');assert.deepEqual(stockBoss.quantities,stockStart.quantities);
const stockChef=await a.save(stockBoss.id,stockBoss,stockBoss.quantities,'inventory-chef-001',{stockEdits:{'test:a':''}});
assert.equal((await b.read(stockChef.id)).stockEdits['test:a'],'');
await assert.rejects(b.save(stockBoss.id,stockBoss,stockBoss.quantities,'inventory-stale-001',{stockEdits:{'test:a':'2'}}),/较新版本/);
for(const edits of [{'invalid':'1'},{'test:a':'-1'},{'test:a':2},{'test:a':'1.2345'}])await assert.rejects(b.save(stockChef.id,stockChef,stockChef.quantities,'inventory-bad-0001',{stockEdits:edits}));
await assert.rejects(b.save(stockChef.id,stockChef,stockChef.quantities,'inventory-forge-01',{snapshot:'forged'}),e=>e.code==='permission-denied');
const stockFinal=await b.finalize(stockChef.id,stockChef,'inventory-final-01');
await assert.rejects(b.save(stockFinal.id,stockFinal,stockFinal.quantities,'inventory-locked-1',{stockEdits:{'test:a':'9'}}),e=>e.code==='permission-denied');
console.log('PASS shared inventory, blank/zero, immutable catalog, invalid values, stale edits and finalized lock');

// Workflow uses isolated simulated products, including old documents without a stage.
const pending=await a.create('test-workflow',p,'workflow-create-001');
const ownerWorkflow=await a.create('test-owner-workflow',p,'workflow-owner-create');const ownerFinal=await a.finalize(ownerWorkflow.id,ownerWorkflow,'workflow-owner-final');await a.finalize(ownerFinal.id,ownerFinal,'workflow-owner-reopen','pending');
const changed=await b.save(pending.id,pending,{...pending.quantities,'test:a':2000},'workflow-boss-edit');
await assert.rejects(b.finalize(pending.id,pending,'workflow-stale-final'),/较新版本/);
const final=await b.finalize(pending.id,changed,'workflow-boss-final');
assert.equal(final.orderStage,'finalized');assert.equal(final.snapshot,p.snapshot);
assert.equal((await a.read(final.id)).orderStage,'finalized');
assert.equal((await b.finalize(final.id,changed,'workflow-boss-final')).revision,final.revision);
await assert.rejects(a.save(final.id,final,final.quantities,'workflow-owner-edit'),e=>e.code==='permission-denied');
await assert.rejects(b.save(final.id,final,final.quantities,'workflow-boss-locked'),e=>e.code==='permission-denied');

const reopened=await b.finalize(final.id,final,'workflow-boss-reopen','pending');
assert.equal(reopened.orderStage,'pending');
await b.save(reopened.id,reopened,{...reopened.quantities,'test:a':1000},'workflow-edit-again');
assert.equal((await b.history(reopened.id)).length,5);
console.log('PASS equal-member finalization, immutable final quantities, audit, stale rejection, idempotent retry and reopen');
await env.withSecurityRulesDisabled(async c=>{
 const batch=writeBatch(c.firestore());for(let i=0;i<35;i++)batch.set(doc(c.firestore(),'sandboxOrders','test-page-'+i),{...p,date:'1900-01-02',quantities:'5000,0,1000',createdAt:Timestamp.fromMillis(1000+i),updatedAt:Timestamp.fromMillis(99999-i)});await batch.commit();
});
let pageCursor=null,pageMore=true;const pageIds=[];
while(pageMore){const page=await b.listPage(pageCursor);pageIds.push(...page.records.map(x=>x.id));pageMore=page.hasMore;pageCursor=page.cursor;}
assert.equal(new Set(pageIds).size,pageIds.length);assert.equal(pageIds.filter(x=>x.startsWith('test-page-')).length,35);
const dated=await b.onDate('1900-01-02');assert.equal(dated.length,35);assert.equal(dated[0].id,'test-page-34');assert.equal(dated.at(-1).id,'test-page-0');
assert.equal((await b.onDate('1900-01-03')).length,0);
await assert.rejects(store(anon,'anon','sandboxOrders','陌生人').listPage(),e=>e.code==='permission-denied');
console.log('PASS submission ordering, pagination beyond 30, exact-date lookup and unauthorized list denial');
// Only after the isolated three-product chain passes, exercise catalog-sized documents in the LOCAL emulator.
const products=JSON.parse(readFileSync('current-order.json')).products;
const full={...p,quantities:Object.fromEntries(products.map(x=>[x.id,1000])),units:Object.fromEntries(products.map(x=>[x.id,x.unit||'']))};
// Missing units remain blank; use zero for those items rather than inventing units.
for(const id in full.units)if(!full.units[id])full.quantities[id]=0;
const prod=store(chef,'chef','orders','大伟'),prodBoss=store(boss,'boss','orders','老板娘');
const fullStock=await prod.create('test-full-inventory',full,'full-inventory-start');
const fullEdits=Object.fromEntries(products.filter(p=>p.hasStock).map(p=>[p.id,'0']));
const fullSaved=await prodBoss.save(fullStock.id,fullStock,fullStock.quantities,'full-inventory-save',{stockEdits:fullEdits,stockUnits:{'cn:45':'봉'}});
assert.equal(Object.keys(fullSaved.stockEdits).length,products.filter(p=>p.hasStock).length);
console.log('PASS full catalog inventory permission validation');

const first=await prod.create('emulator-only-catalog',full,'mutation-catalog-001');
await prodBoss.save(first.id,first,{...first.quantities,[products[0].id]:2000},'mutation-catalog-002');
const current=await prod.read(first.id), raw=(await getDoc(doc(boss,'orders',first.id))).data();
async function forged(patch,mutation){const batch=writeBatch(boss),r=doc(boss,'orders',first.id);const data={...raw,revision:3,updatedBy:'boss',updatedAt:serverTimestamp(),mutationId:mutation,...patch};batch.set(r,data);batch.set(doc(r,'revisions',mutation),data);await assertFails(batch.commit());}
await forged({snapshot:'altered inventory'},'mutation-stock-tamper');
await forged({units:{...raw.units,[products[0].id]:'wrong'}},'mutation-unit-tamper');
await forged({createdBy:'boss'},'mutation-owner-tamper');
await forged({revision:8},'mutation-version-jump');
await forged({quantities:raw.quantities.replace(/^[^,]+/,'-1')},'mutation-negative-qty');
await forged({quantities:raw.quantities+',1'},'mutation-extra-product');
await forged({quantities:raw.quantities.replace(/^[^,]+/,'1000000001')},'mutation-excess-qty');
const ownerBase=await prod.read(first.id);
await assert.rejects(prod.save(first.id,ownerBase,ownerBase.quantities,'mutation-owner-stock',{snapshot:'changed'}),e=>e.code==='permission-denied');
const stocked=ownerBase;
await assert.rejects(prodBoss.save(first.id,stocked,stocked.quantities,'mutation-editor-stock',{snapshot:'changed inventory'}),e=>e.code==='permission-denied');
assert.equal((await prod.read(first.id)).snapshot,stocked.snapshot);
Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
await assert.rejects(prod.save(first.id,current,current.quantities,'mutation-offline-001'),/断网/);
Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
assert.equal((await prod.read(first.id)).revision,stocked.revision);
console.log('PASS 129-product rules, authorized edit, invalid quantity denied; no production service used');
// Independent emulator order: both dropdown choices, unit-only edits, stale conflict and audit.
const unitStart=await prod.create('emulator-unit-options',full,'unit-create-001');
const unitFirst=await prodBoss.save(unitStart.id,unitStart,{...unitStart.quantities,'cn:45':2000,'other:11':3000},'unit-choice-001',{units:{...unitStart.units,'cn:45':'박스','other:11':'세트'}});
const unitNext=await prodBoss.save(unitFirst.id,unitFirst,unitFirst.quantities,'unit-choice-002',{units:{...unitFirst.units,'cn:45':'봉','other:11':'몸통만'}});
assert.equal(unitNext.snapshot,unitStart.snapshot);assert.equal((await prod.read(unitNext.id)).units['other:11'],'몸통만');
await assert.rejects(prod.save(unitFirst.id,unitFirst,unitFirst.quantities,'unit-stale-001',{units:unitFirst.units}),/较新版本/);
await assert.rejects(prodBoss.save(unitNext.id,unitNext,unitNext.quantities,'unit-invalid-001',{units:{...unitNext.units,'cn:45':'袋'}}),/模板/);
// Bypass client checks to verify the rules themselves reject an invented dropdown value.
const unitRaw=(await getDoc(doc(boss,'orders',unitNext.id))).data();
const ub=writeBatch(boss),ur=doc(boss,'orders',unitNext.id),ud={...unitRaw,units:{...unitRaw.units,'cn:45':'袋'},revision:unitRaw.revision+1,updatedAt:serverTimestamp(),mutationId:'unit-forged-001'};
ub.set(ur,ud);ub.set(doc(ur,'revisions',ud.mutationId),ud);await assertFails(ub.commit());
const unitFinal=await prodBoss.finalize(unitNext.id,unitNext,'unit-final-001');
await assert.rejects(prodBoss.save(unitFinal.id,unitFinal,unitFinal.quantities,'unit-locked-001',{units:{...unitFinal.units,'cn:45':'박스'}}),e=>e.code==='permission-denied');
const unitHistory=await prod.history(unitNext.id);assert.equal(unitHistory[1].units['cn:45'],'봉');assert.equal(unitHistory[2].units['cn:45'],'박스');
console.log('PASS dropdown units, unchanged stock, unit-only audit, stale conflict, server validation and finalized lock');
const draftBody=JSON.stringify({marker:'preview-draft',savedAt:1,note:'only the owner keeps this count'});
const draftDoc={schema:'ccx-draft-1',date:'2026-10-20',localId:'count-draft-preview-001',pos:4,field:'qty',body:draftBody,updatedAt:serverTimestamp()};
await assertSucceeds(setDoc(doc(chef,'countDrafts','chef'),draftDoc));
await assertSucceeds(getDoc(doc(chef,'countDrafts','chef')));
await assertFails(getDoc(doc(boss,'countDrafts','chef')));
await assertFails(setDoc(doc(boss,'countDrafts','boss'),{...draftDoc,updatedAt:serverTimestamp()}));
await assertFails(setDoc(doc(chef,'countDrafts','boss'),{...draftDoc,updatedAt:serverTimestamp()}));
await assertFails(setDoc(doc(stranger,'countDrafts','stranger'),{...draftDoc,updatedAt:serverTimestamp()}));
await assertFails(deleteDoc(doc(chef,'countDrafts','chef')));
await assertFails(setDoc(doc(chef,'countDrafts','chef'),{...draftDoc,schema:'ccx-cloud-1',updatedAt:serverTimestamp()}));
await assertFails(getDocs(collection(boss,'countDrafts')));
const draftRef=doc(chef,'countDrafts','chef');
const draftBase=Backup.token((await getDoc(draftRef)).data());
const draftWrites=await Promise.allSettled(['first','second'].map(value=>runTransaction(chef,tx=>Backup.compareAndSave(tx,draftRef,draftBase,{...draftDoc,body:JSON.stringify({test:true,value,stock:'',qty:12}),updatedAt:serverTimestamp()}))));
assert.equal(draftWrites.filter(x=>x.status==='fulfilled').length,1);
const latestDraft=(await getDoc(draftRef)).data();
await assertSucceeds(runTransaction(chef,tx=>Backup.compareAndSave(tx,draftRef,draftBase,latestDraft)));
console.log('PASS draft backup transaction: one winner, stale writer blocked, lost-ack retry idempotent');
console.log('PASS owner-only count draft; editor and strangers cannot read it');
const previewBefore=(await getDoc(doc(chef,'countDrafts','chef'))).data().body;
await assertSucceeds(setDoc(doc(chef,'liveCountDrafts','chef'),{...draftDoc,body:JSON.stringify({marker:'live-isolated-draft'}),updatedAt:serverTimestamp()}));
assert.equal((await getDoc(doc(chef,'countDrafts','chef'))).data().body,previewBefore);
assert.notEqual((await getDoc(doc(chef,'liveCountDrafts','chef'))).data().body,previewBefore);
await assertFails(getDoc(doc(boss,'liveCountDrafts','chef')));
await assertFails(getDoc(doc(anon,'liveCountDrafts','chef')));
await assertFails(setDoc(doc(boss,'liveCountDrafts','boss'),draftDoc));
await assertFails(setDoc(doc(chef,'liveCountDrafts','boss'),draftDoc));
await assertFails(deleteDoc(doc(chef,'liveCountDrafts','chef')));
await assertFails(setDoc(doc(chef,'otherDrafts','chef'),draftDoc));
console.log('PASS live and preview drafts isolated; owner-only permissions preserved');
}finally{
 if(budgetWarnings)console.warn('RULE_CAPACITY_WARNING: Firestore reported its expression limit in '+budgetWarnings+' SDK log messages. Review rejected fixtures, then run catalog-versions.test.mjs --capacity.');
 onLog(null);await env.cleanup();
}
