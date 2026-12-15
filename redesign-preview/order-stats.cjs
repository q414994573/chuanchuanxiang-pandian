'use strict';
const Data=require('./stats-data.cjs'),Period=require('./period.cjs'),Names=require('./product-names.cjs');
const {today,shift,range,report,fetchRange}=Data;
const {windowFor,datesOK}=require('./stats-period.cjs');
const {filterRows,metrics}=require('./stats-filters.cjs');
const {E,help,select,statuses,modes,sorts,defaults,form,chips,dateField,ranges,categories}=require('./stats-controls.cjs');
const Detail=require('./stats-detail.cjs'),Rank=require('./stats-rank.cjs');
const css=require('./stats-styles.cjs')+Detail.css+Rank.css;
const dayText=d=>d.replaceAll('-','.');
const span=w=>dayText(w.from)+' – '+dayText(w.to);
const compareNeeded=(tab,rank,f)=>tab==='compare'||(tab==='rank'&&['growth','decline'].includes(rank))||
 !!f.trend||(tab==='products'&&['growth','decline'].includes(f.sort));
const filterIcon='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 5h6m4 0h6M2 15h2m4 0h10"/><circle cx="10" cy="5" r="2"/><circle cx="6" cy="15" r="2"/></svg>';
function open({api,products,valid,feedback}){
 document.querySelector('#ccx-order-stats')?.close();
 const box=document.createElement('dialog');box.id='ccx-order-stats';box.setAttribute('aria-label','订货统计');
 box.style.cssText='position:fixed;inset:0;width:100%;height:100%;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:#f5f5f7;overflow:auto;overscroll-behavior:contain';
 const host=document.createElement('div');box.append(host);
 const ui=host.attachShadow({mode:'open'});
 document.body.append(box);
 const get=s=>ui.querySelector(s),active=()=>box.open&&valid();
 let spec={mode:'month',anchor:today()},tab='products',rank='days',f=defaults();
 let data,prior,w,raw,previous,selected=null,month='',day='',seq=0,scroll=0,focusBefore,layer,ready=false;
 const filteredWeek=()=>new Set(f.weekdays);
 const units=()=>[...new Set([...data.items.flatMap(r=>[...r.units.keys()]),...(f.unit?[f.unit]:[])])].sort();
 const categoryName=()=>!f.cats.length?'全部分类':f.cats.length>1?'分类 × '+f.cats.length:categories.find(([k])=>k===f.cats[0])?.[1];
 const header=()=>`<header><div class="inner">${selected===null?'<b>订货统计</b>':'<button data-go="list">‹ 返回</button><b>商品详情</b>'}<button data-go="refresh">刷新</button><button data-go="close">关闭</button></div></header>`;
 const frame=body=>{
  layer=null;
  ui.innerHTML=`<style>${css}</style><div id="base">${header()}<main>${body}</main></div><div id="shade"></div><div id="explain"></div>`;
  box.style.overflow='auto';
 };
 function periodBar(){
  const {mode,anchor}=spec,now=today();
  const opts=modes.map(([k,t])=>[k,k===mode&&['week','month'].includes(k)?'更多时段':t,k==='lastWeek'?range(now,'week').start<=Period.start:k==='lastMonth'?range(now,'month').start<=Period.start:false]);
  const week=mode==='week';
  return `<div class="control"><button data-go="week" aria-pressed="${week}">按周</button><button data-go="month" aria-pressed="${mode==='month'}">按月</button>${select('period',opts,mode,'统计时段')}<button data-go="now">${week?'本周':mode==='month'?'本月':'今天'}</button></div>
  ${week||mode==='month'?`<div class="control"><button data-go="prev" ${w.period.start<=Period.start?'disabled':''}>上${week?'周':'月'}</button>${dateField('anchor',anchor,now,'选择期间内任意一天')}<button data-go="next" ${w.period.next>now?'disabled':''}>下${week?'周':'月'}</button></div>`:''}
  <div class="line periodbar"><div>${span(w)}${w.clipped?'<br>已从正式起点截取':''}</div>${mode==='custom'?'<button class="plain" data-go="custom">更改</button>':''}${help('统计范围','按韩国营业日，从 2026 年 12 月 13 日起。自然周从周一开始，当前周、月和本年只统计到今天。近 7、28、90 天包含今天。切换时段会重置对比期。')}</div>`;
 }
 function priorBar(){
  if(!compareNeeded(tab,rank,f))return '';
  return `<div class="line cmp"><span>${w.prior?'上期　'+span(w.prior):'上期早于统计起点'}${!prior?.count?' · 无可比定稿':''}</span><button class="plain" data-go="compareDates">更改对比</button></div>`;
 }
 function drawRows(){
  const list=get('#rows');
  if(!list)return;
  const rows=filterRows(data,prior,f);
  get('#total').textContent=rows.length+' 样';
  if(tab!=='products'){
   list.innerHTML=Rank.render({tab,rank,rows,prior:prior?.count?prior:null,unit:f.unit});return;
  }
  list.innerHTML=rows.length?'<div class="items">'+rows.map(({r,i})=>{
   const m=metrics(r),name=Names.small(r.p);
   const quantity=[...r.units.values()].filter(u=>!f.unit||u.unit===f.unit).map(u=>u.sum/1000+E(u.unit)).join(' · ');
   const level=({low:'低频',medium:'中频',high:'高频'})[m.activity];
   const rate=m.rate==null?'':`<i class="freq" style="--rate:${m.rate}%"></i>${m.rate>0&&m.rate<0.1?'&lt;0.1':m.rate>99.9&&m.rate<100?'&gt;99.9':+m.rate.toFixed(1)}%`;
   return `<button class="row" data-index="${i}"><span><b>${E(Names.large(r.p))}</b>${name?'<small>'+E(name)+'</small>':''}<small>${m.rate==null?'没有可算的订货率':('订 '+m.days+' 天 / 覆盖 '+r.coverage.size+' 天')}</small></span>
     <span class="right"><strong class="${quantity?'':'muted'}">${quantity||({absent:'目录未见',outside:'未覆盖',zero:'未订'})[m.status]} ›</strong><small>${rate}</small>${level?'<small>'+level+'</small>':''}</span></button>`;
  }).join('')+'</div>':'<p class="empty">没有符合这些条件的商品。可移除部分筛选条件。</p>';
 }
 function show(){
  if(!ready)return;
  if(selected!==null){
   frame(`<div class="periodbar">${span(w)}${f.weekdays.length?' · '+f.weekdays.map(n=>'周'+'日一二三四五六'[n]).join('、'):''}</div><div class="detail"></div>`);
   showItem();return;
  }
  const tags=chips(f);
  const noPrior=compareNeeded(tab,rank,f)&&!prior?.count;
  const incomplete=f.trend&&noPrior;
  const rangeNote=f.weekdays.length?'按已选星期':'全部星期';
  frame(`<div class="nav">${[['products','商品'],['rank','排行'],['compare','对比']].map(([k,t])=>`<button data-tab="${k}" class="${k===tab?'active':''}" aria-pressed="${k===tab}">${t}</button>`).join('')}</div>
   ${periodBar()}${priorBar()}
   <div class="summary">${data.count} 张定稿单 · ${data.ordered.size} 个定稿日<small>全店 · ${rangeNote} · 只计最终定稿</small></div>
   <input type="search" aria-label="搜索统计商品" placeholder="搜中文或韩文商品名" value="${E(f.query)}">
   <div class="control"><button data-go="cats">${categoryName()} ▾</button>${select('status',statuses,f.status,'订货状态')}<button class="filter" data-go="filters">${filterIcon}筛选</button></div>
   ${tags?'<div class="tagbox">'+tags+'</div>':''}
   <div class="line results"><b id="total"></b>${help('筛选和统计','上方定稿单数量只受时段和星期影响。符合条件的商品数会随搜索和筛选改变。盘过未订指本期盘到过但一次也没订。未覆盖指当时目录中有，盘货范围却从未包括它。目录未见指所选定稿的目录中没有这个商品。按商品计算频率，盘到至少 5 天后才分组。高频 ≥70%，中频 30% 至不足 70%，低频不足 30%。点击商品看订单来源。')}<button class="plain" data-go="reset">重置</button>${tab==='products'?select('sort',sorts,f.sort,'商品排序'):''}</div>
   ${data.count?'':'<p class="empty">这段时间和所选星期还没有定稿订单。</p>'}
   ${incomplete?'<p class="alert">所选上期没有可比资料，移除变化筛选或更改对比。</p>':''}
   <div id="rows" class="${tab==='products'?'':'ranks'}"></div>`);
  if(data.count)drawRows();else get('#total').textContent='无定稿';
 }
 function showItem(){
  get('.detail').innerHTML=Detail.detail(data.items[selected],data,{month,day,today:today(),unit:f.unit,weekdays:filteredWeek()});
 }
 // Records live only inside the open dialog. Never display stale or partial reads.
 async function load(reload=false){
  const ticket=++seq,alive=()=>ticket===seq&&active();
  ready=false;selected=null;box.scrollTop=0;
  try{
   const now=today();
   if(now!==openedOn&&spec.anchor===openedOn&&['week','month'].includes(spec.mode))spec.anchor=now;
   openedOn=now;
   const next=windowFor(spec,now);
   // A changed date label must never be paired with yesterday's cached records.
   if(reload||next.from!==w?.from||next.to!==w?.to)raw=null;
   if(reload||next.prior?.from!==w?.prior?.from||next.prior?.to!==w?.prior?.to)previous=null;
   w=next;
   const need=compareNeeded(tab,rank,f)&&w.prior;
   if(!raw||(need&&!previous)){
    frame(periodBar()+'<p role="status" class="empty">正在核对定稿单…</p>');
    if(!raw){
     const records=await fetchRange(api,w.from,w.to,alive);
     if(!alive())return;
     raw=records;
    }
    if(need&&!previous){
     const records=await fetchRange(api,w.prior.from,w.prior.to,alive);
     if(!alive())return;
     previous=records;
    }
   }
   if(!alive())return;
   data=report(raw,products,w.from,w.to,filteredWeek());
   prior=need?report(previous,products,w.prior.from,w.prior.to,filteredWeek()):null;
   ready=true;show();
  }catch(e){
   if(!alive())return;
   ready=false;raw=previous=data=prior=null;
   frame(`<p class="empty">无法核实完整订单，暂不显示合计。请联网后点刷新。</p><button class="plain" data-go="home">回到本月</button>`);
  }
 }
 function dismiss(){
  get('#explain').replaceChildren();
  get('#shade').inert=false;
  get('#base').inert=!!layer;
  if(!layer)box.style.overflow='auto';
  focusBefore?.focus({preventScroll:true});
 }
 function closeSheet(){
  get('#shade').replaceChildren();get('#base').inert=false;
  layer=null;box.style.overflow='auto';
  if(get('#period'))get('#period').value=spec.mode;
 }
 function sheet(key,title,body,button,secondary=''){
  layer=key;box.style.overflow='hidden';get('#base').inert=true;
  get('#shade').innerHTML=`<div role="dialog" aria-label="${title}" class="sheet"><div class="title"><b>${title}</b><button data-go="cancel">取消</button></div><div class="sheetbody">${body}</div>
  <div class="actions">${secondary}<button data-go="apply" class="primary">${button}</button></div></div>`;
  get('[data-go=cancel]').focus({preventScroll:true});
 }
 function dates(compare){
  const t=compare?w.prior||w:w,now=today();
  const content=`<div class="subhead">开始日期</div>${dateField('from',t.from,now,'开始日期')}<div class="subhead">结束日期</div>${dateField('to',t.to,now,'结束日期')}<p class="note">包含首尾两天 · 最早 ${Period.start}</p><div role="alert" class="alert"></div>`;
  sheet(compare?'compareDates':'custom',compare?'选择对比期':'自定义时段',content,'应用',compare?'<button data-go="auto">自动</button><button data-go="yoy">去年同期</button>':'');
 }
 function setPeriod(mode,anchor=today(),extra={}){
  spec={mode,anchor,...extra};load(true);
 }
 function readFilters(){
  const root=get('#shade'),values={...f},all=k=>Array.from(root.querySelectorAll('input[name='+k+']:checked'),x=>x.value);
  values.cats=all('cats');
  if(layer==='cats')return values;
  values.weekdays=all('weekdays').map(Number);
  for(const el of root.querySelectorAll('select,input[type=number]')){
   if(!el.validity.valid)throw Error('请核实数字，频率限 0 到 100，天数需为整数。');
   values[el.name]=el.value;
  }
  for(const [key,t] of ranges){
   if(values[key+'Min']&&values[key+'Max']&&Number(values[key+'Min'])>Number(values[key+'Max']))throw Error(t+'的最小值不能大于最大值。');
  }
  return values;
 }
 function apply(){
  try{
   if(layer==='custom'||layer==='compareDates'){
    const from=get('[name=from]').value,to=get('[name=to]').value;
    if(!datesOK(from,to,today()))throw Error('请选择有效日期，结束日期不能早于开始日期。');
    if(layer==='custom')setPeriod('custom',to,{from,to});
    else {spec={...spec,compareFrom:from,compareTo:to,yoy:false};load(true);}
    return;
   }
   f=readFilters();load();
  }catch(e){const alert=get('#shade .alert');if(alert){alert.textContent=e.message;alert.scrollIntoView({block:'nearest'});}}
 }
 function submitFilter(){
  const alert=get('#shade .alert');
  if(alert)alert.textContent='';
  const button=get('[data-go=apply]');
  if(!button||!data)return;
  try{
   const draft=readFilters();
   if(draft.trend&&!previous){button.textContent='应用并对比';return;}
   const set=new Set(draft.weekdays);
   const same=draft.weekdays.join(',')===f.weekdays.join(',');
   const current=same?data:report(raw,products,w.from,w.to,set);
   const old=draft.trend&&previous&&w.prior?(same&&prior?prior:report(previous,products,w.prior.from,w.prior.to,set)):null;
   const n=current.count?filterRows(current,old,draft).length:0;
   button.textContent='应用 · '+n+' 样';
  }catch{button.textContent='应用筛选';}
 }
 ui.addEventListener('click',e=>{
  e.stopPropagation();
  if(!active()){box.close();return;}
  if(e.target.matches('summary'))feedback?.(e);
  if(e.target.id==='shade'){closeSheet();return;}
  if(e.target.id==='explain'){dismiss();return;}
  const b=e.target.closest('button');
  if(!b){if(e.target.matches('input[type=search],input[type=checkbox]'))feedback?.(e);return;}
  if(b.disabled)return;
  feedback?.(e);
  const v=b.dataset,go=v.go;
  if(go==='close'){box.close();return;}
  if(go==='refresh'){load(true);return;}
  if(go==='home'){f=defaults();tab='products';setPeriod('month');return;}
  if(v.help!==undefined){
   box.style.overflow='hidden';focusBefore=b;
   get('#base').inert=true;get('#shade').inert=true;
   get('#explain').innerHTML=`<div class="sheet" role="dialog" aria-label="${E(v.label)}"><div class="title"><b>${E(v.label)}</b><button data-go="dismiss">知道了</button></div><div class="sheetbody explanation">${E(v.help)}</div></div>`;
   get('[data-go=dismiss]').focus({preventScroll:true});return;
  }
  if(go==='dismiss'){dismiss();return;}
  if(go==='prev'||go==='next'){setPeriod(spec.mode,w.period[go]<Period.start?Period.start:w.period[go]);return;}
  if(go==='week'||go==='month'){setPeriod(go,spec.anchor);return;}
  if(go==='now'){if(['week','month'].includes(spec.mode))setPeriod(spec.mode);else setPeriod('custom',today(),{from:today(),to:today()});return;}
  if(go==='custom'||go==='compareDates'){dates(go==='compareDates');return;}
  if(go==='apply'){apply();return;}
  if(go==='cancel'){closeSheet();return;}
  if(go==='auto'||go==='yoy'){spec={...spec,yoy:go==='yoy',compareFrom:null,compareTo:null};load(true);return;}
  if(!ready)return;
  if(v.tab){tab=v.tab;load();return;}
  if(go==='filters'||go==='cats'){
   const content=go==='cats'?`<div class="checks cats">${categories.map(([k,t])=>`<label><input name="cats" value="${k}" type="checkbox" ${f.cats.includes(k)?'checked':''}><span>${t}</span></label>`).join('')}</div><p class="note">可多选。全部不选时显示所有分类。</p>`:form(f,units());
   sheet(go,go==='cats'?'商品分类':'组合筛选',content+'<div class="alert" role="alert"></div>','应用筛选','<button data-go="clear">清空条件</button>');submitFilter();return;
  }
  if(go==='clear'){
   for(const t of ui.querySelectorAll('#shade input,#shade select')){if(t.type==='checkbox')t.checked=false;else t.value='';}
   submitFilter();return;
  }
  if(go==='reset'){f=defaults();load();return;}
  if(v.remove){
   const k=v.remove;
   if(['cats','weekdays'].includes(k))f[k]=f[k].filter(x=>String(x)!==v.value);
   else if(ranges.some(([name])=>k===name))f[k+'Min']=f[k+'Max']='';
   else f[k]='';
   load();return;
  }
  if(v.index!==undefined){scroll=box.scrollTop;selected=Number(v.index);month=day='';show();box.scrollTop=0;return;}
  if(go==='list'){selected=null;show();box.scrollTop=scroll;return;}
  if(v.ledger!==undefined){
   const ledger=ui.querySelectorAll('details.sd-ledger')[Number(v.ledger)];
   if(ledger){ledger.open=true;ledger.scrollIntoView({block:'start'});}
   return;
  }
  if(v.month||v.day){
   const ledger=!!b.closest('.sd-ledger'),cal=get('#stats-calendar'),y=cal.getBoundingClientRect().top;
   const states=Array.from(ui.querySelectorAll('.detail details'),d=>d.open);
   day=v.day||'';month=v.month||day;
   showItem();
   ui.querySelectorAll('.detail details').forEach((d,i)=>{d.open=states[i]});
   if(ledger)get(b.closest('.sd-buckets')?'#stats-calendar':'#stats-source').scrollIntoView({block:'start'});
   else box.scrollTop+=get('#stats-calendar').getBoundingClientRect().top-y;
  }
 });
 ui.addEventListener('input',e=>{
  if(!active())return;
  if(e.target.type==='search'&&ready){f.query=e.target.value;if(data.count)drawRows();}
  if(layer==='filters'||layer==='cats')submitFilter();
 });
 ui.addEventListener('change',e=>{
  if(!active())return;
  const t=e.target;
  if(t.type==='search'||t.type==='checkbox'||t.type==='number')return;
  feedback?.(e);
  if(layer)return;
  if(t.id==='period'){
   if(t.value==='custom'){t.value=spec.mode;dates(false);}
   else setPeriod(t.value);
  }else if(t.name==='anchor'){
   if(t.value&&t.validity.valid)setPeriod(spec.mode,t.value);
   else t.value=spec.anchor;
  }else if(t.dataset.key==='rank'){rank=t.value;load();}
  else if(t.id==='status'||t.id==='sort'){f[t.id]=t.value;load();}
 });
 let openedOn=today();
 const resume=()=>{if(!document.hidden&&active())load(true);};
 document.addEventListener('visibilitychange',resume);
 box.addEventListener('cancel',e=>{
  if(get('#explain')?.firstChild){e.preventDefault();dismiss();}
  else if(layer){e.preventDefault();closeSheet();}
  else if(selected!==null){e.preventDefault();selected=null;show();box.scrollTop=scroll;}
 });
 box.addEventListener('close',()=>{seq++;document.removeEventListener('visibilitychange',resume);box.remove();},{once:true});
 box.showModal();load(true);
}
module.exports={...Data,open};
