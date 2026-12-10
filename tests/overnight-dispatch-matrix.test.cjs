'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const twoDays=require('./order-audit/business-days.cjs');

// Explicit Seoul business dates, including leap day and both kinds of month end.
const transitions=[
  ['2026-12-06','2026-12-07'],['2026-12-31','2027-01-01'],
  ['2027-02-28','2027-03-01'],['2028-02-28','2028-02-29'],
  ['2028-02-29','2028-03-01'],['2027-04-30','2027-05-01'],
];
const offsets=[-120000,-60001,-59999,-7000,-1000,-1,0,1,1000,7000,60001,120000];
const profiles=[
  {name:'database',low:0,high:0},{name:'HTTP seconds',low:-500,high:500},
  {name:'handset 7 s fast',low:-53000,high:67000},
  {name:'handset 7 s slow',low:-67000,high:53000},
];
for(const role of ['owner','editor']) {
  test(role+' checks 2592 independent day, clock interval, and shared-head combinations',async()=>{
    const {h,copies}=client(role);
    h.ctx.apiReads=[];h.run('('+twoDays.toString()+')()');
    await h.run('openSharedSession(sessionEpoch)');
    await new Promise(resolve=>setImmediate(resolve));
    h.run('globalThis.performance={now:()=>100};globalThis.finalId=order.id');
    let cases=0;
    for(const [previous,today] of transitions){
      const boundary=Date.parse(today+'T03:00:00+09:00');
      for(const offset of offsets)for(const profile of profiles){
        for(const date of [previous,today,'2000-01-01'])for(const head of ['current','next-draft','history']){
          Object.assign(h.ctx,{capture:{ms:boundary+offset+profile.low,slack:profile.high-profile.low,date,head}});
          const actual=h.run(`clockAnchor={epoch:sessionEpoch,ms:capture.ms,slack:capture.slack,tick:100};
            order.date=peerLatest.date=capture.date;peerViewing=capture.head!=='history';
            peerLatest.orderId=capture.head==='next-draft'?'count-following':finalId;
            dispatchBlock()===''`);
          const expected=head==='current'&&(date===today||(date===previous&&offset+profile.high<0));
          assert.equal(actual,expected,JSON.stringify({role,today,date,head,offset,clock:profile.name}));
          cases++;
        }
      }
    }
    assert.equal(cases,2592);assert.deepEqual(copies,[]);
  });
}
