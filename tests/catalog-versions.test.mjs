import {emulatorAddress} from './emulator-address.mjs';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {readFileSync} from 'node:fs';
import {doc,setDoc} from 'firebase/firestore';
import assert from 'node:assert/strict';
import Core from '../count-core.js';
import Cloud from '../cloud/core.cjs';
import {store} from '../cloud/store.js';
const latest=JSON.parse(readFileSync('current-order.json')),legacy=JSON.parse(readFileSync('catalog-legacy.json'));
const bag151=JSON.parse(readFileSync('catalog-v151-bag.json')),box151=JSON.parse(readFileSync('catalog-v151.json'));
const futureMode=process.argv.includes('--capacity');
const future={...latest,products:[...latest.products,{...latest.products.at(-1),id:'kr:100',cat:'kr',category:'韩国食品',name:'模拟新增商品',alias:'',row:100,hasStock:true}]};
const {generateRules,versions}=(await import('../scripts/generate-rules.cjs')).default;
const rules=futureMode?generateRules([future.products,...versions]):readFileSync('firestore.rules','utf8');
const env=await initializeTestEnvironment({projectId:'demo-ccx-catalog-versions',firestore:{rules,...emulatorAddress}});
try{
await env.withSecurityRulesDisabled(async c=>{for(const role of ['owner','editor'])await setDoc(doc(c.firestore(),'members',role),{role,name:role,active:true});});
for(const source of [legacy,JSON.parse(readFileSync('catalog-v137.json')),JSON.parse(readFileSync('catalog-v138.json')),JSON.parse(readFileSync('catalog-v142.json')),JSON.parse(readFileSync('catalog-v144.json')),JSON.parse(readFileSync('catalog-v146.json')),JSON.parse(readFileSync('catalog-v147.json')),JSON.parse(readFileSync('catalog-v149.json')),JSON.parse(readFileSync('catalog-v150.json')),bag151,box151,latest,...(futureMode?[future]:[])])for(const role of ['owner','editor']){
 const label=source===bag151?'151-bag':source===box151?'151-box':source.products.length;
 const d=Core.create(source,'2026-10-27',`count-version-${label}-${role}`);
 for(const p of d.catalog){if(p.id==='cn:45')Core.edit(d,p.id,'unit','봉');if(p.id==='other:11')Core.edit(d,p.id,'unit','세트');Core.finish(d,p.id,true);}d.status='reviewed';
 const api=store(env.authenticatedContext(role).firestore(),role,'orders',role);
 // The shop client accepts only released catalogues. For the hypothetical next
 // catalogue, exercise the actual Firestore write path with an explicit fixture payload.
 const payload=source===future?{schema:'ccx-cloud-1',date:d.date,snapshot:JSON.stringify(d),
  quantities:Object.fromEntries(d.catalog.map(p=>[p.id,0])),units:Object.fromEntries(d.catalog.map(p=>[p.id,d.items[p.id].unit]))}:Cloud.submission(d,Core,latest);
 let order=await api.create(d.id,payload,`create-${d.id}`);
 for(const id of source===latest?['kr:68','kr:67','kr:65','kr:66','cn:94','cn:92','cn:93','kr:64','cn:89','cn:90','cn:91','kr:63','kr:59','kr:60','kr:61','kr:62','cn:85','cn:86','cn:87','cn:88']:source===future?['kr:100','kr:7']:source.products.length===151?['kr:67','kr:7','cn:33']:['kr:7','cn:33']){
  order=await api.save(order.id,order,{...order.quantities,[id]:2000},`quantity-${d.id}-${id.replace(':','-')}`,{stockEdits:{[id]:'0'}});
  const loaded=await api.read(order.id);assert.equal(loaded.quantities[id],2000);assert.equal(loaded.stockEdits[id],'0');if(source===future)assert.deepEqual(JSON.parse(loaded.snapshot),d);else assert.equal(Core.validate(JSON.parse(loaded.snapshot),latest),true);
 }
 if(source.products.length>=147){const snapshot=JSON.parse(order.snapshot);assert.equal(snapshot.catalog.find(p=>p.id==='cn:87').name,source.products.length>=149?'冻豆角':'豆角');order=await api.save(order.id,order,{...order.quantities,'other:23':2000,'other:24':3000},`rollbag-${d.id}`);const loaded=await api.read(order.id);assert.equal(loaded.quantities['other:23'],2000);assert.equal(loaded.units['other:23'],'박스');assert.equal(loaded.quantities['other:24'],3000);assert.equal(loaded.units['other:24'],'박스');assert.equal(JSON.parse(loaded.snapshot).items['cn:42'].stockUnit,'단');}
 if(source.products.length>=150&&source!==future){
  order=await api.save(order.id,order,{...order.quantities,'other:25':1000},'coffee-add-'+d.id);
  assert.equal(order.quantities['other:25'],1000);
  assert.equal(order.units['other:25'],'박스');
  assert.equal(order.stockEdits['other:25'],undefined);
  assert.equal(JSON.parse(order.snapshot).catalog.find(p=>p.id==='other:25').name,'커피');
  order=await api.save(order.id,order,{...order.quantities,'other:25':2000},'coffee-change-'+d.id);
  assert.equal((await api.read(order.id)).quantities['other:25'],2000);
 }else if(source!==future){
  assert.equal(Object.hasOwn(order.units,'other:25'),false);
  assert.equal(Object.hasOwn(order.quantities,'other:25'),false);
 }
 if(source.products.length>=151&&source!==future){
  assert.equal(order.quantities['kr:67'],2000);
  assert.equal(order.units['kr:67'],source===bag151?'봉':'박스');
  assert.equal(JSON.parse(order.snapshot).catalog.find(p=>p.id==='kr:67').name,'물티슈');
  order=await api.save(order.id,order,{...order.quantities,'kr:67':3000},'wipes-change-'+d.id);
  assert.equal((await api.read(order.id)).quantities['kr:67'],3000);
 }else if(source!==future){
  assert.equal(Object.hasOwn(order.units,'kr:67'),false);
  assert.equal(Object.hasOwn(order.quantities,'kr:67'),false);
 }
 if(source===latest){
  assert.equal(order.quantities['kr:68'],2000);
  assert.equal(order.units['kr:68'],'박스');
  assert.equal(JSON.parse(order.snapshot).catalog.find(p=>p.id==='kr:68').name,'김치');
  order=await api.save(order.id,order,{...order.quantities,'kr:68':3000},'kimchi-change-'+d.id);
  assert.equal((await api.read(order.id)).quantities['kr:68'],3000);
 }else if(source!==future){
  assert.equal(Object.hasOwn(order.units,'kr:68'),false);
  assert.equal(Object.hasOwn(order.quantities,'kr:68'),false);
 }
 order=await api.finalize(order.id,order,`final-${d.id}`);
 await assert.rejects(api.save(order.id,order,order.quantities,`locked-${d.id}`,{stockEdits:{'kr:7':'9'}}));
 order=await api.finalize(order.id,order,`reopen-${d.id}`,'pending');assert.equal(order.orderStage,'pending');
 console.log(`PASS ${label} products ${role}: create, all added rows save/read, zero stock, finalize lock and reopen`);
}
}finally{await env.cleanup();}
