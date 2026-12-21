'use strict';
// Run the actual statistics dialog against a closed, deterministic data source.
// There are no Firebase bindings or production credentials in this bundle.
const assert=require('node:assert/strict');
const path=require('node:path');
const {buildSync}=require('esbuild');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const engine=process.env.CCX_BROWSER_ENGINE||'chromium';
const js=buildSync({
 entryPoints:[path.resolve(__dirname,'../redesign-preview/order-stats.cjs')],
 globalName:'Stats',format:'iife',bundle:true,write:false
}).outputFiles[0].text;

function fixture(){
 const products=[
  {id:'cn:14',cat:'cn',name:'粉条',unit:'包'},
  {id:'cn:5',cat:'cn',name:'辣椒段',unit:'包'},
  {id:'kr:1',cat:'kr',name:'生菜',unit:'棵',alias:'상추'},
  {id:'other:18',cat:'other',name:'模拟饮料饮品长名称（饮料饮料饮料）',unit:'瓶'}
 ];
 const orders=[];
 function order(date,suffix,cnQty,krQty,rev=1){
  const scope=cnQty===null?['kr']:['kr','cn'];
  const quantities={'cn:14':(cnQty||0)*1000,'cn:5':0,'kr:1':krQty*1000,'other:18':0};
  const units=Object.fromEntries(products.map(p=>[p.id,p.unit]));
  const snapshot=JSON.stringify({catalog:products,scope,date});
  orders.push({id:date+suffix,date,orderStage:'finalized',revision:rev,quantities,units,snapshot});
 }
 order('2027-01-22','A',2,2);
 order('2027-02-02','A',2,1);
 order('2027-03-09','A',6,1);
 order('2027-04-06','A',2,1,2);
 order('2027-04-06','B',1,0);
 order('2027-04-08','A',5,2);
 order('2027-04-13','A',0,2);
 order('2027-04-15','A',6,1);
 order('2027-04-20','A',4,2);
 order('2027-04-21','A',null,1);
 order('2027-04-22','A',3,1);
 order('2027-05-01','A',7,1);
 window.testStats={calls:[],taps:0,badDate:'',hold:false,release:null};
 const t=window.testStats;
 t.mixedUnits=()=>{
  orders.length=0;
  for(const [day,part,n,unit] of [
   ['03-08','A',1,'包'],['03-08','B',1,'箱'],
   ['04-06','A',2,'包'],['04-06','B',4,'箱'],['04-06','C',0,'包'],
   ['04-08','A',3,'箱'],['04-13','A',0,'包']
  ]){
   order('2027-'+day,part,n,0);
   orders.at(-1).units['cn:14']=unit;
  }
  products.push({id:'cn:new',name:'目录外商品',cat:'cn',unit:'箱'});
 };
 t.replaceItemTotals=()=>{
  for(const o of orders){
   if(o.date.startsWith('2027-04')){
    o.quantities['kr:1']=0;
    o.quantities['cn:14']*=2;
   }
  }
 };
 const api={async statistics(start,end){
  t.calls.push([start,end]);
  if(t.hold){t.hold=false;await new Promise(resolve=>{t.release=resolve;});}
  if(t.badDate&&start<=t.badDate&&t.badDate<=end)throw Error('offline chunk');
  return orders.filter(o=>o.date>=start&&o.date<=end);
 }};
 window.showStats=()=>window.Stats.open({api,products,valid:()=>true,feedback:()=>t.taps++});
 window.showStats();
}

