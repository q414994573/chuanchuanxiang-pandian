'use strict';
const {range,shift}=require('./stats-data.cjs'),Period=require('./period.cjs');
const size=(a,b)=>1+(Date.parse(b)-Date.parse(a))/86400000;
const datesOK=(a,b,now)=>Period.official(a)&&Period.day(b)&&a<=b&&b<=now;
function yearBack(d){
 const y=+d.slice(0,4)-1;
 const target=y+d.slice(4);
 return Period.day(target)?target:y+'-02-28';
}
function windowFor({mode,anchor,from,to,compareFrom,compareTo,yoy},now){
 let period,prior,clipped=false;
 if(mode==='custom'){
  if(!datesOK(from,to,now))throw Error('请检查日期先后和统计起点');
 }else if(['week','month','lastWeek','lastMonth'].includes(mode)){
  const type=mode.toLowerCase().includes('week')?'week':'month';
  period=range(anchor,type);
  if(mode.startsWith('last'))period=range(range(now,type).prev,type);
  from=period.start;to=period.end>now?now:period.end;
  const prev=range(period.prev,type);
  const match=shift(prev.start,size(from,to)-1);
  prior={from:prev.start,to:to<period.end&&match<prev.end?match:prev.end};
 }else if(mode==='year'){
  from=now.slice(0,4)+'-01-01';to=now;
  prior={from:yearBack(from),to:yearBack(to)};
 }else if(['7','28','90'].includes(mode)){
  from=shift(now,1-Number(mode));to=now;
 }else throw Error('统计时段不正确');
 clipped=from<Period.start;
 if(clipped)from=Period.start;
 if(!datesOK(from,to,now))throw Error('所选时段在正式统计开始之前');
 if(!prior)prior={from:shift(from,-size(from,to)),to:shift(from,-1)};
 if(yoy)prior={from:yearBack(from),to:yearBack(to)};
 if(compareFrom||compareTo){
  if(!datesOK(compareFrom,compareTo,now))throw Error('对比日期无效');
  prior={from:compareFrom,to:compareTo};
 }
 if(!datesOK(prior.from,prior.to,now))prior=null;
 const priorLabel=compareFrom||compareTo?'对比期':yoy||mode==='year'?'去年同期':'上期';
 return {from,to,prior,priorLabel,period,clipped};
}
module.exports={windowFor,datesOK};
