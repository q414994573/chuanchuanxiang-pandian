'use strict';

const test=require('node:test'),assert=require('node:assert/strict');
const {report,shift}=require('../redesign-preview/stats-data.cjs');
const {filterRows,metrics}=require('../redesign-preview/stats-filters.cjs');

const defs=[['cn:14','cn'],['cn:2','cn'],['kr:1','kr'],['kr:2','kr'],['other:18','drinks'],['other:1','other'],['other:2','other'],['kr:9','kr']];
const products=defs.map(([id])=>({id,name:id==='cn:14'?'粉条':id,cat:id.split(':')[0]}));
const simulated=[],oracle=[];
function add(id,date,scope,orders,revision=1){
 const catalog=products.filter(p=>p.id!=='kr:9'||date>='2027-04-20');
 const quantities={},units={};
 for(const p of catalog){
  const [n,u]=orders[p.id]||[0,'包'];quantities[p.id]=n;units[p.id]=u;
 }
 const order={id,date,revision,orderStage:'finalized',mutationId:id+'-'+revision,snapshot:JSON.stringify({catalog,scope,date}),units,quantities};
 simulated.push(order);
 // Record the expected facts before running any of the production functions.
 for(const [k,cat] of defs){
  if(k==='kr:9'&&date<'2027-04-20')continue;
  const [n,u]=orders[k]||[0,'包'];
  oracle.push({date,k,cat,n,u,covered:scope.includes(cat)});
 }
 return order;
}

const febQty={2:2,4:2,7:0,9:3,11:0,14:2,16:3,18:1,21:2,23:0,25:1,28:2};
for(let i=0;i<111;i++){
 const date=new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
 const w=new Date(date).getUTCDay(),n=Number(date.slice(-2));
 if(w===6)continue;
 const scope=['kr'];
 if([0,2,4].includes(w))scope.push('cn');
 if(w===3)scope.push('drinks');
 if(w===5&&date>='2027-03-01')scope.push('other');
 const values={'kr:1':[i%3*500,i%2?'箱':'包'],'other:18':[1000,'瓶'],'other:1':[2000,'捆'],'cn:14':[(date.startsWith('2027-02')?(febQty[n]||0):i%4)*1000,'包']};
 if(date==='2027-02-09'){
  values['cn:14']=[2000,'包'];
  const current=add('a'+i,date,scope,values,2);
  simulated.push({...current,revision:1,quantities:{...current.quantities,'cn:14':1000}},current);
  add('b'+i,date,['cn'],{'cn:14':[1000,'包']});
 }else add('a'+i,date,scope,values);
}
simulated.reverse();

const feb=['2027-02-01','2027-02-28'];
const spans=[['04-19','04-21'],['04-12','04-18'],['04-01','04-21'],['03-01','03-31'],
 ['04-15','04-21'],['03-25','04-21'],['01-22','04-21'],['01-01','04-21'],['02-01','02-28']].map(pair=>pair.map(x=>'2027-'+x));
const byID=(a,b)=>a.id.localeCompare(b.id);

// A separate ledger comparison for every combination. February 1 is Monday.
// January 1 is Friday: independently derive weekday from the day offset.
function ledger([a,b],wd){
 const all=oracle.filter(x=>x.date>=a&&x.date<=b&&(!wd.length||
  wd.includes(((Date.parse(x.date)-Date.UTC(2027,0,1))/86400000+5)%7)));
 return defs.map(([id,cat])=>{
  const seen=all.filter(x=>x.k===id),lines=seen.filter(x=>x.covered),bought=lines.filter(x=>x.n>0),sums={};
  for(const x of bought)sums[x.u]=(sums[x.u]||0)+x.n;
  return {id,cat,present:!!seen.length,base:new Set(lines.map(x=>x.date)).size,hits:new Set(bought.map(x=>x.date)).size,count:bought.length,sums};
 });
}

