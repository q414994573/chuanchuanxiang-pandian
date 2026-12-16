'use strict';
const Flow=require('./count-flow.cjs'),Period=require('./period.cjs');
const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',close:'M6 6l12 12M6 18L18 6',
 refresh:'M20 5v5h-5M20 10a8 8 0 1 0-.6 6',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 calendar:'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM3 10h18M8 3v4M16 3v4M8 15h2M14 15h2',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5M12 8v.2',
 down:'M6 9l6 6 6-6'
};
const icon=key=>`<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${paths[key]}"/></svg>`;
const help=(label,text)=>`<button type="button" class="info" aria-label="${E(label)}的说明" data-label="${E(label)}" data-help="${E(text)}">${icon('info')}</button>`;
const select=(key,options,val,title)=>`<select name="${key}" id="${key}" aria-label="${E(title)}">${options.map(([v,t,disabled])=>`<option value="${E(v)}" ${v===val?'selected':''} ${disabled?'disabled':''}>${E(t)}</option>`).join('')}</select>`;
const statusLabels={ordered:'有过订货',zero:'盘过未订',outside:'未覆盖',absent:'目录未见'};
const statuses=[['','全部状态'],...Object.entries(statusLabels)];
const modes=[['week','按周'],['month','按月'],['lastWeek','上周'],['lastMonth','上月'],['7','近 7 天'],['28','近 28 天'],['90','近 90 天'],['year','本年'],['custom','自定义日期']];
const sorts=[['','订货天数优先'],['rateDesc','频率从高到低'],['rateAsc','频率从低到高'],['daysDesc','天数从多到少'],['gapDesc','平均间隔最长'],['idle','距上次订货最久'],['growth','增幅从高到低'],['decline','增幅从低到高'],['variance','数量波动最大'],['catalog','商品目录顺序']];
const choices={
 activity:['订货频率分组','至少盘到 5 天才分组。高频为 70% 及以上，中频为 30% 至不足 70%，低频不足 30%。可用下面的百分比自行限定。',[['','全部'],['high','高频'],['medium','中频'],['low','低频'],['insufficient','覆盖不足 5 天']]],
 variation:['数量波动','同单位至少订了 5 天，用各订货日合计的总体标准差除以平均数。≤20% 为稳定，超过 20% 到 50% 为一般，超过 50% 为较大。多单位请先选单位。',[['','全部'],['steady','稳定'],['normal','一般'],['large','较大']]],
 trend:['两期变化','按同一商品、同一单位的订货总量判断。对比期盘过未订，本期有量也算增长，不计算涨幅。未覆盖或单位不一致不推断变化。',[['','全部'],['up','增长'],['flat','持平'],['down','下降']]],
 recent:['最后订货日','从所选末日往回数，包含末日。只查所选日期和星期，不推断区间外的订货日。',[['','不限'],['7','近 7 天内'],['14','近 14 天内'],['30','近 30 天内'],['older30','距末日超过 30 天']]]
};
const ranges=[['rate','订货频率 (%)','实际订过的天数 ÷ 纳入盘货范围的天数，筛选用未四舍五入的结果。',100],['days','订货天数','同一天即使多张单、多种单位，也只计一天。',null],['gap','平均间隔 (天)','至少两个订货日。选星期后，只在符合条件的订货日之间计算自然日间隔。',null]];
const weekdays=[1,2,3,4,5,6,0].map(n=>[n,'周'+'日一二三四五六'[n]]);
const categories=Flow.CATS.map(([k,,label])=>[k,label]);
const checkList=(key,options,chosen)=>`<div class="checks ${key}">${options.map(([v,t])=>`<label><input name="${key}" value="${v}" type="checkbox" ${chosen.includes(v)?'checked':''}><span>${t}</span></label>`).join('')}</div>`;
const defaults=()=>({cats:[],weekdays:[],query:'',unit:'',sort:'',status:'',activity:'',variation:'',trend:'',recent:'',rateMin:'',rateMax:'',gapMin:'',gapMax:'',daysMin:'',daysMax:''});
function form(f,units){
 return `<div class="subhead">分类 ${help('分类与星期','同一栏选多个，满足任意一个即可。不同栏必须同时满足。全不选代表不限。星期按韩国营业日计算，临时追加的商品分类以定稿时的范围为准。')}</div>
 ${checkList('cats',categories,f.cats)}
 <div class="subhead">星期</div>${checkList('weekdays',weekdays,f.weekdays)}
 <div class="subhead">本期订过的单位 ${help('计量单位','仅保留本期订过这一单位的商品，数量只看该单位。订货天数和频率按整件商品计算。看减少到零的商品时请选全部单位。')}</div>
 ${select('unit',[['','全部单位'],...units.map(x=>[x,x])],f.unit,'计量单位')}
 <div class="twocol">${Object.entries(choices).map(([k,[title,h,opts]])=>`<div><div class="subhead">${title}${help(title,h)}</div>${select(k,opts,f[k],title)}</div>`).join('')}</div>
 ${ranges.map(([key,t,h,max])=>`<div class="subhead">${t}${help(t,h)}</div><div class="twocol">${['Min','Max'].map((side,i)=>`<input type="number" inputmode="${key==='days'?'numeric':'decimal'}" min="0" ${max?'max="'+max+'"':''} step="${key==='days'?'1':'any'}" placeholder="${i?'最大':'最小'} · 含" name="${key+side}" aria-label="${t+(i?'最大':'最小')}" value="${E(f[key+side])}">`).join('')}</div>`).join('')}
 <p class="note">留空代表不限。多单位商品本期盘过未订时，选全部单位可查下降至零。其他变化或波动请指定单位。</p>`;
}
function chips(f){
 const tags=[];
 const add=(k,v,t)=>tags.push(`<button data-remove="${k}" data-value="${E(v)}" aria-label="移除${E(t)}">${E(t)}${icon('close')}</button>`);
 for(const [key,options] of [['cats',categories],['weekdays',weekdays]])for(const [v,t] of options)if(f[key].includes(v))add(key,v,t);
 for(const [key,[,,options]] of Object.entries(choices))if(f[key])add(key,'',options.find(([v])=>v===f[key])[1]);
 for(const [k,t] of ranges)if(f[k+'Min']||f[k+'Max'])add(k,'',t+' '+(f[k+'Min']||'0')+' – '+(f[k+'Max']||'不限'));
 if(f.unit)add('unit','',f.unit);
 return tags;
}
const dateField=(name,v,now,label)=>`<input type="date" name="${name}" aria-label="${label}" min="${Period.start}" max="${now}" value="${E(v)}">`;
module.exports={E,icon,help,select,statusLabels,statuses,modes,sorts,defaults,form,chips,dateField,ranges,categories};
