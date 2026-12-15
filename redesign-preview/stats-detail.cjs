'use strict';
const Names=require('./product-names.cjs');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNumber=d=>Date.parse(d+'T00:00:00Z')/86400000;
const date=i=>new Date(i*86400000).toISOString().slice(0,10);
const weekday=d=>new Date(d+'T00:00:00Z').getUTCDay();
const letters='日一二三四五六';
const label=d=>d.slice(5).replace('-','/')+' 周'+letters[weekday(d)];
const num=(x,n=2)=>x>0&&x<10**-n?'<'+(10**-n).toFixed(n):String(+x.toFixed(n));
const pct=(n,total)=>total?(n<total&&n/total>.999?'>99.9':num(100*n/total,1))+'%':'—';
const qty=n=>String(n/1000);
const {help,icon,statusLabels}=require('./stats-controls.cjs');
const {productStatus}=require('./stats-filters.cjs');
function metric(title,value,text){
 return `<div><span>${title}${help(title,text)}</span><b>${esc(value)}</b></div>`;
}
function interval(dates){
 if(dates.length<2)return '<p>至少需要两个订货日才能计算间隔。</p>';
 const gaps=dates.slice(1).map((d,i)=>dayNumber(d)-dayNumber(dates[i]));
 const span=dayNumber(dates.at(-1))-dayNumber(dates[0]),avg=span/gaps.length;
 const sd=Math.sqrt(gaps.reduce((n,g)=>n+(g-avg)**2,0)/gaps.length);
 return `<div class="sd-metrics">${metric('平均间隔',num(avg)+'天',`所选订货日从 ${dates[0]} 到 ${dates.at(-1)}，相隔 ${span} 个自然日。除以 ${gaps.length} 个间隔，平均 ${num(avg)} 天。同日多单只计一天。`)}
 ${metric('最短至最长',Math.min(...gaps)+'–'+Math.max(...gaps)+'天',`比较所选 ${dates.length} 个订货日之间的相邻间隔，共 ${gaps.length} 个。计入中间未盘货的自然日。`)}
 ${metric('间隔波动',gaps.length>=5?pct(sd,avg):'—',gaps.length>=5?`这 ${gaps.length} 个间隔的总体标准差为 ${num(sd)} 天，除以平均间隔得到 ${pct(sd,avg)}。比例越小，订货间隔越一致。`:`只有 ${gaps.length} 个间隔，至少需要 5 个才能比较波动。`)}
 </div>`;
}
// Used only when this unit has no daily quantity. An order in a different
// unit is neither a zero nor a missing observation.
const dailyLabels={...statusLabels,empty:'无定稿',ordered:'其他单位'};
function dailyStatus(r,data,d){
 return data.ordered.has(d)?productStatus(r,d):'empty';
}
function sourceRows(sources,unit){
 const render=s=>`<div class="sd-origin"><span>单号 ${esc(s.id)} · 第 ${esc(s.revision)} 版</span><b>${s.n?qty(s.n)+esc(s.unit):statusLabels.zero}</b></div>`;
 if(!unit)return sources.map(render).join('');
 const included=[],other=[],zero=[];
 for(const s of sources){
  if(!s.n)zero.push(s);
  else if(s.unit===unit)included.push(s);
  else other.push(s);
 }
 const group=(rows,title)=>rows.length?`<div class="sd-sources"><p>${title}</p>${rows.map(render).join('')}</div>`:'';
 return group(included,'计入当天合计')+group(other,'其他单位 · 未计入合计')+
  (other.length||included.length?group(zero,'未订的定稿单'):zero.map(render).join(''));
}
function calendar(r,data,units,days,{month,day,today,unit}){
 const from=data.days[0],end=data.days.at(-1),allowed=new Set(days);
 const has=d=>units.some(u=>u.byDay.has(d));
 const initial=month||day||days.filter(has).at(-1)||days.at(-1)||end;
 const first=(initial<from?from:initial>end?end:initial).slice(0,7)+'-01';
 const prev=date(dayNumber(first)-1).slice(0,7)+'-01';
 const next=date(dayNumber(first)+31).slice(0,7)+'-01';
 const inMonth=days.filter(d=>d>=first&&d<next);
 const selected=inMonth.includes(day)?day:inMonth.filter(has).at(-1)||inMonth.at(-1);
 const max=units.length===1?Math.max(0,...units[0].byDay.values()):0;
 const amounts=d=>units.filter(u=>u.byDay.has(d)).map(u=>({value:u.byDay.get(d),unit:u.unit}));
 const full=d=>amounts(d).map(a=>qty(a.value)+a.unit).join(' · ')||dailyLabels[dailyStatus(r,data,d)];
 const symbols={empty:'空',outside:'—',absent:'缺',ordered:'另',zero:'0'};
 const cells=Array((weekday(first)+6)%7).fill('<span></span>');
 for(let i=dayNumber(first);i<dayNumber(next);i++){
  const d=date(i),active=allowed.has(d),a=amounts(d),n=a[0]?.value;
  const text=!active?'':!n?symbols[dailyStatus(r,data,d)]:a.length>1?'多种':qty(n)+(units.length>1?a[0].unit:'');
  const width=n?(max?Math.max(9,n/max*100):100):0;
  const desc=active?full(d):d>today?'未来日期':d<from||d>end?'统计期外':'已筛除';
  cells.push(`<button class="sd-cell" ${active?'data-day="'+d+'"':'disabled'} aria-label="${d} ${esc(desc)}" ${d===today?'aria-current="date"':''} aria-pressed="${d===selected}"><b>${+d.slice(8)}</b><span>${esc(text)}</span><i style="width:${width}%"></i></button>`);
 }
 const sources=selected?r.sources?.get(selected)||[]:[];
 return `<div class="sd-card sd-cal" id="stats-calendar">
 <div class="sd-month"><strong>${first.slice(0,4)} 年 ${+first.slice(5,7)} 月</strong>${help('订货月历','红色为今天，浅绿色为选中日期。点日期可核对当日定稿单。0 表示实际盘到但未订，横线表示未纳入盘货，空表示没有定稿，缺表示目录未见。灰色日期超出范围或已筛除。翻月不会改变上方总量。')}
 <button aria-label="上个月" data-month="${prev}" ${first<=from?'disabled':''}>${icon('back')}</button>
 <button aria-label="下个月" data-month="${next}" ${next>end?'disabled':''}>${icon('next')}</button></div>
 <div class="sd-grid">${Array.from('一二三四五六日',x=>'<small>'+x+'</small>').join('')}${cells.join('')}</div>
 <p>${max?'线越长，订量越大（'+esc(units[0].unit)+'）。':units.length?'多种单位分开看。':''}点日期查来源。</p>
 <p>0 盘过未订 · — 未覆盖 · 空 无定稿 · 缺 目录未见${unit?' · 另 其他单位':''}</p>
 <div id="stats-source">${selected?`<div class="sd-line"><b>${label(selected)}</b><strong>${esc(full(selected))}</strong></div>
 ${sourceRows(sources,unit)}`:'本月没有符合筛选条件的日期'}</div>
 </div>`;
}
function trend(values,high,days,unit){
 const xy=(n,i)=>[days.length===1?150:4+i*292/(days.length-1),84-76*n/high];
 let path='',points='',connected=false;
 days.forEach((day,i)=>{
  const n=values.get(day);
  if(n==null){connected=false;return;}
  const [x,y]=xy(n,i);
  path+=(connected?'L':'M')+x.toFixed(2)+' '+y.toFixed(2);
  points+='<circle cx="'+x+'" cy="'+y+'" r="'+(days.length>60?1.25:2.6)+'"/>';
  connected=true;
 });
 return `<h3>每日数量${help('每日数量',`纵轴从 0 到 ${qty(high)}${unit}。同日同单位多单合并，已盘未订为 0。未覆盖、筛除、无记录或只订其他单位会断开，避免把未知当成 0。`)}</h3>
 <small>${qty(high)}${esc(unit)}</small>
 <svg viewBox="0 0 300 90" width="100%" role="img" aria-label="每日订货数量，具体数值见每日明细">
 <path d="M0 8H300M0 46H300M0 84H300" stroke="#e2e5e7" stroke-dasharray="3 3"/>
 <path d="${path}" stroke="var(--chart)" stroke-width="1.9" fill="none" stroke-linejoin="round"/><g fill="var(--chart)">${points}</g></svg>
 <div class="sd-line"><small>${days[0]}</small><small>${days.at(-1)}</small></div>`;
}
// Calendar buckets are independent of isolated missing days. Never fill a
// bucket with zero if it contains no known quantity (or covered zero).
function grouped(values,days,unit){
 if(days.length<14)return '';
 const monthly=days.length>100, buckets=new Map();
 for(const day of days){
  const offset=(weekday(day)+6)%7;
  const key=monthly?day.slice(0,7):date(dayNumber(day)-offset);
  if(!buckets.has(key))buckets.set(key,{first:day,last:day,sum:null});
  const b=buckets.get(key);b.last=day;
  if(values.has(day))b.sum=(b.sum||0)+values.get(day);
 }
 const list=[...buckets.values()],max=Math.max(1,...list.map(b=>b.sum||0));
 const type=monthly?'月':'周';
 return `<h3>按${type}合计${help('按'+type+'合计','按自然'+type+'分组，首尾只计所选时段，按当前星期筛选。只统计有记录的数量，横线表示没有可用记录。点日期段可查看该段最后一天的月历。')}</h3>
 <div class="sd-ledger sd-buckets">${list.map(b=>`<button class="bar" data-day="${b.last}"><span>${monthly?b.first.slice(0,7):b.first.slice(5)+'–'+b.last.slice(5)}</span><i><em style="width:${100*(b.sum||0)/max}%"></em></i><b>${b.sum===null?'—':qty(b.sum)+esc(unit)}</b></button>`).join('')}</div>`;
}
function weekdaysView(u,r,days){
 const week=Array.from('一二三四五六日',name=>({name,sum:0,n:0,covered:0}));
 for(const d of days){
  const w=week[(weekday(d)+6)%7];
  if(r.coverage.has(d))w.covered++;
  if(u.byDay.has(d)){w.n++;w.sum+=u.byDay.get(d);}
 }
 const max=Math.max(...week.map(w=>w.sum),1);
 return `<h3>星期分布${help('星期分布',`柱高表示按星期合计的订购数量（${u.unit}）。订货率以订过该单位的天数除以商品实际纳入盘货的天数。没有覆盖时显示横线。`)}</h3>
 <div class="sd-week">${week.map(w=>`<div class="bar"><b>${w.covered?qty(w.sum):'—'}</b><i><em style="height:${100*w.sum/max}%"></em></i>周${w.name}</div>`).join('')}</div>
 <details><summary>各星期的订货率与平均数量（${esc(u.unit)}）</summary>
 <div class="sd-weekrow"><span>星期</span><span>订货 / 覆盖</span><span>订货率</span><span>每覆盖日</span></div>
 ${week.map(w=>`<div class="sd-weekrow"><b>周${w.name}</b><span>${w.n} / ${w.covered}</span><span>${esc(pct(w.n,w.covered))}</span><span>${w.covered?esc(num(w.sum/1000/w.covered,3)+u.unit):'—'}</span></div>`).join('')}</details>`;
}
function unitView(r,data,u,days,filtered,index){
 const {unit,sum,byDay}=u;
 const sorted=[...byDay.values()].sort((a,b)=>a-b);
 const n=sorted.length,low=sorted[0],high=sorted.at(-1),avg=sum/n;
 const median=(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2;
 const counts=new Map();
 sorted.forEach(x=>counts.set(x,(counts.get(x)||0)+1));
 const most=Math.max(...counts.values());
 const tied=counts.size>1&&[...counts.values()].every(x=>x===most);
 const modes=[...counts].filter(([,times])=>times===most).map(([x])=>qty(x)+unit);
 const sd=Math.sqrt(sorted.reduce((s,x)=>s+(x-avg)**2,0)/n);
 const values=new Map(byDay);
 for(const d of days)if(dailyStatus(r,data,d)==='zero')values.set(d,0);
 const peaks=x=>days.filter(d=>byDay.get(d)===x).map(d=>days[0].slice(0,4)===days.at(-1).slice(0,4)?d.slice(5).replace('-','/'):d).join('、');
 const period=data.days.length;
 return `<section class="sd-card"><div class="line"><h2>合计 ${qty(sum)}${esc(unit)}</h2><button class="sd-open" data-ledger="${index}">查看明细${icon('next')}</button></div>
 <p>按 ${n} 个订货日统计，同日同单位合计。</p>
 <div class="sd-metrics">
 ${metric('订货日均',num(avg/1000,3)+unit,`订过该单位的 ${n} 天共订了 ${qty(sum)}${unit}，除以 ${n} 得到 ${num(avg/1000,3)}${unit}，未订的日期不参加计算。`)}
 ${metric('中位数',num(median/1000,4)+unit,`把 ${n} 天的订购量从小到大排列，${n%2?'取正中间的值':'取中间两个数的平均值'}，得到 ${num(median/1000,4)}${unit}。`)}
 ${metric('最常订',most===1?'无重复':tied?'无明显众数':modes.length>1?`${modes.length} 种并列`:modes[0],most===1?`${n} 个订货日的数量都没有重复，无法挑出最常订的数量。`:tied?'每种订购数量出现的次数相同，没有最突出的数量。':`${modes.join('、')} 各出现 ${most} 天，是订货日数量的众数。`)}
 ${metric('数量波动',n>=5?pct(sd,avg):'—',n>=5?`这 ${n} 天的总体标准差是 ${num(sd/1000,3)}${unit}，除以平均值后为 ${pct(sd,avg)}。比例越小，订购量越接近平均值。`:`只有 ${n} 个订货日，至少需要 5 个才能比较数量波动。`)}
 ${metric('覆盖日均',num(sum/1000/r.coverage.size,3)+unit,`${qty(sum)}${unit}除以实际盘到商品的 ${r.coverage.size} 天，包含未订日。仅合计这一单位，其他单位没有换算。`)}
 ${!filtered&&r.units.size===1&&r.present.size===data.ordered.size?metric('每'+unit+'对应',num(period*1000/sum)+'天',`所选 ${period} 个自然日除以 ${qty(sum)}${unit}，平均每${unit}对应 ${num(period*1000/sum)} 天。只描述订货节奏，不能据此推断实际消耗。`):''}
 </div>
 <details><summary>最高 ${qty(high)}${esc(unit)} · 最低 ${qty(low)}${esc(unit)}</summary>
 <p>只比较订过该单位的日期。</p>
 <p>${high===low?'相同数量':'最高'} · ${peaks(high)}</p>${high===low?'':'<p>最低 · '+peaks(low)+'</p>'}</details>
 ${grouped(values,days,unit)}
 ${trend(values,high,data.days,unit)}
 ${weekdaysView(u,r,days)}
 <details class="sd-ledger"><summary>每日明细 · 点日期查来源</summary>
 ${days.slice().reverse().map(d=>`<button class="bar" data-day="${d}"><span>${label(d)}</span><i><em style="width:${100*(byDay.get(d)||0)/high}%"></em></i><b>${byDay.has(d)?qty(byDay.get(d))+esc(unit):dailyLabels[dailyStatus(r,data,d)]}</b></button>`).join('')}</details></section>`;
}
function detail(r,data,opts={}){
 const {unit,weekdays}=opts;
 const filtered=!!weekdays?.size&&weekdays.size<7;
 const days=filtered?data.days.filter(d=>weekdays.has(weekday(d))):data.days;
 const units=[...r.units.values()].filter(u=>(!unit||unit===u.unit)&&u.byDay.size);
 const dates=days.filter(d=>r.dates.has(d));
 const total=r.coverage.size,n=dates.length;
 const rate=pct(n,total);
 const info=total?`在实际盘到该商品的 ${total} 天里，有 ${n} 天订了这件商品，订货率为 ${rate}。同日多单或多个单位都只计一天。`:'没有覆盖这件商品的定稿单，无法计算订货率。';
 return `<div class="sd-card">
 <div class="sd-hero">
 <div><strong>${esc(Names.large(r.p))}</strong><small>${esc(Names.small(r.p))}</small>
 <div class="sd-total">${units.map(u=>qty(u.sum)+esc(u.unit)).join(' · ')||(data.count===0?'无定稿':dailyLabels[productStatus(r)])}</div></div>
 <div class="sd-ring" style="--filled:${total?n/total*100:0}%"><span>${esc(rate)}</span></div>
 </div>
 <div class="sd-line">订货率${help('订货率',info)}<span>订了 ${n} 天 / 覆盖 ${total} 天</span></div>
 ${unit?'<p>只合计「'+esc(unit)+'」。订货天数、频率和间隔包含全部单位。</p>':''}
 ${interval(dates)}
 </div>
 ${calendar(r,data,units,days,opts)}
 ${units.map((u,i)=>unitView(r,data,u,days,filtered,i)).join('')}`;
}

const css=`
.detail{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.detail .sd-card{border:1px solid var(--line,#e4ddd8);border-radius:16px;background:var(--paper,#fff);padding:14px;margin:10px 0}
.detail .sd-line,.detail .sd-month,.detail .sd-origin,.detail .sd-hero{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0}
.detail .sd-line{font-size:14px}
.detail .sd-line span,.detail .sd-month strong{flex:1}
.detail .sd-line span{text-align:right}
.detail .sd-hero{gap:12px;margin-bottom:10px}
.detail .sd-hero strong{display:block;font-size:21px;letter-spacing:-.4px}
.detail .sd-total{color:var(--red,#bb1827);font-size:24px;font-weight:750}
.detail .sd-ring{display:grid;place-items:center;flex:0 0 80px;height:80px;background:conic-gradient(var(--chart) var(--filled),#e5efee 0);border-radius:50%}
.detail .sd-ring span{width:64px;height:64px;display:grid;place-items:center;background:white;border-radius:50%;font-size:15px;font-weight:720;color:#075e5b}
.detail .sd-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--line,#e4ddd8);margin-top:8px;padding-top:7px;gap:5px 2px}
.detail .sd-metrics span{display:flex;align-items:center;font-size:13px;color:var(--muted,#534e48);min-height:44px;line-height:1.25}
.detail .sd-metrics .info{margin-inline:-4px;flex-shrink:0}
.detail .sd-metrics b{display:block;font-size:16px}
.detail .sd-cal{padding:9px 10px 12px}
.detail .sd-month{font-size:18px;padding-left:5px;gap:0}
.detail .sd-month button[data-month]{background:none;border:0;min-width:44px;padding:0;color:var(--red,#bb1827);display:grid;place-items:center}
.detail .sd-grid,.detail .sd-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center}
.detail .sd-grid small{padding:7px 0}
.detail .sd-cell{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;min-width:0;background:none;border:0;border-top:1px solid #efeff2;border-radius:0;color:var(--ink,#1c1917);padding:5px 1px 6px;gap:1px;line-height:1.2}
.detail .sd-cell[aria-pressed=true]{color:var(--ink,#1c1917);background:#e4f5f2;border-radius:10px;border-color:transparent}
.detail .sd-cell:disabled,.detail .sd-month button:disabled{color:#a6a099;opacity:1}
.detail .sd-cell b{width:28px;height:28px;font-weight:500;font-size:16px;line-height:28px;border-radius:50%}
.detail .sd-cell[aria-pressed=true] b{color:#fff;background:var(--chart)}
.detail .sd-cell[aria-current=date] b{color:#fff;background:var(--red,#bb1827)}
.detail .sd-cell span{font-weight:500;font-size:12px;min-height:15px;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.detail .sd-cell i{height:3px;border-radius:4px;background:var(--chart)}
.detail #stats-source{padding:10px 12px;background:#f3f7f7;border-radius:12px}
.detail #stats-source strong{color:#086c68}
.detail .sd-sources p{font-weight:650;margin:10px 0 0}
.detail .sd-sources+.sd-sources{margin-top:12px}
.detail .sd-origin{font-size:13px;border-top:1px solid #dfe6e6;margin-top:7px;padding-top:7px}
.detail .sd-origin span{color:#515b63;flex:1}
.detail p,.detail small{font-size:13px;color:var(--muted,#534e48);line-height:1.5}
.detail p{margin:8px 1px}
.detail h2,.detail h3{font-size:19px;margin:0}
.detail h3{font-size:17px;margin:16px 0 4px}
.detail svg[role=img]{display:block;width:100%;height:auto}
.detail .sd-week{margin:12px 0}
.detail .sd-week .bar{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:6px;font-size:13px;color:#54555c}
.detail .sd-week .bar b{font-size:12px;color:var(--ink,#1c1917);max-width:100%}
.detail .sd-week .bar i{display:flex;align-items:flex-end;height:78px;width:45%;background:#f3f4f6;border-radius:4px}
.detail .sd-week em,.detail .sd-ledger em{display:block;width:100%;height:100%;border-radius:4px;background:var(--chart)}
.detail .sd-weekrow{display:grid;grid-template-columns:1fr 2fr 1.5fr 2fr;gap:4px;text-align:right;font-size:13px;margin:8px 0}
.detail .sd-weekrow>:first-child{text-align:left}
.detail details{margin-top:10px;border-top:1px solid var(--line,#e4ddd8)}
.detail summary{cursor:pointer;padding:12px 0 4px;min-height:44px;color:var(--red,#bb1827);font-size:14px;font-weight:600}
.detail .sd-ledger .bar{width:100%;display:grid;grid-template-columns:6em 1fr 5.5em;align-items:center;text-align:left;gap:8px;background:none;border:0;padding:4px 0;font-size:14px;font-weight:400}
.detail .sd-ledger .bar i{height:7px;background:#f2f2f7;border-radius:4px}
.detail .sd-ledger .bar b{text-align:right}
.detail .sd-buckets .bar{grid-template-columns:7.5em 1fr 5em;font-size:13px}
@media(max-width:360px){.detail .sd-metrics span{font-size:12px}.detail .sd-metrics .info{margin-inline:-4px;min-width:36px;width:36px}.detail .sd-cal{padding-inline:6px}.detail .sd-card:not(.sd-cal){padding:12px}}
`;
module.exports={detail,css};
