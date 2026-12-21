'use strict';
const Data=require('./stats-data.cjs'),Period=require('./period.cjs'),Names=require('./product-names.cjs');
const {today,shift,range,report,fetchRange}=Data;
const {windowFor,datesOK}=require('./stats-period.cjs');
const {filterRows,metrics}=require('./stats-filters.cjs');
const {E,icon,help,select,statusLabels,statuses,modes,sorts,defaults,form,chips,dateField,ranges,categories}=require('./stats-controls.cjs');
const Detail=require('./stats-detail.cjs'),Rank=require('./stats-rank.cjs');
const {bindOutside}=require('./outside-tap.cjs');
const css=require('./stats-styles.cjs')+Detail.css+Rank.css;
const dayText=d=>d.replaceAll('-','.');
const span=w=>dayText(w.from)+' – '+dayText(w.to);
const compareNeeded=(tab,rank,f)=>tab==='compare'||(tab==='rank'&&['growth','decline'].includes(rank))||
 !!f.trend||(tab==='products'&&['growth','decline'].includes(f.sort));
const filterIcon='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 5h6m4 0h6M2 15h2m4 0h10"/><circle cx="10" cy="5" r="2"/><circle cx="6" cy="15" r="2"/></svg>';
function open({api,products,aliasesOf,valid,feedback,head,subscribe,wait}){
 document.querySelector('#ccx-order-stats')?.close();
 const box=document.createElement('dialog');box.id='ccx-order-stats';box.setAttribute('aria-label','订货统计');
 box.style.cssText='position:fixed;inset:0;width:100%;height:100%;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:var(--bg,#f3f0ee);overflow:auto;overscroll-behavior:contain';
 const host=document.createElement('div');box.append(host);
 const ui=host.attachShadow({mode:'open'});
 document.body.append(box);
 // The backup site embeds the emblem. Reuse its own image and site label.
 const banner=document.querySelector('body > .banner');
 const emblem=banner?.querySelector('img');
 const brand=banner?.textContent.includes('备用')?'川川香 · 备用':banner?.textContent.includes('预览')?'川川香 · 预览':'川川香';
 const get=s=>ui.querySelector(s),active=()=>box.open&&valid();
 // Time out a stalled page, never install a partial period. The existing
 // ticket check also discards late replies after refresh, close or sign-out.
 const reader={async statistics(from,to){
  let timer;
  try{
   return await Promise.race([api.statistics(from,to),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('统计查询超时')),20000);
   })]);
  }finally{clearTimeout(timer);}
 }};
 let spec={mode:'month',anchor:today()},tab='products',rank='days',f=defaults();
 let data,prior,w,raw,previous,selected=null,month='',day='',seq=0,scroll=0,focusBefore,layer,ready=false;
 let stale=false,resumePending=false,loading=null;
 let detailTrail=[],openedValues;
 const inWindow=(d,period)=>!!period&&d>=period.from&&d<=period.to;
 const affects=r=>r?.stage==='finalized'&&(inWindow(r.date,w)||inWindow(r.date,w?.prior));
 function headChanged(record){
  const old=head;head=record;
  if(!active()||(!affects(old)&&!affects(record)))return;
  if(old?.orderId===record?.orderId&&old?.stage===record?.stage&&old?.mutationId===record?.mutationId&&old?.revision===record?.revision)return;
  // Keep edits and scroll position intact; only a deliberate reload
  // replaces the report. Never start an extra query on a draft keystroke.
  stale=true;
  const warning=get('#stats-update');if(warning)warning.hidden=false;
 }
 const filteredWeek=()=>new Set(f.weekdays);
 const units=()=>[...new Set([...data.items.flatMap(r=>[...r.units.keys()]),...(f.unit?[f.unit]:[])])].sort();
 const categoryName=()=>!f.cats.length?'全部分类':f.cats.length>1?'分类 × '+f.cats.length:categories.find(([k])=>k===f.cats[0])?.[1];
 const header=()=>`<header><div class="inner">${selected===null?`<button data-go="refresh">${icon('refresh')}刷新</button>`:`<button data-go="list">${icon('back')}返回</button>`}<div class="brand">${brand}</div><button data-go="close">关闭${icon('close')}</button></div>
  <div id="stats-update" role="status" ${stale?'':'hidden'}><button data-go="refreshStats" style="width:100%;background:var(--tint);color:var(--red,#bb1827);margin:0;border-radius:0">订单有更新，点此刷新统计</button></div></header>`;
 const heading=()=>`<div class="heading"><h1>订货统计</h1><div class="nav" role="group" aria-label="统计视图">${[['products','商品'],['rank','排行'],['compare','对比']].map(([k,t])=>`<button data-tab="${k}" aria-pressed="${k===tab}">${t}</button>`).join('')}</div></div>`;
 const frame=body=>{
  layer=null;
  ui.innerHTML=`<style>${css}</style><div id="base">${header()}<main>${body}</main></div><div id="shade"></div><div id="explain"></div>`;
  if(emblem)get('.brand').append(emblem.cloneNode(false));
  box.style.overflow='auto';
 };
 function periodBar(){
  const {mode,anchor}=spec,now=today();
  const opts=modes.map(([k,t])=>[k,k===mode&&['week','month'].includes(k)?'更多时段':t,k==='lastWeek'?range(now,'week').start<=Period.start:k==='lastMonth'?range(now,'month').start<=Period.start:false]);
  const week=mode==='week',regular=week||mode==='month',unit=week?'周':'月';
  const label=`${icon('calendar')}<span>${span(w)}</span>`;
  const picker=regular?`<button data-go="prev" aria-label="上${unit}" ${w.period.start<=Period.start?'disabled':''}>${icon('back')}</button>
    <label class="anchor">${label}${dateField('anchor',anchor,now,'选择期间内任意一天')}</label>
    <button data-go="next" aria-label="下${unit}" ${w.period.next>now?'disabled':''}>${icon('next')}</button>`:
    mode==='custom'?`<button class="plain" data-go="custom">${label} 更改</button>`:label;
  return `<div class="control periods"><button data-go="week" aria-pressed="${week}">按周</button><button data-go="month" aria-pressed="${mode==='month'}">按月</button>${select('period',opts,mode,'统计时段')}<button class="plain" data-go="now">${regular?'本'+unit:'今天'}</button></div>
  <div class="periodbar">${picker}</div>${w.clipped?'<small class="cutoff">从正式统计起点开始计算</small>':''}`;
 }
 function priorBar(){
  if(!compareNeeded(tab,rank,f))return '';
  const period=w.prior?'<span>'+span(w.prior)+'</span>'+(prior?.count?'':' · 无定稿'):'早于统计起点';
  return `<div class="line cmp"><div><b>${w.priorLabel}</b> ${period}</div><button class="plain" data-go="compareDates">更改对比</button></div>`;
 }
 function drawRows(){
  const list=get('#rows');
  if(!list)return;
  const rows=filterRows(data,prior,f,aliasesOf);
  get('#total').textContent=(tab==='rank'?'筛选 ':'')+rows.length+' 样';
  if(tab!=='products'){
   list.innerHTML=Rank.render({tab,rank,rows,prior:prior?.count?prior:null,priorLabel:w.priorLabel,unit:f.unit});return;
  }
  list.innerHTML=rows.length?'<div class="items">'+rows.map(({r,i})=>{
   const m=metrics(r),name=Names.small(r.p);
   const quantity=[...r.units.values()].filter(u=>!f.unit||u.unit===f.unit).map(u=>u.sum/1000+E(u.unit)).join(' · ');
   const level=({low:'低频',medium:'中频',high:'高频'})[m.activity];
   const rate=m.rate==null?'':`<i class="freq" style="--rate:${m.rate}%"></i>${m.rate>0&&m.rate<0.1?'&lt;0.1':m.rate>99.9&&m.rate<100?'&gt;99.9':+m.rate.toFixed(1)}%`;
   return `<button class="row" data-index="${i}"><span><b>${E(Names.large(r.p))}</b>${name?'<small>'+E(name)+'</small>':''}<small>${m.rate==null?'没有可算的订货率':('订 '+m.days+' 天 / 覆盖 '+r.coverage.size+' 天')}</small></span>
     <span class="right"><strong class="${quantity?'':'muted'}">${quantity||statusLabels[m.status]}</strong><small>${rate}</small>${level?'<small>'+level+'</small>':''}</span>${icon('next')}</button>`;
  }).join('')+'</div>':'<p class="empty">没有符合这些条件的商品。可移除部分筛选条件。</p>';
 }
 // One badge entry per removable condition. Draft choices live in the
 // sheet until applied. Search, status and sorting have separate controls.
 function syncActions(count=chips(f).length){
  get('[data-go=clearSearch]').hidden=!f.query;
  get('[data-go=reset]').disabled=!(count||f.status||f.sort||f.query.trim());
 }
 function show(){
  if(!ready)return;
  if(selected!==null){
   frame(`<div class="heading detail-heading"><h1>商品详情</h1><div class="periodbar">${span(w)}${f.weekdays.length?' · '+f.weekdays.map(n=>'周'+'日一二三四五六'[n]).join('、'):''}</div><button class="info" data-go="refresh" aria-label="刷新商品详情">${icon('refresh')}</button></div><div class="detail"></div>`);
   showItem();return;
  }
  const tags=chips(f),count=tags.length;
  const noPrior=compareNeeded(tab,rank,f)&&!prior?.count;
  const incomplete=f.trend&&noPrior;
  const rangeNote=f.weekdays.length&&f.weekdays.length<7?'所选星期':'全部星期';
  frame(`${heading()}<section class="range-card" aria-label="统计时段">
   ${periodBar()}${priorBar()}
   <div class="summary"><div><b>${data.count}</b> 张定稿单　<b>${data.ordered.size}</b> 个定稿日</div><small><span>全店</span>${rangeNote}</small>${help('统计范围','全店只计最终定稿，同一天多张单只算一个定稿日。这里的数字仅随时段和星期改变。按韩国营业日，从 2026 年 12 月 13 日起。自然周从周一开始，当前周、月和本年只统计到今天。近 7、28、90 天包含今天。切换时段会重置对比期。')}</div></section>
   <div class="find">${icon('search')}<input type="search" aria-label="搜索统计商品" placeholder="搜索中文或韩文商品名" value="${E(f.query)}"><button data-go="clearSearch" aria-label="清空搜索" ${f.query?'':'hidden'}>${icon('close')}</button></div>
   <div class="control filters"><button data-go="cats" class="categories" aria-haspopup="dialog" aria-pressed="${!!f.cats.length}">${categoryName()}${icon('down')}</button>${select('status',statuses,f.status,'订货状态')}<button class="filter" data-go="filters" aria-haspopup="dialog" aria-pressed="${count>0}" aria-label="${count?'筛选，已应用 '+count+' 个条件':'筛选'}">${filterIcon}筛选${count>1?`<span class="filter-count" aria-hidden="true">${count}</span>`:''}</button></div>
   ${count?'<div class="tagbox">'+tags.join('')+'</div>':''}
   <div class="line results"><b aria-live="polite" id="total"></b>${help('筛选和统计','上方定稿单数量只受时段和星期影响。符合条件的商品数会随搜索和筛选改变。盘过未订指本期盘到过但一次也没订。未覆盖指当时目录中有，盘货范围却从未包括它。目录未见指所选定稿的目录中没有这个商品。按商品计算频率，盘到至少 5 天后才分组。高频 ≥70%，中频 30% 至不足 70%，低频不足 30%。点击商品看订单来源。')}<button class="plain" data-go="reset">重置</button>${tab==='products'?select('sort',sorts,f.sort,'商品排序'):''}</div>
   ${data.count?'':'<p class="empty">这段时间和所选星期还没有定稿订单。</p>'}
   ${f.unit&&data.count?'<p class="note">数量只看「'+E(f.unit)+'」，天数、频率和间隔按商品全部单位计算。</p>':''}
   ${incomplete?'<p class="alert">'+w.priorLabel+'没有可比资料，移除变化筛选或更改对比。</p>':''}
   <div id="rows" class="${tab==='products'?'':'ranks'}"></div>`);
  syncActions(count);
  if(data.count)drawRows();else get('#total').textContent='无定稿';
 }
 function rememberDetail(){
  detailTrail.push({month,day,y:box.scrollTop,expanded:Array.from(ui.querySelectorAll('.detail details'),el=>el.open)});
 }
 function backDetail(){
  if(detailTrail.length){
   const step=detailTrail.pop();
   month=step.month;day=step.day;showItem();
   ui.querySelectorAll('.detail details').forEach((el,i)=>{el.open=!!step.expanded[i];});
   box.scrollTop=step.y;
   return;
  }
  selected=null;show();box.scrollTop=scroll;
 }
 function showItem(){
  get('.detail').innerHTML=Detail.detail(data.items[selected],data,{month,day,today:today(),unit:f.unit,weekdays:filteredWeek()});
 }
 // Records live only inside the open dialog. Never display stale or partial reads.
 async function load(reload=false){
  reload=reload||resumePending;resumePending=false;
  // A refresh or range change takes over the in-flight indicator. Its
  // original 300 ms delay and animation phase belong to this dialog.
  const ticket=++seq,alive=()=>ticket===seq&&active();
  // A newly finalized order can change the order of the rows. Restore a
  // refreshed detail by product ID, never by its previous list position.
  const resumeItem=reload&&selected!==null?{
   id:data.items[selected].p.id,from:w.from,to:w.to,y:box.scrollTop,
   expanded:Array.from(ui.querySelectorAll('.detail details'),el=>el.open)
  }:null;
  ready=false;selected=null;box.scrollTop=0;
  if(!resumeItem)detailTrail=[];
  try{
   if(reload)stale=false;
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
    if(!loading)loading=wait?.begin('d',{host:box});
    frame('<h1>订货统计</h1><section class="range-card">'+periodBar()+'</section>'+(wait?'':'<p role="status" class="empty">正在核对定稿单…</p>'));
    if(need&&w.from<=w.prior.to&&w.to>=w.prior.from){
     // A day shared by both windows must come from one read. Otherwise
     // an amendment between reads could make a period differ from itself.
     const from=w.from<w.prior.from?w.from:w.prior.from,to=w.to>w.prior.to?w.to:w.prior.to;
     const records=await fetchRange(reader,from,to,alive);
     if(!alive())return;
     raw=records.filter(r=>inWindow(r.date,w));
     previous=records.filter(r=>inWindow(r.date,w.prior));
    }else if(!raw){
     const records=await fetchRange(reader,w.from,w.to,alive);
     if(!alive())return;
     raw=records;
    }
    if(need&&!previous){
     const records=await fetchRange(reader,w.prior.from,w.prior.to,alive);
     if(!alive())return;
     previous=records;
    }
   }
   if(!alive())return;
   data=report(raw,products,w.from,w.to,filteredWeek());
   prior=need?report(previous,products,w.prior.from,w.prior.to,filteredWeek()):null;
   if(resumeItem&&data.count&&resumeItem.from===w.from&&resumeItem.to===w.to){
    const index=data.items.findIndex(item=>item.p.id===resumeItem.id);
    if(index>=0)selected=index;
   }
   if(selected===null)detailTrail=[];
   ready=true;show();
   if(selected!==null){
    ui.querySelectorAll('.detail details').forEach((el,i)=>{el.open=!!resumeItem.expanded[i];});
    box.scrollTop=resumeItem.y;
   }
  }catch(e){
   if(!alive())return;
   ready=false;raw=previous=data=prior=null;
   frame(`<h1>订货统计</h1><p role="alert" class="empty">无法核实完整订单，暂不显示合计。请联网后点刷新。</p><button class="plain" data-go="home">回到本月</button>`);
  }finally{
   if(ticket===seq){loading?.stop();loading=null;}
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
  const source=layer;
  get('#shade').replaceChildren();get('#base').inert=false;
  layer=null;box.style.overflow='auto';
  if(resumePending){load(true);return;}
  if(get('#period'))get('#period').value=spec.mode;
  (get('[data-go="'+source+'"]')||get('#period'))?.focus({preventScroll:true});
 }
 // Compare the live form against the actual initial values, including native
 // date inputs and invalid numeric text. Reverting a choice restores tap-out.
 const formValues=()=>JSON.stringify(Array.from(get('#shade').querySelectorAll('input,select'),
  t=>t.type==='checkbox'?t.checked:t.validity?.badInput?null:t.value));
 function requestClose(){
  if(get('#explain').firstChild){dismiss();return;}
  if(!layer)return;
  if(formValues()!==openedValues){
   get('#shade .unsaved').textContent='条件已修改，请点「应用」或「取消」。';
   return;
  }
  closeSheet();
 }
 function sheet(key,title,body,button,secondary=''){
  layer=key;box.style.overflow='hidden';get('#base').inert=true;
  get('#shade').innerHTML=`<div role="dialog" aria-modal="true" aria-label="${title}" class="sheet"><div class="title"><b>${title}</b><button data-go="cancel">取消</button></div><div class="sheetbody">${body}</div>
  <div class="unsaved" role="status"></div>
  <div class="actions">${secondary}<button data-go="apply" class="primary">${button}</button></div></div>`;
  openedValues=formValues();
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
   if(resumePending){button.textContent='应用并刷新';return;}
   if(draft.trend&&!previous){button.textContent='应用并对比';return;}
   const set=new Set(draft.weekdays);
   const same=draft.weekdays.join(',')===f.weekdays.join(',');
   const current=same?data:report(raw,products,w.from,w.to,set);
   const old=draft.trend&&previous&&w.prior?(same&&prior?prior:report(previous,products,w.prior.from,w.prior.to,set)):null;
   const n=current.count?filterRows(current,old,draft,aliasesOf).length:0;
   button.textContent='应用 · '+n+' 样';
  }catch{button.textContent='应用筛选';}
 }
 const unbindOutside=bindOutside(ui,e=>{
  const top=get('#explain')?.firstChild?get('#explain'):get('#shade');
  return top===e.target?top.firstChild:null;
 },(_,e)=>{
  if(!active()){box.close();return;}
  feedback?.(e);
  requestClose();
 });
 ui.addEventListener('click',e=>{
  e.stopPropagation();
  if(!active()){box.close();return;}
  // Delegate all current and future controls, including nested icons. Native
  // date/select pickers give feedback on commit in the change listener.
  const b=e.target.closest('button,summary,input:not([type=date])');
  if(!b||b.disabled)return;
  feedback?.(e);
  if(b.tagName!=='BUTTON')return;
  const v=b.dataset,go=v.go;
  if(go==='close'){box.close();return;}
  if(go==='refresh'||go==='refreshStats'){load(true);return;}
  if(go==='home'){f=defaults();tab='products';setPeriod('month');return;}
  if(v.help!==undefined){
   box.style.overflow='hidden';focusBefore=b;
   get('#base').inert=true;get('#shade').inert=true;
   get('#explain').innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="${E(v.label)}"><div class="title"><b>${E(v.label)}</b><button data-go="dismiss">知道了</button></div><div class="sheetbody explanation">${E(v.help)}</div></div>`;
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
  if(go==='clearSearch'){
   const input=get('input[type=search]');
   input.value=f.query='';syncActions();
   if(data.count)drawRows();
   input.focus({preventScroll:true});return;
  }
  if(go==='filters'||go==='cats'){
   const content=go==='cats'?`<div class="checks cats">${categories.map(([k,t])=>`<label><input name="cats" value="${k}" type="checkbox" ${f.cats.includes(k)?'checked':''}><span>${t}</span></label>`).join('')}</div><p class="note">可多选。全部不选时显示所有分类。</p>`:form(f,units());
   sheet(go,go==='cats'?'商品分类':'组合筛选',content+'<div class="alert" role="alert"></div>','应用筛选','<button data-go="clear">清空条件</button>');submitFilter();return;
  }
  if(go==='clear'){
   get('#shade .unsaved').textContent='';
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
  if(v.index!==undefined){scroll=box.scrollTop;detailTrail=[];selected=Number(v.index);month=day='';show();box.scrollTop=0;return;}
  if(go==='list'){backDetail();return;}
  if(v.ledger!==undefined){
   const ledger=ui.querySelectorAll('details.sd-ledger')[Number(v.ledger)];
   if(ledger){rememberDetail();ledger.open=true;ledger.scrollIntoView({block:'start'});}
   return;
  }
  if(v.month||v.day){
   const ledger=!!b.closest('.sd-ledger'),cal=get('#stats-calendar'),y=cal.getBoundingClientRect().top;
   const states=Array.from(ui.querySelectorAll('.detail details'),d=>d.open);
   if(ledger)rememberDetail();
   day=v.day||'';month=v.month||day;
   showItem();
   ui.querySelectorAll('.detail details').forEach((d,i)=>{d.open=states[i]});
   if(ledger)get(b.closest('.sd-buckets')?'#stats-calendar':'#stats-source').scrollIntoView({block:'start'});
   else box.scrollTop+=get('#stats-calendar').getBoundingClientRect().top-y;
  }
 });
 ui.addEventListener('input',e=>{
  if(!active())return;
  if(layer)get('#shade .unsaved').textContent='';
  if(e.target.type==='search'&&ready){f.query=e.target.value;syncActions();if(data.count)drawRows();}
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
 const resume=()=>{
  if(document.hidden||!active())return;
  // A native picker or switching apps must not erase an unfinished sheet.
  // Its Apply and Cancel paths both revalidate before showing the results.
  if(layer){resumePending=true;if(layer==='filters'||layer==='cats')submitFilter();return;}
  load(true);
 };
 document.addEventListener('visibilitychange',resume);
 box.addEventListener('cancel',e=>{
  if(get('#explain')?.firstChild||layer){e.preventDefault();requestClose();}
  else if(selected!==null){e.preventDefault();backDetail();}
 });
 const disconnect=subscribe?.(headChanged);
 box.addEventListener('close',()=>{seq++;unbindOutside();loading?.stop();disconnect?.();document.removeEventListener('visibilitychange',resume);box.remove();},{once:true});
 box.showModal();load(true);
}
module.exports={...Data,open};
