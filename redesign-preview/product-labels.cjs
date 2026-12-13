'use strict';
const Flow=require('./count-flow.cjs');
const extra={'kr:64':'白萝卜'};
function small(p){return Flow.smallName(p)||extra[p.id]||'';}
function name(p,esc,progress,done){
 const text=Flow.largeName(p);
 const dot=progress?Flow.progressDotHtml(p.id,done,esc):'';
 const label=/[가-힣]/.test(text)?'<span lang="ko">'+esc(text)+'</span>':esc(text);
 return '<b>'+dot+label+'</b>';
}
function title(p,esc,done){
 const sub=small(p);
 return name(p,esc,true,done)+(sub?'<small>'+esc(sub)+'</small>':'');
}
module.exports={small,name,title};
