'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {windowFor}=require('../redesign-preview/stats-period.cjs');
const w=(mode,now,extra={})=>windowFor({mode,anchor:now,...extra},now);
test('calendar progress, complete month, first period and leap year',()=>{
 assert.deepEqual(w('week','2027-04-21').prior,{from:'2027-04-12',to:'2027-04-14'});
 assert.deepEqual(w('month','2027-03-30').prior,{from:'2027-02-01',to:'2027-02-28'});
 assert.deepEqual(w('lastMonth','2028-03-15').prior,{from:'2028-01-01',to:'2028-01-31'});
 assert.equal(w('90','2026-12-15').prior,null);
 assert.equal(w('week','2026-12-15').prior,null);
 assert.equal(w('90','2026-12-15').from,'2026-12-13');
 assert.equal(w('year','2028-02-29').prior.to,'2027-02-28');
 assert.equal(w('month','2028-02-29',{yoy:true}).prior.to,'2027-02-28');
 assert.deepEqual(w('28','2027-02-28').prior,{from:'2027-01-04',to:'2027-01-31'});
 assert.throws(()=>w('custom','2027-02-28',{from:'2027-02-01',to:'2027-03-01'}));
 assert.throws(()=>w('lastMonth','2026-12-15'));
});
test('comparison labels match the selected reference period, including a later custom range',()=>{
 const day='2028-02-29';
 assert.equal(w('month',day).priorLabel,'上期');
 for(const [mode,opts] of [['year',{}],['month',{yoy:true}]]){
  const {prior,priorLabel}=w(mode,day,opts);
  assert.equal(priorLabel,'去年同期');
  assert.equal(prior.to,'2027-02-28');
 }
 const manual=w('month',day,{anchor:'2027-12-01',compareFrom:'2028-01-01',compareTo:'2028-01-31',yoy:true});
 assert.deepEqual(manual.prior,{from:'2028-01-01',to:'2028-01-31'});
 assert.equal(manual.priorLabel,'对比期');
});
