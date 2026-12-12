import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {doc,setDoc} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {sharedCountStore} from '../cloud/shared-count.js';
import {store} from '../cloud/store.js';
import Core from '../count-core.js';
import T from '../redesign-preview/trace.cjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^(localhost|127\.0\.0\.1):[0-9]+$/);
const source=JSON.parse(readFileSync('current-order.json'));
const env=await initializeTestEnvironment({projectId:'demo-ccx-trace',firestore:{rules:readFileSync('firestore.rules','utf8'),...emulatorAddress}});
try{
 const users=[['a','owner','大伟'],['b','editor','于姐'],['c','editor','老板娘']];
 await env.withSecurityRulesDisabled(async ctx=>{for(const [id,role,name] of users)await setDoc(doc(ctx.firestore(),'members',id),{role,name,active:true});});
 const [dw,yu,boss]=users.map(([id,,name])=>sharedCountStore(env.authenticatedContext(id).firestore(),id,name,Core,source));
 const d=Core.create(source,'2026-12-11','count-trace-example');d.scope=['kr'];d.seen={};d.ackWrong={};
 const base=await yu.start(d),local=Core.clone(d);
 for(const p of d.catalog)if(Core.inScope(d,p)&&p.id!=='kr:4'){
  Core.edit(local,p.id,'decision','skip');local.seen[p.id]=true;
 }
 T.hint(local,'kr:7','b','next');await yu.save(base,local);
 const opened=await dw.read(),same=await dw.save(opened,opened.draft);
 assert.equal(opened.revision,same.revision);
 const edit=Core.clone(same.draft);Core.edit(edit,'kr:4','quantity','2');edit.seen['kr:4']=true;
 const saved=await dw.save(opened,edit);
 assert.deepEqual(T.events(saved.draft).find(e=>e.left).left,['kr:4']);
 // Two accounts started with the same missing garlic row. A rejected save must
 // never take credit or invent a handoff.
 const stale=Core.clone(opened.draft);Core.edit(stale,'kr:4','quantity','9');stale.seen['kr:4']=true;
 await assert.rejects(boss.save(opened,stale),e=>e.code==='shared/conflict');
 const afterConflict=await yu.read();
 assert.equal(afterConflict.revision,saved.revision);
 assert.deepEqual(T.events(afterConflict.draft),T.events(saved.draft));
 const reviewed=Core.clone(saved.draft);
 for(const p of d.catalog)if(Core.inScope(d,p))Core.finish(reviewed,p.id,p.id!=='kr:4');
 reviewed.status='reviewed';reviewed.reviewedAt=new Date().toISOString();
 const final=await dw.finalize(saved,reviewed);
 const unit=d.items['kr:4'].unit;
 const change=[{id:'kr:4',quantity:'3',unit,base:{amount:2000,unit}}],mutation=crypto.randomUUID();
 const amended=await boss.amend(final.orderId,change,mutation);
 const retry=await boss.amend(final.orderId,change,mutation);
 assert.equal(retry.revision,amended.revision);
 assert.deepEqual(T.events(retry.draft),T.events(amended.draft));
 await assert.rejects(yu.amend(final.orderId,[{...change[0],quantity:'5'}],crypto.randomUUID()),e=>e.code==='shared/conflict');
 const revisions=await store(env.authenticatedContext('a').firestore(),'a','orders','大伟').history(final.orderId);
 assert.equal(revisions.length,2);
 assert.deepEqual(revisions.map(v=>v.quantities['kr:4']),[3000,2000]);
 assert.deepEqual(revisions.map(v=>v.updatedByName),['老板娘','大伟']);
 assert.equal(T.events(JSON.parse(revisions[1].snapshot)).some(e=>e.k==='定稿后修改'),false);
 const history=await store(env.authenticatedContext('b').firestore(),'b','orders','于姐').onDate(d.date);
 const entries=T.events(JSON.parse(history[0].snapshot));
 assert.deepEqual(entries.filter(e=>e.id==='kr:7').map(e=>[e.n,e.k]),[['于姐','直接下一项']]);
 assert.deepEqual(entries.filter(e=>e.id==='kr:4').map(e=>e.n),['大伟','老板娘']);
 assert.equal(entries.find(e=>e.k==='确认整单').n,'大伟');
 assert.equal(entries.at(-1).k,'定稿后修改');
 console.log('PASS three accounts, handoff, finalize, amendment and persisted history');
}finally{await env.cleanup();}