test('9 spans × 4 weekday sets × 6 category sets × 5 states match an independent ledger',()=>{
 for(const wd of [[],[2],[4],[2,4]])for(const pair of spans){
  const expected=ledger(pair,wd);
  const data=report(simulated,products,...pair,new Set(wd));
  for(const cats of [[],['cn'],['kr'],['other'],['drinks'],['cn','kr']])for(const status of ['','ordered','zero','outside','absent']){
   const rows=filterRows(data,null,{cats,status});
   const left=rows.map(({r,i})=>{
    assert.equal(r,data.items[i]);
    return {id:r.p.id,base:r.coverage.size,hits:r.dates.size,count:r.count,sums:Object.fromEntries([...r.units].map(([u,x])=>[u,x.sum]))};
   });
   const right=expected.filter(x=>(!cats.length||cats.includes(x.cat))&&
    (!status||({ordered:x.count>0,zero:!x.count&&x.base>0,outside:x.present&&!x.base,absent:!x.present})[status]))
    .map(({cat,present,...rest})=>rest);
   assert.deepEqual(left.sort(byID),right.sort(byID),JSON.stringify({wd,pair,cats,status}));
  }
 }
});

test('chosen weekdays change thresholds; Chinese, Korean and aliases work together',()=>{
 const data=report(simulated,products,...feb,new Set([2,4]));
 const f={cats:['cn','kr'],query:'粉 条 중국 당면',status:'ordered',unit:'包',rateMin:'75',rateMax:'75',daysMin:'6',daysMax:'6',activity:'high',gapMax:'5',recent:'7'};
 const rows=filterRows(data,null,f);
 assert.equal(rows.length,1);
 assert.equal(rows[0].r.units.get('包').sum,12000);
 assert.equal(rows[0].r.count,7);
 for(const fail of [{cats:['kr']},{rateMax:'74.99'},{daysMin:'7'},{unit:'箱'},{recent:'older30'},{gapMin:'5'},{status:'zero'}]){
  assert.equal(filterRows(data,null,{...f,...fail}).length,0);
 }
 assert.equal(filterRows(data,null,{query:'kr:1',unit:'包',status:'zero'}).length,0);
});

function row(id,values,base=values.length,offset=0){
 const dates=new Set(),coverage=new Set(),byDay=new Map();
 for(let i=0;i<base;i++){
  const day=shift('2027-01-01',i);coverage.add(day);
  if(values[i]){dates.add(day);byDay.set(day,values[i]*1000);}
 }
 const units=new Map();
 if(byDay.size)units.set('包',{byDay,sum:values.reduce((s,n)=>s+n,0)*1000});
 return {p:{id,cat:'cn'},coverage,dates,units,end:shift('2027-01-01',base-1+offset)};
}
test('thresholds and unavailable observations stay distinct',()=>{
 assert.equal(metrics(row('1',[1],4)).activity,'insufficient');
 assert.equal(metrics(row('1',[1,1,1],10)).activity,'medium');
 assert.equal(metrics(row('1',[1,1,1,1,1,1,1],10)).activity,'high');
 assert.equal(metrics(row('1',[1,1,1,1])).variation,'');
 assert.equal(metrics(row('1',[4,6,4,6,4,6])).variation,'steady');
 assert.equal(metrics(row('1',[1,3,1,3,1,3])).variation,'normal');
 assert.equal(metrics(row('1',[1,1,1,1,9])).variation,'large');
 assert.equal(metrics(row('1',[1,0,1,0,0,1])).gap,2.5);
 assert.equal(metrics(row('1',[1])).gap,null);
 assert.equal(metrics(row('1',[])).rate,null);
 assert.equal(metrics(row('1',[],1)).rate,0);
 const items=[row('1',[1],1,6),row('2',[1],1,7),row('3',[1],1,30),row('4',[1],1,31),row('5',[],5)];
 const ids=recent=>filterRows({items},null,{recent}).map(x=>x.r.p.id);
 assert.deepEqual(ids('7'),['1']);assert.deepEqual(ids('older30'),['4']);
 assert.deepEqual(filterRows({items},null,{rateMax:'0'}).map(x=>x.r.p.id),['5']);
});
test('comparisons align by ID, ignore missing coverage and unselected mixed units; sort never drops a row',()=>{
 const data={items:[row('a',[2]),row('b',[],1),row('c',[1]),row('d',[1]),row('e',[1]),row('f',[2])]};
 const prior={items:[row('b',[2]),row('a',[1]),row('c',[],1),row('d',[]),row('e',[1]),row('f',[1])]};
 const missing=row('x',[1]).units.get('包');
 data.items.at(-1).units.set('箱',missing);
 data.items.forEach((r,i)=>r.catalogIndex=5-i);
 const ids=(f)=>filterRows(data,prior,f).map(x=>x.r.p.id).join('');
 assert.equal(ids({trend:'up'}),'ac');assert.equal(ids({trend:'down'}),'b');assert.equal(ids({trend:'flat'}),'e');
 assert.equal(ids({trend:'up',unit:'包'}),'acf');
 assert.equal(ids({trend:'up',unit:'箱'}),'');
 assert.equal(ids({sort:'catalog'}),'fedcba');
 assert.equal(ids({sort:'growth'}),'aebcdf');
 assert.equal(ids({sort:'decline'}),'beacdf');
 for(const sort of ['rateDesc','rateAsc','daysDesc','gapDesc','idle','variance']){
  assert.equal([...ids({sort})].sort().join(''),'abcdef');
 }
 assert.equal(metrics(data.items[2],prior.items[2]).change,null);
 assert.equal(metrics(data.items[3],prior.items[3]).trend,'');
});

