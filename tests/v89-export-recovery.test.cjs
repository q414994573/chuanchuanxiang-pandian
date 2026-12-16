'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {client,Core}=require('./order-audit/fixture.cjs'),days=require('./order-audit/business-days.cjs');
const turn=()=>new Promise(r=>setImmediate(r));
for(const role of ['owner','editor'])test(role+' can retry an incomplete detail at the identical revision and then copy without a read',async()=>{
 const {h,copies}=client(role);h.ctx.location.href='https://example.test/ordering/';h.ctx.location.search='';h.ctx.apiReads=[];h.run('('+days.toString()+')();remote=mon;bizDay=mon.order.date;globalThis.good=C.clone(mon.order);mon.order.units["other:20"]=""');await h.run('openSharedSession(sessionEpoch)');await turn();
 await assert.rejects(h.run("supplierExport('drinks')"),/不完整/);assert.deepEqual(copies,[]);
 h.run('mon.order=good;wakeNeeded=true');await h.run('recheckOnReturn()');await turn();const reads=h.ctx.apiReads.length;
 await h.run("supplierExport('drinks')");assert.equal(h.ctx.apiReads.length,reads);assert.deepEqual(copies,['12/7 천천향 주문\n코카콜라 5박스']);
});
for(const spec of ['catalog-legacy','catalog-v137','catalog-v138','catalog-v142','catalog-v144','catalog-v146','catalog-v147','catalog-v149','current-order'])test('valid zero and fractional quantities remain usable in '+spec,()=>{
 const {h}=client('owner'),source=require('../'+spec+'.json'),d=Core.create(source,'2026-12-08','count-verified-order');const units={},quantities={};for(const p of d.catalog){units[p.id]=p.unit||'';quantities[p.id]=0;}
 const id=d.catalog.find(p=>units[p.id]).id;quantities[id]=1050;h.ctx.record={snapshot:JSON.stringify(d),quantities,units};assert.equal(h.run('completeSupplierDetail(record)'),true);
 delete quantities[id];assert.equal(h.run('completeSupplierDetail(record)'),false);
});
