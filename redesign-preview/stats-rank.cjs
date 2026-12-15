'use strict';

const Names=require('./product-names.cjs');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const title=p=>`<span class="rk-title">${esc(Names.large(p))}${Names.small(p)?`<small>${esc(Names.small(p))}</small>`:''}</span>`;
const daysBetween=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
const pct=x=>(x>0&&x<.001?'<0.1':x<1&&x>.999?'>99.9':String(+((x*100).toFixed(1))))+'%';
const quantity=(n,unit)=>String(n/1000)+unit;
const {help}=require('./stats-controls.cjs');
const empty=text=>`<p class="rk-empty">${esc(text)}</p>`;
const options=[
 ['days','订货天数','按商品统计不同订货日。同日有多张定稿单或不同单位，也只算一天。'],
 ['rate','订货频率','订货天数 ÷ 实际覆盖天数。覆盖指当日定稿单的盘货范围包含该商品。覆盖天数少时，比例容易受单次订货影响。'],
 ['quantity','订货总量','按选定单位合计定稿数量。相同单位的包装规格可能不同，未做规格换算。'],
 ['growth','涨幅','按同一商品同一单位的订货总量计算涨幅，仅列上期有量且本期增加的项目。上期已盘但未订的商品单列为新增订购。'],
 ['decline','降幅','按同一商品同一单位的订货总量计算降幅，仅列上期有量且本期减少的项目。本期未覆盖或改用其他单位时不算下降。'],
 ['idle','距上次订货','从所选时段内最后一次订货到时段末日的自然天数。整段未订的商品单列，不能据此推断之前的订货日期。'],
 ['variation','数量波动','每天按同一单位合计，仅比较有订货的日期。用这些日合计的总体标准差除以平均数。数值越大，波动越大。至少需要 5 个订货日。'],
 ['regular','间隔稳定度','相邻订货日的自然日间隔，按总体标准差除以平均间隔排序。数值越小越规律。至少需要 6 个订货日，即 5 段间隔。']
];
function cv(values){
 const mean=values.reduce((a,b)=>a+b,0)/values.length;
 return Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/values.length)/mean;
}
// Absence of an observation is not a zero. Be conservative about a unit change.
function reading(row,unit){
 if(!row?.coverage.size)return {text:'未覆盖'};
 if(!row.units.size)return {n:0,text:unit?'0'+unit:'未订'};
 const part=row.units.get(unit);
 if(!part)return {text:'其他单位'};
 return {n:part.sum,text:quantity(part.sum,unit)};
}
function comparisons(rows,prior,unit){
 const previous=new Map(prior.items.map(p=>[p.p.id,p]));
 return rows.flatMap(({r,i})=>{
  const old=previous.get(r.p.id);
  const keys=unit?[unit]:[...new Set([...r.units.keys(),...(old?.units.keys()||[])])];
  return (keys.length?keys:['']).map(key=>{
   const now=reading(r,key),then=reading(old,key);
   const change=then.n>0&&now.n!=null?(now.n-then.n)/then.n:null;
   const label=change==null?(then.n===0&&now.n>0?'新增订购':then.n===0&&now.n===0?'均未订':'不可比')
    :change===0?'持平':(change>0?'+':'−')+pct(Math.abs(change));
   return {r,i,now,then,old,key,change,label};
  });
 });
}
function line(label,value,max,prev){
 const width=value.n==null||!max?0:100*value.n/max;
 return `<span class="rk-line${prev?' rk-base':''}">${label}<span class="rk-track"><i style="width:${width}%"></i></span><b>${esc(value.text)}</b></span>`;
}
function compare(rows,prior,unit){
 const head=`<div class="rk-config"><b>两期订货总量</b>${help('两期对比','按相同商品、相同单位分别计算（本期数量 − 上期数量）÷ 上期数量。上期已盘但未订，本期有数量，显示新增订购。未覆盖或只有其他单位时不计算涨跌。每组条形只在该组内比较。')}</div>`;
 if(!prior)return head+empty('暂无可比的上期记录');
 const items=comparisons(rows,prior,unit);
 const order=c=>c.change!=null?0:c.now.n||c.then.n?1:2;
 items.sort((a,b)=>order(a)-order(b)||Math.abs(b.change)-Math.abs(a.change));
 return head+`<p class="rk-note">每组独立刻度 · 未换算包装规格<br>两期覆盖天数不同时，请结合盘货次数看变化。</p>`+
 (items.map(({r,i,now,then,old,key,change,label})=>{
  const max=Math.max(then.n||0,now.n||0);
  return `<button type="button" class="rk-pair" data-index="${i}">
   <span class="rk-head">${title(r.p)}<strong class="${change>0?'rk-up':change<0?'rk-down':''}">${esc(label)}</strong></span>
   ${line('本期',now,max,false)}${line('上期',then,max,true)}
   <small>${key?esc(key)+' · ':''}本期覆盖 ${r.coverage.size} 天 · 上期覆盖 ${old?.coverage.size||0} 天</small>
  </button>`;
 }).join('')||empty('没有符合筛选条件的商品'));
}
function ranking(rows,prior,rank,unit){
 const [mode,name,note]=options.find(([key])=>key===rank)||options[0];
 const chooser=`<div class="rk-config"><select data-key="rank" aria-label="排行指标">${options.map(([key,label])=>`<option value="${key}" ${mode===key?'selected':''}>${label}</option>`).join('')}</select>${help(name,note)}</div>`;
 if(mode==='quantity'&&!unit)return chooser+empty('请先在筛选中选择计量单位，再比较同单位的订货总量。');
 const changes=mode==='growth'||mode==='decline';
 if(changes&&!prior)return chooser+empty('暂无可比的上期记录');
 const ranked=[],unranked=[];
 const add=(item,value,label,hint)=>ranked.push({...item,value,label,hint});
 let insufficient=0,excluded=0;
 if(changes){
  for(const item of comparisons(rows,prior,unit)){
   const {then,now,change,label}=item;
   if(change==null){
    if(mode==='growth'&&then.n===0&&now.n>0)unranked.push({...item,hint:then.text+' → '+now.text,label});
    else excluded++;
    continue;
   }
   if(mode==='growth'?change>0:change<0)add(item,Math.abs(change),label,`${then.text} → ${now.text} · 上期覆盖 ${item.old.coverage.size} 天，本期 ${item.r.coverage.size} 天`);
  }
 }else for(const item of rows){
  const {r}=item,n=r.dates.size,covered=r.coverage.size;
  if(!covered){excluded++;continue;}
  const hint=`订了 ${n} 天 · 覆盖 ${covered} 天`;
  if(mode==='days')add(item,n,n+' 天','覆盖 '+covered+' 天');
  if(mode==='rate')add(item,n/covered,pct(n/covered),hint);
  if(mode==='quantity'){
   const part=r.units.get(unit);
   if(part)add(item,part.sum,quantity(part.sum,unit),part.byDay.size+' 天订过该单位');
   else excluded++;
  }
  if(mode==='idle'){
   if(!n){unranked.push({...item,hint:'覆盖 '+covered+' 天',label:'期内未订'});continue;}
   const last=[...r.dates].sort().at(-1),gap=daysBetween(last,r.end);
   add(item,gap,gap+' 天','最后订于 '+last);
  }
  if(mode==='variation'){
   for(const part of r.units.values()){
    if(unit&&part.unit!==unit)continue;
    if(part.byDay.size<5){insufficient++;continue;}
    const v=cv([...part.byDay.values()]);
    add(item,v,pct(v),part.unit+' · '+part.byDay.size+' 个订货日');
   }
  }
  if(mode==='regular'){
   if(n<6){insufficient++;continue;}
   const dates=[...r.dates].sort(),gaps=dates.slice(1).map((d,k)=>daysBetween(dates[k],d));
   const v=cv(gaps);
   add(item,v,pct(v),`${gaps.length} 段间隔 · ${Math.min(...gaps)} 至 ${Math.max(...gaps)} 天`);
  }
 }
 ranked.sort((a,b)=>(mode==='regular'?1:-1)*(a.value-b.value)||b.r.coverage.size-a.r.coverage.size);
 const max=mode==='rate'?1:Math.max(0,...ranked.map(x=>x.value));
 let place=0;
 function card({r,i,value,label,hint},index){
  if(!index||value!==ranked[index-1]?.value)place=index+1;
  const width=max&&value?100*value/max:0;
  return `<button type="button" class="rk-entry" data-index="${i}">
   <span class="rk-index">${value==null?'–':place}</span>
   <span class="rk-cell"><span class="rk-head">${title(r.p)}<strong>${esc(label)}</strong></span>
    ${value==null?'':`<span class="rk-track"><i style="width:${width}%"></i></span>`}
    <small>${esc(hint)}</small></span>
   </button>`;
 }
 const explanation={
  days:'同日多单只算一天',rate:'订货天数 ÷ 实际覆盖天数',quantity:'只列订过所选单位的商品 · 未换算包装规格',
  idle:'截至所选末日 · 仅看期内记录',growth:'仅比较相同单位的总量 · 未换算包装规格',decline:'仅比较相同单位的总量 · 未换算包装规格',
  variation:'按单位分列 · 变异系数越大，数量波动越大',regular:'间隔变异系数越小，订货越规律'
 }[mode];
 return chooser+`<p class="rk-note">${explanation}${insufficient?`<br>${insufficient} 项不足 ${mode==='regular'?6:5} 个订货日，暂不排名。`:''}${excluded?`<br>${excluded} 项${changes?'缺少可比数量或上期为零':mode==='quantity'?'未覆盖或没有该单位记录':'未覆盖'}，未列入。`:''}</p>`+
 (ranked.length?`<div class="rk-group">${ranked.map(card).join('')}</div>`:unranked.length?'':empty('暂无符合条件的排名'))+
 (unranked.length?`<p class="rk-note">${changes?'上期已盘但未订 · 不计涨幅':'期内盘过但未订 · 无法推断上次日期'}</p><div class="rk-group">${unranked.map(card).join('')}</div>`:'');
}
function render({tab,rows,prior,rank='',unit=''}){
 return tab==='compare'?compare(rows,prior,unit):ranking(rows,prior,rank,unit);
}
const css=`
.ranks{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.ranks .rk-config,.ranks .rk-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
.ranks .rk-config{margin:10px 0 0}
.ranks select{flex:1;min-width:0;min-height:44px}
.ranks .rk-note,.ranks .rk-empty,.ranks small{font-size:13px;line-height:1.55;color:var(--muted,#534e48);font-weight:400}
.ranks .rk-note{margin:8px 0 12px}
.ranks .rk-empty{padding:22px 16px;text-align:center;background:white;border-radius:16px}
.ranks .rk-pair,.ranks .rk-group{margin-bottom:10px;background:#fff;border-radius:16px;overflow:hidden}
.ranks .rk-entry,.ranks .rk-pair{width:100%;text-align:left;border:none;color:var(--ink,#1c1917);font-size:16px;overflow-wrap:anywhere;padding:14px;background:white;display:block;line-height:1.35}
.ranks .rk-entry{display:flex;gap:10px;border-radius:0;padding-left:10px}
.ranks .rk-group,.ranks .rk-pair,.ranks .rk-empty{border:1px solid var(--line,#e4ddd8)}
.ranks .rk-entry+.rk-entry{border-top:1px solid var(--line,#e4ddd8)}
.ranks .rk-entry:active,.ranks .rk-pair:active{background:var(--tint)}
.ranks .rk-index{display:grid;place-items:center;align-self:flex-start;flex:none;min-width:28px;min-height:28px;padding:2px;border-radius:9px;background:var(--band,#f7f4f2);font-weight:750;font-size:14px;color:var(--muted,#534e48)}
.ranks .rk-cell{min-width:0;flex:1}
.ranks .rk-title{font-weight:600;min-width:0}
.ranks small{display:block}
.ranks .rk-head strong{max-width:46%;color:#404049;text-align:right}
.ranks .rk-entry strong,.ranks .rk-head .rk-up{color:var(--red,#bb1827)}
.ranks .rk-head .rk-down{color:var(--chart)}
.ranks .rk-line{font-size:13px;align-items:center;gap:9px;display:flex;margin:10px 0;color:#54545c}
.ranks .rk-line b{width:34%;text-align:right;color:#25252e}
.ranks .rk-track{display:block;flex:1;overflow:hidden;background:#ededf2;height:6px;border-radius:5px;margin:9px 0}
.ranks .rk-line .rk-track{margin:0;height:9px}
.ranks .rk-track i{display:block;height:100%;background:var(--red,#bb1827);border-radius:5px}
.ranks .rk-base .rk-track i{background:var(--chart)}
`;
module.exports={render,css};
