'use strict';
const Period=require('./period.cjs'),Flow=require('./count-flow.cjs'),Names=require('./product-names.cjs');
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const stamp=d=>Date.parse(d+'T00:00:00Z');
const shift=(d,n)=>iso(stamp(d)+86400000*n);
const weekday=d=>(new Date(stamp(d)).getUTCDay()+6)%7;
const today=()=>iso(Date.now()+9*3600000);
function range(day,mode){
 if(!Period.day(day)||!['week','month'].includes(mode))throw Error('请选择日期');
 const week=mode==='week',start=week?shift(day,-weekday(day)):day.slice(0,7)+'-01';
 const month=n=>iso(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1+n,1));
 const next=week?shift(start,7):month(1);
 return {start,end:shift(next,-1),next,prev:week?shift(start,-7):month(-1)};
}
const add=(a,b)=>{if(!Number.isSafeInteger(a+b))throw Error('数量过大');return a+b;};
function report(records,products,from,to){
 const days=[];
 if(!Period.official(from)||!Period.day(to)||from>to||to>shift(from,30))throw Error('日期范围无效');
 for(let d=from;d<=to;d=shift(d,1))days.push(d);
 const items=new Map(),latest=new Map(),ordered=new Set();
 function row(p){
  if(!items.has(p.id))items.set(p.id,{p,units:new Map(),dates:new Set(),coverage:new Set(),count:0});
  return items.get(p.id);
 }
 products.forEach(row);
 for(const o of records){
  if(!o.id||o.id.startsWith('test-')||!Period.official(o.date)||o.date<from||o.date>to)continue;
  if(!Number.isSafeInteger(o.revision)||o.revision<1)throw Error('版本异常');
  const last=latest.get(o.id);
  if(last?.revision===o.revision&&o.mutationId!==last.mutationId)throw Error('版本冲突');
  if(!last||o.revision>last.revision)latest.set(o.id,o);
 }
 let count=0;
 for(const o of latest.values()){
  if(o.orderStage!=='finalized')continue;
  const d=JSON.parse(o.snapshot);
  if(d.date!==o.date||!Array.isArray(d.catalog)||!d.catalog.length)throw Error('订单资料不完整');
  const seen=new Set();count++;ordered.add(o.date);
  for(const p of d.catalog){
   if(!p.id||seen.has(p.id))throw Error('商品编号异常');
   seen.add(p.id);
   if(d.scope&&!d.scope.includes(Flow.catOf(p)))continue;
   const r=row(p),n=o.quantities[p.id],unit=o.units[p.id];
   r.coverage.add(o.date);
   if(!Number.isSafeInteger(n)||n<0)throw Error('数量异常');
   if(!n)continue;
   if(typeof unit!=='string'||!unit.trim())throw Error('缺少单位');
   r.count++;r.dates.add(o.date);
   if(!r.units.has(unit))r.units.set(unit,{unit,sum:0,byDay:new Map()});
   const u=r.units.get(unit);u.sum=add(u.sum,n);u.byDay.set(o.date,add(u.byDay.get(o.date)||0,n));
  }
 }
 return {count,ordered,days,items:[...items.values()].sort((a,b)=>b.dates.size-a.dates.size||b.count-a.count)};
}
function series(u,days){
 const daily=days.map(day=>({day,n:u.byDay.get(day)||0})),positive=daily.filter(x=>x.n);
 const week=Array.from('一二三四五六日',label=>({label,n:0,times:0,days:0}));
 for(const {day,n} of daily){
  const w=week[weekday(day)];w.n+=n;w.days++;if(n)w.times++;
 }
 return {daily,week,high:Math.max(...positive.map(x=>x.n)),low:Math.min(...positive.map(x=>x.n))};
}
module.exports={range,report,series,today,shift};
const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qty=n=>String(n/1000);
const dateLabel=d=>d.slice(5).replace('-','/')+' 周'+'一二三四五六日'[weekday(d)];
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const title=p=>E(Names.large(p))+(Names.small(p)?' <small>'+E(Names.small(p))+'</small>':'');
const amount=r=>[...r.units.values()].map(u=>qty(u.sum)+E(u.unit)).join(' · ')||(r.coverage.size?'未订':'未覆盖');
function detail(r,data){
 const bars=(label,n,max,text)=>`<div class="bar"><span>${label}</span><i><b style="width:${max?100*n/max:0}%"></b></i><strong>${text}</strong></div>`;
 return `<button data-go="list">‹ 商品列表</button><h2>${title(r.p)}</h2>
 <p>订了 ${r.dates.size} 天 · 共 ${r.count} 单 · 盘货范围覆盖 ${r.coverage.size} 天</p>`+
 [...r.units.values()].map(u=>{
  const {daily,week,high,low}=series(u,data.days);
  const unit=E(u.unit),peak=n=>daily.filter(x=>x.n===n).map(x=>dateLabel(x.day)).join('、');
  const max=Math.max(...week.map(w=>w.n));
  return `<section><h2>合计 ${qty(u.sum)}${unit}</h2>
  <p>${high===low?(u.byDay.size===1?'只订过一天':'各订货日数量相同')+' · '+qty(high)+unit:'最多 '+qty(high)+unit+' · '+peak(high)+'<br>最少 '+qty(low)+unit+' · '+peak(low)}</p>
  <small>最高和最低只比较订过该单位的日期。</small>
  <h3>按星期合计</h3><small>左侧为订货天数 / 期间内该星期出现天数</small>
  ${week.map(w=>bars('周'+w.label+' '+w.times+'/'+w.days,w.n,max,w.days?qty(w.n)+unit:'—')).join('')}
  <h3>每日明细</h3>${daily.map(({day,n})=>bars(dateLabel(day),n,high,n?qty(n)+unit:!data.ordered.has(day)?'无定稿':!r.coverage.has(day)?'未覆盖':r.dates.has(day)?'其他单位':'未订')).join('')}</section>`;
 }).join('')+(!r.units.size?'<p>这段时间没有该商品的订货记录。</p>':'');
}
const css=`
:host{display:block;color:#221d1b;font:16px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
*{box-sizing:border-box}
header,nav,.line{display:flex;align-items:center;gap:7px;justify-content:space-between}
header{position:sticky;top:0;background:#bb1827;color:white;z-index:2;padding:calc(7px + env(safe-area-inset-top,0px)) 12px 7px}
header b{order:1;font-size:18px;text-align:center}header [data-go=close]{order:2}
header button{color:white;background:transparent;border-color:#ffffff70;min-width:58px}
header button:active{background:#ffffff24}
header,main{padding-left:calc(12px + env(safe-area-inset-left,0px));padding-right:calc(12px + env(safe-area-inset-right,0px))}
main{max-width:680px;margin:auto;padding-top:12px;padding-bottom:calc(26px + env(safe-area-inset-bottom,0px))}
h2,h3,p{margin:10px 0}h2{font-size:20px}h3{font-size:17px;margin-top:20px}
small{color:#695f59;font-weight:400;font-size:14px}
button,input,select{font:inherit;color:inherit;background:white;border:1px solid #ddd2ce;min-width:0;min-height:45px;border-radius:12px;padding:7px 10px}
button{font-weight:650;cursor:pointer}button:disabled{opacity:.4}button:active{background:#fce8eb}
nav{margin-bottom:10px}nav>*{flex:1}button[aria-pressed=true]{background:#bd1728;color:white;border-color:#bd1728}
input[type=date]{max-width:55%;flex:1.75;padding:5px}
.line button{color:#b11626}input[type=search]{width:100%;margin:10px 0}
section,.summary{border:1px solid #ecdfdb;border-radius:16px;background:white;padding:12px;margin-top:12px}
.summary{background:#fff1f1;color:#911321;font-size:17px;font-weight:bold}
.row{display:grid;text-align:left;width:100%;grid-template-columns:minmax(0,1fr) minmax(0,40%);gap:6px;align-items:center;border:0;border-radius:0;border-bottom:1px solid #eee5e2;padding:13px 2px}
.row small{display:block}.row strong{color:#ad1325;text-align:right}.bar{display:grid;grid-template-columns:6em 1fr minmax(4em,29%);align-items:center;gap:5px;margin:10px 0;font-size:14px;font-variant-numeric:tabular-nums}
.bar i,.bar b{display:block;border-radius:4px;height:9px;background:#f3edeb}.bar b{background:#bb1a2b}.bar strong{text-align:right}
`;
function open({api,products,valid,feedback}){
 document.querySelector('#ccx-order-stats')?.close();
 const box=document.createElement('dialog');box.id='ccx-order-stats';box.setAttribute('aria-label','订货统计');
 box.style.cssText='position:fixed;inset:0;width:100%;height:100%;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:#fff;overflow:auto;overscroll-behavior:contain';
 const host=document.createElement('div');box.append(host);
 const ui=host.attachShadow({mode:'open'});
 document.body.append(box);
 let anchor=today(),mode='month',category='',query='',selected=null,data,seq=0,scroll=0;
 const get=s=>ui.querySelector(s);
 const active=()=>box.open&&valid();
 function list(){
  const matches=data.items.map((r,i)=>({r,i})).filter(({r})=>{
   const p=r.p,text=norm([p.name,p.alias,Names.large(p),Names.small(p),...Names.searchNames(p)].join(' '));
   return (!category||Flow.catOf(p)===category)&&query.trim().split(/\s+/).every(q=>text.includes(norm(q)));
  });
  get('#rows').innerHTML=matches.map(({r,i})=>`<button class="row" data-index="${i}"><span>${title(r.p)}<small>${r.dates.size} 天 · ${r.count} 单</small></span><strong>${amount(r)} ›</strong></button>`).join('')||'<p>没有匹配的商品</p>';
 }
 function show(){
  const body=get('#body');
  if(selected!==null){body.innerHTML=detail(data.items[selected],data);return;}
  body.innerHTML=`<div class="summary">${data.count} 张定稿单 · ${data.ordered.size} 个定稿日 · ${data.items.filter(r=>r.count).length} 样</div>
  <p><small>只计最终定稿，按订货天数排序。点商品查看每日和星期分布。未覆盖表示没有该商品的盘货记录。</small></p>
  <select aria-label="商品分类" style="width:100%"><option value="">全部分类</option>${Flow.CATS.map(([k,,name])=>`<option value="${k}">${name}</option>`).join('')}</select>
  <input type="search" aria-label="搜索统计商品" placeholder="搜中文或韩文商品名" value="${E(query)}"><div id="rows"></div>`;
  get('select').value=category;list();
 }
 async function load(){
  const ticket=++seq,now=today(),r=range(anchor,mode),from=r.start<Period.start?Period.start:r.start,to=r.end>now?now:r.end;
  const w=mode==='week';
  data=null;selected=null;box.scrollTop=0;
  ui.innerHTML=`<style>${css}</style><header><b>订货统计</b><button data-go="refresh">刷新</button><button data-go="close">关闭</button></header>
   <main><nav><button data-go="week" aria-pressed="${w}">按周</button><button data-go="month" aria-pressed="${!w}">按月</button><button data-go="now">本${w?'周':'月'}</button></nav>
   <nav><button data-go="prev" ${r.start<=Period.start?'disabled':''}>上${w?'周':'月'}</button><input type="date" aria-label="选择期间内任意一天" min="${Period.start}" max="${now}" value="${anchor}"><button data-go="next" ${r.next>now?'disabled':''}>下${w?'周':'月'}</button></nav>
   <b>${from} 至 ${to}</b><br><small>按韩国营业日 · 周一至周日 · 从 2026-12-13 起统计</small>
   <div id="body" aria-live="polite"><p>正在读取云端定稿单…</p></div></main>`;
  try{
   const records=await api.statistics(from,to);
   if(ticket!==seq||!active())return;
   data=report(records,products,from,to);
   if(!data.count){get('#body').innerHTML='<p>这段时间还没有定稿订单。</p>';return;}
   show();
  }catch{
   if(ticket===seq&&active())get('#body').innerHTML='<p>无法核实完整订单，暂不显示合计。请联网后点刷新。</p>';
  }
 }
 ui.addEventListener('click',e=>{
  e.stopPropagation();
  const b=e.target.closest('button');
  if(!b){if(e.target.matches('input[type=search]'))feedback?.(e);return;}
  if(b.disabled)return;
  feedback?.(e);
  const go=b.dataset.go;
  if(go==='close'||!active()){box.close();return;}
  if(b.dataset.index!==undefined){scroll=box.scrollTop;selected=Number(b.dataset.index);show();box.scrollTop=0;return;}
  if(go==='list'){selected=null;show();box.scrollTop=scroll;return;}
  if(go==='prev'||go==='next')anchor=range(anchor,mode)[go];
  if(go==='week'||go==='month')mode=go;
  if(go==='now'||anchor>today())anchor=today();
  if(anchor<Period.start)anchor=Period.start;
  load();
 });
 ui.addEventListener('input',e=>{if(e.target.type==='search'){query=e.target.value;list();}});
 ui.addEventListener('change',e=>{
  const t=e.target;
  if(t.type==='date'){if(t.value&&t.validity.valid){feedback?.(e);anchor=t.value;load();}else t.value=anchor;}
  if(t.tagName==='SELECT'){feedback?.(e);category=t.value;list();}
 });
 const resume=()=>{if(!document.hidden&&active())load();};
 document.addEventListener('visibilitychange',resume);
 box.addEventListener('close',()=>{seq++;document.removeEventListener('visibilitychange',resume);box.remove();},{once:true});
 box.showModal();load();
}
module.exports.open=open;