test('unit selection gates visibility, product frequency and recency still include all its ordering days',()=>{
 const data=report(simulated,products,...feb);
 const item=data.items.find(r=>r.p.id==='kr:1');
 const m=metrics(item),each=metrics(item,null,'包');
 assert.ok(item.units.size>1);
 for(const k of ['days','rate','gap','idle','status','activity'])assert.equal(m[k],each[k]);
 assert.equal(m.cv,null);
 assert.ok(Number.isFinite(each.cv));
 assert.deepEqual(filterRows(data,null,{unit:'包',cats:['kr'],daysMin:String(item.dates.size)}).map(x=>x.r.p.id),['kr:1']);
});

// These expected groups use hand-calculated frequencies, positive-day gaps,
// recency and CV. An active bound excludes unknown values, never coerces to 0.
test('combined numeric bounds, activity and variation agree with hand-calculated memberships',()=>{
 const items=[
  row('A',[1,1,1,1,1],5,0),
  row('B',[1,0,2,0,1,0,2,0,1,0],10,8),
  row('C',[0,1,0,0,0,0,1],10,30),
  row('D',[0,0,0,1],4),
  row('E',[],5),row('F',[]),
  row('G',[1,1,1,1,9],10,13)
 ];
 const dimensions=[
  [[{},'ABCDEFG'],[{daysMin:'2'},'ABCG'],[{daysMax:'0'},'EF']],
  [[{},'ABCDEFG'],[{rateMin:'0'},'ABCDEG'],[{rateMin:'20',rateMax:'50'},'BCDG'],[{rateMax:'0'},'E']],
  [[{},'ABCDEFG'],[{gapMax:'2'},'ABG'],[{gapMin:'2'},'BC']],
  [[{},'ABCDEFG'],[{activity:'insufficient'},'DF'],[{activity:'low'},'CE'],[{activity:'medium'},'BG'],[{activity:'high'},'A']],
  [[{},'ABCDEFG'],[{variation:'steady'},'A'],[{variation:'normal'},'B'],[{variation:'large'},'G']],
  [[{},'ABCDEFG'],[{recent:'7'},'AD'],[{recent:'14'},'ABD'],[{recent:'30'},'ABDG'],[{recent:'older30'},'C']]
 ];
 function verify(index,f,ids){
  if(index===dimensions.length){
   const actual=filterRows({items},null,f).map(x=>x.r.p.id).join('');
   assert.equal(actual,ids,JSON.stringify(f));
   return;
  }
  for(const [args,members] of dimensions[index])verify(index+1,{...f,...args},[...ids].filter(id=>members.includes(id)).join(''));
 }
 verify(0,{},'ABCDEFG');
});