async function exercise(browser,width){
 const ctx=await browser.newContext({viewport:{width,height:780},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const errors=[];
 try{
  const page=await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror',err=>errors.push(err.message));
  await ctx.route('**/*',route=>{errors.push('Unexpected network request');return route.abort();});
  await page.clock.setFixedTime(new Date('2027-04-21T12:00:00Z'));
  await page.setContent('<!doctype html><html lang="zh-CN"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>');
  await page.addScriptTag({content:js});
  await page.evaluate(fixture);
  const dialog=page.locator('#ccx-order-stats');
  const el=selector=>dialog.locator(selector);
  const go=action=>el('[data-go="'+action+'"]');
  const rows=el('.row[data-index]');
  const search=el('input[type=search]');
  const tab=name=>el('[data-tab="'+name+'"]');
  const ready=()=>el('.summary').waitFor();
  const noOverflow=async label=>assert(await dialog.evaluate(x=>x.scrollWidth<=x.clientWidth+1),width+'px '+label+' overflows');
  const nameContains=name=>rows.filter({hasText:name});
  const checkFilters=async(count,reset=count>0)=>{
   const state=await go('filters').evaluate(button=>{
    const root=button.getRootNode();
    const paint=el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor];
    const clear=root.querySelector('[data-go=reset]');
    return {pressed:button.getAttribute('aria-pressed'),colors:paint(button),
     badge:button.querySelector('.filter-count')?.textContent||'',
     tags:root.querySelectorAll('[data-remove]').length,reset:!clear.disabled,
     resetColor:paint(clear)[0],fits:button.scrollWidth<=button.clientWidth+1};
   });
   assert.deepEqual(state,{pressed:String(count>0),
    colors:count?['rgb(187, 24, 39)','rgb(253, 236, 239)']:['rgb(28, 25, 23)','rgb(255, 255, 255)'],
    badge:count>1?String(count):'',tags:count,reset,
    resetColor:reset?'rgb(187, 24, 39)':'rgb(160, 153, 148)',fits:true});
  };
  const choosePeriod=async value=>{await el('select#period').selectOption(value);await ready();};
  await ready();
  assert.equal(await el('.brand').innerText(),'川川香');
  assert.equal(await el('header').evaluate(x=>getComputedStyle(x).backgroundColor),'rgb(187, 24, 39)');
  await el('input[name=anchor]').fill('2027-03-09');
  await ready();
  assert.match(await el('.periodbar').innerText(),/2027.03.01.*2027.03.31/);
  await go('month').tap();
  await go('now').tap();
  await ready();
  await noOverflow('catalog');
  await checkFilters(0);
  await search.fill('粉条');
  await checkFilters(0,true);
  await go('clearSearch').tap();
  await checkFilters(0);
  await el('#sort').selectOption('catalog');
  await checkFilters(0,true);
  await go('reset').tap();
  await checkFilters(0);
  // Tap over the underlying dialog's close control. Only the foreground
  // sheet may react and it must never forward the tap to the report.
  const outside=()=>page.touchscreen.tap(width-22,21);
  const shade=el('#shade .sheet'),explain=el('#explain .sheet');
  const staysOpen=async()=>{
   assert.equal(await shade.count(),1);
   assert.equal(await el('#base').evaluate(x=>x.inert),true);
  };
  await go('cats').tap();
  await el('#shade .title b').tap();
  await staysOpen();
  const start=await el('#shade .title b').boundingBox();
  await page.mouse.move(start.x+5,start.y+5);
  await page.mouse.down();await page.mouse.move(width-22,21,{steps:5});await page.mouse.up();
  await staysOpen();
  await page.mouse.down();await page.mouse.move(25,35,{steps:5});await page.mouse.up();
  await staysOpen();
  await outside();
  assert.equal(await shade.count(),0);
  assert.equal(await dialog.count(),1);
  assert.equal(await el('#base').evaluate(x=>x.inert),false);
  await go('cats').tap();
  await el('[name=cats][value=cn]').check();
  await outside();
  await staysOpen();
  assert(await el('[name=cats][value=cn]').isChecked());
  assert.match(await el('#shade .unsaved').innerText(),/应用.*取消/);
  await el('[name=cats][value=cn]').uncheck();
  await outside();
  assert.equal(await shade.count(),0);
  await checkFilters(0);
  await go('filters').tap();
  await el('[name=daysMax]').fill('0');
  await el('#shade [data-help]').last().tap();
  await el('#explain .title b').tap();
  assert.equal(await explain.count(),1);
  assert.equal(await el('#shade').evaluate(x=>x.inert),true);
  const sheetScroll=()=>el('#shade .sheetbody').evaluate(x=>x.scrollTop);
  const beforeHelpDismiss=await sheetScroll();
  assert(beforeHelpDismiss>0);
  const cancel=await go('cancel').boundingBox();
  await page.touchscreen.tap(cancel.x+5,cancel.y+5);
  assert.equal(await explain.count(),0);
  await staysOpen();
  assert.equal(await el('#shade').evaluate(x=>x.inert),false);
  assert(Math.abs(await sheetScroll()-beforeHelpDismiss)<3);
  assert.equal(await el('[name=daysMax]').inputValue(),'0');
  await el('[name=daysMax]').focus();
  await outside();
  await staysOpen();
  assert.equal(await el('[name=daysMax]').inputValue(),'0');
  await checkFilters(0); // A sheet draft cannot change applied indicators.
  await go('apply').tap();
  await checkFilters(1);
  assert.equal(await rows.count(),2);
  await go('filters').tap();
  await go('clear').tap();
  await outside();
  await staysOpen();
  await go('cancel').tap();
  await checkFilters(1);
  assert.equal(await rows.count(),2);
  await go('filters').tap();
  await go('clear').tap();
  await go('apply').tap();
  await checkFilters(0);
  assert.equal(await rows.count(),4);
  await go('cats').tap();
  await el('[name=cats][value=cn]').check();
  await go('apply').tap();
  await checkFilters(1);
  assert.equal(await go('cats').getAttribute('aria-pressed'),'true');
  await el('[data-remove=cats]').tap();
  await checkFilters(0);
  assert.equal(await go('cats').getAttribute('aria-pressed'),'false');
  // No finalized order on this weekday. Search and reset must still work.
  await go('filters').tap();
  await el('[name=weekdays][value="6"]').check();
  await go('apply').tap();
  await checkFilters(1);
  assert.equal(await rows.count(),0);
  await search.fill('生菜');
  await el('[data-remove=weekdays]').tap();
  await checkFilters(0,true);
  await go('reset').tap();
  await checkFilters(0);
  await el('select#status').selectOption('outside');
  await checkFilters(0,true);
  assert.equal(await el('#status').evaluate(x=>getComputedStyle(x).backgroundColor),'rgb(253, 236, 239)');
  assert.match(await rows.innerText(),/模拟饮料/);
  await el('select#status').selectOption('zero');
  assert.match(await rows.innerText(),/辣椒段/);
  await el('select#status').selectOption('ordered');
  assert.equal(await rows.count(),2);
  await el('select#sort').selectOption('rateDesc');
  assert.match(await rows.first().innerText(),/生菜/);
  await search.fill('중국당면');
  assert.match(await rows.innerText(),/18\s*包/);
  await go('filters').tap();
  await noOverflow('filters');
  await el('input[name=cats][value=cn]').check();
  await el('input[name=weekdays][value="2"]').check();
  await el('input[name=rateMin]').fill('60');
  await el('input[name=rateMax]').fill('50');
  await go('apply').tap();
  assert.match(await el('#shade [role=alert]').innerText(),/最小值/);
  await checkFilters(0,true);
  await el('input[name=rateMax]').fill('70');
  await el('#shade [data-help]').first().tap();
  await go('dismiss').tap();
  assert.equal(await el('input[name=rateMin]').inputValue(),'60');
  await go('apply').tap();
  await ready();
  assert.match(await rows.innerText(),/7\s*包/);
  await checkFilters(3); // Category, weekday and one two-sided interval.
  await rows.tap();
  await noOverflow('item');
  // Open the nested ledger, follow one date to its source, and return one
  // level at a time without recreating the product selection or filters.
  await el('[data-ledger]').first().scrollIntoViewIfNeeded();
  const beforeLedger=await dialog.evaluate(x=>x.scrollTop);
  await el('[data-ledger]').first().tap();
  assert(await el('details.sd-ledger').first().evaluate(x=>x.open));
  await el('details.sd-ledger [data-day="2027-04-06"]').tap();
  assert.match(await el('#stats-source').innerText(),/2027-04-06A/);
  await go('list').tap();
  assert(await el('details.sd-ledger').first().evaluate(x=>x.open));
  await go('list').tap();
  assert.match(await el('.sd-total').innerText(),/^7\s*包/);
  assert.equal(await el('details.sd-ledger').first().evaluate(x=>x.open),false);
  assert(Math.abs(await dialog.evaluate(x=>x.scrollTop)-beforeLedger)<3);
  await el('[data-ledger]').first().tap();
  await dialog.evaluate(x=>x.dispatchEvent(new Event('cancel',{cancelable:true})));
  assert.match(await el('.sd-total').innerText(),/^7\s*包/);
  assert.equal(await el('details.sd-ledger').first().evaluate(x=>x.open),false);

  assert.match(await el('.sd-total').innerText(),/^7\s*包/);
  assert.match(await el('.sd-ring').innerText(),/66\.7%/);
  const help=el('.detail [data-help]').first();
  const taps=await page.evaluate(()=>window.testStats.taps);
  await help.tap();
  await go('dismiss').waitFor();
  assert.equal(await page.evaluate(()=>window.testStats.taps),taps+1);
  await noOverflow('explanation');
  await go('dismiss').tap();
  await el('#stats-calendar [data-day="2027-04-06"]').tap();
  assert.equal(await el('#stats-source .sd-origin').count(),2);
  assert.match(await el('#stats-source').innerText(),/2027-04-06A/);
  assert.match(await el('#stats-source').innerText(),/3\s*包/);
  await go('list').tap();
  assert.equal(await search.inputValue(),'중국당면');
  assert.match(await rows.innerText(),/7\s*包/);
  await el('[data-remove=weekdays]').tap();
  await checkFilters(2);
  assert.equal(await rows.count(),0,'80% is outside the 60–70% window');
  await el('[data-remove=rate]').tap();
  await checkFilters(1);
  assert.match(await rows.innerText(),/18\s*包/);
  await go('reset').tap();
  await ready();
  await checkFilters(0);
  // Maximum two-digit badge on the narrowest phones.
  await go('filters').tap();
  await el('#shade').evaluate(sheet=>{
   for(const box of sheet.querySelectorAll('input[type=checkbox]'))box.checked=true;
   for(const select of sheet.querySelectorAll('select'))select.selectedIndex=1;
   for(const input of sheet.querySelectorAll('input[type=number]'))input.value='0';
   sheet.querySelector('input').dispatchEvent(new Event('input',{bubbles:true}));
  });
  await go('apply').tap();
  await ready();
  await checkFilters(19);
  await noOverflow('maximum filter count');
  await tab('rank').tap();
  await checkFilters(19);
  await tab('compare').tap();
  await checkFilters(19);
  await go('reset').tap();
  await checkFilters(0);
  await tab('products').tap();
  await search.fill('');
  await el('select#period').selectOption('custom');
  await el('#shade [name=from]').fill('2027-04-13');
  await el('#shade [name=to]').fill('2027-04-06');
  await outside();
  await staysOpen();
  assert.equal(await el('#shade [name=from]').inputValue(),'2027-04-13');
  await go('apply').tap();
  assert.match(await el('#shade [role=alert]').innerText(),/日期/);
  await el('#shade [name=to]').fill('2027-04-20');
  await go('apply').tap();
  await ready();
  assert.match(await nameContains('粉条').locator('strong').innerText(),/^10\s*包/);
  await choosePeriod('90');
  await nameContains('粉条').tap();
  assert.match(await el('.sd-total').innerText(),/^28\s*包/);
  await el('#stats-calendar [data-month="2027-03-01"]').tap();
  await el('#stats-calendar [data-day="2027-03-09"]').tap();
  assert.match(await el('#stats-source').innerText(),/6\s*包/);
  assert.match(await el('.sd-total').innerText(),/^28\s*包/);
  await go('list').tap();
  await choosePeriod('month');
  await tab('rank').tap();
  await el('select[data-key=rank]').selectOption('rate');
  await noOverflow('rank');
  assert.match(await el('.ranks .rk-entry').filter({hasText:'粉条'}).innerText(),/80%/);
  await tab('compare').tap();
  const pair=el('.ranks .rk-pair').filter({hasText:'粉条'});
  await pair.waitFor();
  assert.match(await pair.innerText(),/\+200%/);
  await noOverflow('compare');
  await tab('products').tap();
  await page.evaluate(()=>window.testStats.badDate='2027-03-09');
  await el('select#period').selectOption('90');
  await dialog.getByText(/无法核实完整订单/).waitFor();
  assert.equal(await rows.count(),0,'a partial data set cannot be shown');
  await page.evaluate(()=>window.testStats.badDate='');
  await go('refresh').tap();
  await ready();
  assert.match(await nameContains('粉条').innerText(),/28\s*包/);
  // An older request finishing after a period switch must not replace the latest result.
  await page.evaluate(()=>{window.testStats.hold=true;});
  await el('select#period').selectOption('lastMonth');
  await page.waitForFunction(()=>!!window.testStats.release);
  await choosePeriod('month');
  assert.match(await nameContains('粉条').innerText(),/18\s*包/);
  await page.evaluate(()=>window.testStats.release());
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  assert.match(await nameContains('粉条').innerText(),/18\s*包/);
  // Leave the sheet open past Korean midnight. Period labels and records must advance together.
  await page.clock.setFixedTime(new Date('2027-04-21T15:01:00Z'));
  await tab('compare').tap();
  await ready();
  assert.match(await pair.innerText(),/21包/);
  assert.equal((await page.evaluate(()=>window.testStats.calls)).some(([a,b])=>a==='2027-03-01'&&b==='2027-03-22'),true);
  await page.clock.setFixedTime(new Date('2027-04-30T15:01:00Z'));
  await tab('products').tap();
  await ready();
  assert.match(await nameContains('粉条').innerText(),/7\s*包/);
  assert.match(await el('.periodbar').innerText(),/2027.05.01/);
  await go('close').tap();
  await dialog.waitFor({state:'detached'});
  // Standby has an embedded emblem. Opening a dialog must not request
  // the primary logo or lose the standby indicator.
  await page.clock.setFixedTime(new Date('2027-04-21T12:00:00Z'));
  await page.evaluate(()=>{
   const banner=document.createElement('div');
   banner.className='banner';
   banner.textContent='川川香 · 备用';
   const img=document.createElement('img');
   img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="23" height="23"/>');
   banner.append(img);document.body.prepend(banner);
   window.showStats();
  });
  await ready();
  assert.match(await el('.brand').innerText(),/川川香 · 备用/);
  assert(await el('.brand img').evaluate(async img=>{
   await img.decode();
   return img.src===document.querySelector('.banner img').src&&img.getBoundingClientRect().width===23;
  }));
  await go('filters').tap();
  await go('cancel').tap();
  assert(await go('filters').evaluate(b=>b.getRootNode().activeElement===b));
  await search.fill('粉条');
  await go('clearSearch').tap();
  assert.equal(await rows.count(),4);
  assert.match(await rows.first().innerText(),/生菜/);
  await nameContains('粉条').tap();
  await el('[data-day="2027-04-06"]').first().tap();
  await page.evaluate(()=>window.testStats.replaceItemTotals());
  await go('refresh').tap();
  assert.match(await el('.sd-hero').innerText(),/粉条/);
  assert.match(await el('.sd-total').innerText(),/^36\s*包/);
  assert.match(await el('#stats-source').innerText(),/6\s*包/);
  await go('list').tap();
  assert.match(await rows.first().innerText(),/粉条/);
  await go('close').tap();
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>{window.testStats.hold=true;window.testStats.release=null;window.showStats();});
  await page.waitForFunction(()=>!!window.testStats.release);
  await go('close').tap();
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>window.testStats.release());
  assert.equal(await dialog.count(),0);
  // An item can have more than one ranking entry but only one comparison card.
  await page.evaluate(()=>{window.testStats.mixedUnits();window.showStats();});
  await ready();
  assert.equal(await rows.count(),5);
  assert.match(await nameContains('目录外商品').innerText(),/目录未见/);
  await tab('compare').tap();
  await pair.waitFor();
  assert.equal(await el('.rk-pair').count(),5);
  assert.equal(await pair.locator('.rk-unit').count(),2);
  assert.match(await pair.innerText(),/\+100%/);
  assert.match(await pair.innerText(),/\+600%/);
  assert.match(await el('.rk-pair').filter({hasText:'目录外商品'}).innerText(),/目录未见/);
  assert.match(await el('.rk-pair').filter({hasText:'模拟饮料'}).innerText(),/未覆盖/);
  assert.match(await el('.rk-pair').filter({hasText:'辣椒段'}).innerText(),/盘过未订/);
  await noOverflow('grouped comparison');
  const beforePair=await page.evaluate(()=>window.testStats.taps);
  await pair.locator('.rk-unit strong').last().tap();
  assert.equal(await page.evaluate(()=>window.testStats.taps),beforePair+1);
  assert.match(await el('.sd-hero').innerText(),/粉条/);
  await go('list').tap();
  await tab('rank').tap();
  await el('select[data-key=rank]').selectOption('growth');
  assert.equal(await el('#total').innerText(),'筛选 5 样');
  assert.equal(await el('.rk-count').innerText(),'上榜 1 样 · 2 项');
  assert.match(await el('.rk-note').first().innerText(),/不同单位分项排名/);
  assert.equal(await el('.rk-entry').count(),2);
  await tab('products').tap();
  await go('filters').tap();
  await el('#shade [name=unit]').selectOption('包');
  await go('apply').tap();
  await checkFilters(1);
  await nameContains('粉条').tap();
  assert.equal(await el('.sd-total').innerText(),'2包');
  assert.match(await el('.sd-ring').innerText(),/66\.7%/); // Two order days for this product, not just one for 包.
  const calendar=el('#stats-calendar');
  await calendar.locator('[data-day="2027-04-06"]').tap();
  const sources=el('#stats-source');
  assert.equal(await sources.locator('strong').innerText(),'2包');
  const included=sources.locator('.sd-sources').filter({hasText:'计入当天合计'});
  const excluded=sources.locator('.sd-sources').filter({hasText:'其他单位'});
  assert.match(await included.innerText(),/2027-04-06A[\s\S]*2包/);
  assert.doesNotMatch(await included.innerText(),/箱/);
  assert.match(await excluded.innerText(),/未计入合计[\s\S]*2027-04-06B[\s\S]*4箱/);
  assert.match(await sources.locator('.sd-sources').filter({hasText:'未订的定稿单'}).innerText(),/2027-04-06C[\s\S]*盘过未订/);
  await noOverflow('sources by unit');
  for(const [day,state] of [['08','其他单位'],['13','盘过未订'],['14','无定稿']]){
   await calendar.locator('[data-day="2027-04-'+day+'"]').tap();
   assert.equal(await sources.locator('strong').innerText(),state);
   assert.equal(await included.count(),0);
  }
  await go('list').tap();
  await go('reset').tap();
  await tab('compare').tap();
  assert.equal(await el('.cmp b').innerText(),'上期');
  await el('[name=anchor]').fill('2027-03-08');
  await ready();
  await go('compareDates').tap();
  await el('#shade [name=from]').fill('2027-04-01');
  await el('#shade [name=to]').fill('2027-04-21');
  await go('apply').tap();
  await pair.waitFor();
  assert.equal(await el('.cmp b').innerText(),'对比期');
  assert.match(await pair.innerText(),/对比期/);
  assert.doesNotMatch(await pair.innerText(),/上期/);
  await go('compareDates').tap();
  await go('yoy').tap();
  await ready();
  assert.match(await el('.cmp').innerText(),/去年同期\s*早于统计起点/);
  await noOverflow('comparison labels');
  await go('close').tap();
  await dialog.waitFor({state:'detached'});
  const calls=await page.evaluate(()=>window.testStats.calls);
  assert(calls.every(([a,b])=>a<=b&&Date.parse(b)-Date.parse(a)<=30*86400000));
  assert.deepEqual(errors,[]);
  console.log('PASS isolated statistics controls',engine,width);
 }finally{await ctx.close();}
}
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{for(const width of [320,390,430])await exercise(browser,width);}
 finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
