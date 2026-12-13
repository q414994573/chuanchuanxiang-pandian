'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {range,report,series}=require('../redesign-preview/order-stats.cjs');
const products=[{id:'kr:4',name:'A',cat:'kr'}],date='2026-12-14';
function rec(id,n,day=date,unit='봉',revision=1){
 return {id,revision,orderStage:'finalized',date:day,quantities:{'kr:4':n},units:{'kr:4':unit},snapshot:JSON.stringify({date:day,catalog:products})};
}
const make=rs=>report(rs,products,'2026-12-13','2026-12-31');
test('calendar weeks start Monday and cross calendar years',()=>{
 assert.deepEqual(range('2027-01-03','week'),{start:'2026-12-28',end:'2027-01-03',next:'2027-01-04',prev:'2026-12-21'});
 assert.equal(range('2027-01-04','week').start,'2027-01-04');
});
test('calendar months include leap day and December rollover',()=>{
 assert.equal(range('2028-02-02','month').end,'2028-02-29');
 assert.equal(range(date,'month').next,'2027-01-01');
 assert.throws(()=>range('2027-02-29','month'));
});
test('latest revision replaces old totals and a reopen removes the entire order',()=>{
 const current=rec('a',500,date,'봉',2);
 const r=make([current,rec('a',200),current,rec('b',600),{...rec('b',700,date,'봉',2),orderStage:'pending'}]);
 assert.equal(r.count,1);assert.equal(r.items[0].units.get('봉').sum,500);
});
test('same-day orders add in thousandths and units are never combined',()=>{
 const r=make([rec('a',100),rec('b',200),rec('c',400,date,'箱')]).items[0];
 assert.equal(r.count,3);assert.equal(r.dates.size,1);
 assert.deepEqual([...r.units.values()].map(u=>u.sum),[300,400]);
});
test('uncovered category, zero, historical, future and tests',()=>{
 const r=make([rec('test-a',1),rec('h',1,'2026-12-12'),rec('f',5,'2027-01-01'),rec('a',0),{...rec('b',100,'2026-12-13'),snapshot:JSON.stringify({date:'2026-12-13',scope:['cn'],catalog:products})}]);
 assert.equal(r.count,2);assert.equal(r.items[0].coverage.size,1);assert.equal(r.items[0].units.size,0);
});
test('more than thirty orders, daily extremes, actual weekday occurrences',()=>{
 const rs=Array.from({length:32},(_,i)=>rec('o'+i,100));
 const r=make([...rs,rec('w',200,'2026-12-21'),rec('x',400,'2026-12-22')]);
 const s=series(r.items[0].units.get('봉'),r.days);
 assert.equal(s.high,3200);assert.equal(s.low,200);
 assert.deepEqual(s.week[0],{label:'一',times:2,days:3,n:3400});
 assert.equal(s.daily.length,19);
});
test('incomplete orders do not silently yield partial results',()=>{
 for(const bad of [rec('a',-1),rec('b',null),rec('c',100,date,''),{...rec('d',5),snapshot:'{}'}])assert.throws(()=>make([rec('ok',5),bad]));
});
