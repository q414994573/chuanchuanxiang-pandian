'use strict';
// Focused native select and compact-order mobile layout checks against the actual application source. No Firebase
// boot, production credentials, or outgoing requests are allowed in this runner.
// Usage: CCX_PLAYWRIGHT_MODULE=/path/to/playwright node tests/mobile-layout.browser.cjs
// Optional: CCX_LAYOUT_CSS=/path/to/v43.css --baseline (records the original CSS defect).
// Tested with Playwright 1.56.1, Chromium 141 and WebKit 26. Set
// CCX_BROWSER_ENGINE=webkit for the second engine. Widths default to 430/375/320;
// override CCX_BROWSER_WIDTHS for targeted reproduction. Native select checks use
// one role; compact finalized orders check both shared members at each width.
// Native iOS keyboards and
// the OS share/clipboard UI still require a real device; outgoing payloads are
// captured locally here instead of opening apps or sending anything.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),sourceDir=process.env.CCX_BROWSER_SOURCE||repo;
const baseline=process.argv.includes('--baseline');
const playwright=require(process.env.CCX_PLAYWRIGHT_MODULE||'playwright');
const esbuild=require(path.join(repo,'node_modules/esbuild'));
const outputDir=process.env.CCX_BROWSER_OUTPUT||'/tmp/ccx-mobile-layout';
fs.mkdirSync(outputDir,{recursive:true});
const modules={Feedback:'redesign-preview/interaction-feedback.cjs',C:'cloud/core.cjs',A:'cloud/account.cjs',S:'redesign-preview/search.cjs',Flow:'redesign-preview/count-flow.cjs',Backup:'redesign-preview/draft-backup.cjs',Recovery:'redesign-preview/recovery.cjs',Entry:'redesign-preview/entry-mode.cjs',Auto:'redesign-preview/order-autosave.cjs',Shared:'redesign-preview/shared-draft.cjs'};
if(fs.existsSync(path.join(sourceDir,'redesign-preview/interaction-feedback.cjs')))modules.Feedback='redesign-preview/interaction-feedback.cjs';
modules.Speech='redesign-preview/product-speech.cjs';
modules.StockRepair='redesign-preview/stock-unit-corrections.cjs';
modules.ClockWindow='redesign-preview/clock-window.cjs';
const raw=fs.readFileSync(path.join(sourceDir,'redesign-preview/preview.js'),'utf8');
const core=`window.CountCore=require(${JSON.stringify(path.join(sourceDir,'count-core.js'))});\n`;
const imports=Object.entries(modules).map(([name,file])=>`const ${name}=require(${JSON.stringify(path.join(sourceDir,file))});`).join('\n');
const stripped=raw.replace(/^import .*;\n/gm,'').replace(/boot\(\)\.catch\([\s\S]*$/,'');
const fixture=JSON.parse(fs.readFileSync(path.join(sourceDir,'current-order.json'),'utf8'));
const aliases=JSON.parse(fs.readFileSync(path.join(sourceDir,'redesign-preview/aliases.json'),'utf8'));
const expose=`
window.__ccx={copied:[],shared:[],reads:0,
 setup(role='owner',mode='finalized'){
  clearTimeout(cloudTimer);clearTimeout(orderTimer);sessionStorage.clear();amendment=null;amendmentCell=null;amendInput=null;localStorage.clear();lastLocalRaw=null;
  source=${JSON.stringify(fixture)};aliasById=new Map(${JSON.stringify(aliases.items)}.map(x=>[x.id,x.aliases]));
  releaseLocked=false;configFailed=false;sample=false;demoRole=null;peerEnabled=true;peerViewing=true;
  member={role,name:role==='owner'?'测试甲':'测试乙'};user={uid:'test-'+role};
  draft=Core().create(source,'2026-10-26','count-browser-fixture');
  draft.seen={};draft.ackWrong={};
  for(const p of draft.catalog){const r=draft.items[p.id];r.stock=p.hasStock?'2':'';r.stockStatus=p.hasStock?'counted':'exempt';r.quantity='1';r.decision='order';r.processed=true;r.acknowledged=true;draft.seen[p.id]=true;}
  draft.items['cn:45'].unit='봉';draft.items['other:11'].unit='세트';draft.status=mode==='draft'?'draft':'reviewed';
  order=mode==='draft'?null:{id:'count-browser-fixture',schema:'ccx-cloud-1',date:draft.date,revision:3,orderStage:'finalized',updatedByName:member.name,snapshot:JSON.stringify(draft),quantities:Object.fromEntries(draft.catalog.map(p=>[p.id,1000])),units:Object.fromEntries(draft.catalog.map(p=>[p.id,draft.items[p.id].unit]))};
  orderDirty=false;orderFlight=null;orderStageWriting=false;orderAutoBlocked=false;orderLocalFailed=false;orderSaveNotice=null;
  peerBase={localId:draft.id,orderId:'count-browser-fixture',stage:mode==='draft'?'draft':'finalized',revision:3,draft:C.clone(draft)};peerLatest=peerBase;peerFlight=null;peerRestoreFlight=null;
  peerApi={read:async()=>{window.__ccx.reads++;throw Error('No backend call allowed');},save:async(base,next)=>({...base,revision:base.revision+1,draft:C.clone(next)})};
  api={read:async()=>{window.__ccx.reads++;throw Error('No backend call allowed');},history:async()=>[]};
  if(order){rememberStocks();baseQty={...order.quantities};baseUnits={...order.units};beginOrderSession(order);}else{stocks={};stockBase={};stockBaseUnits={};baseQty={};baseUnits={};orderBase=null;}
  localBlocked=false;localConflict=false;localSaveFailed=false;cloudConflict=false;cloudPending=false;cloudReady=true;cloudPhase='saved';
  pos=0;field='stock';screen='order';keypad=false;textMode=false;query='';viewCat='kr';orderCat='kr';moduleEnd=false;
  searchScroll=null;searchCat=null;wantFind=false;editId=null;editRaw=null;preparedExport=null;history=[];heldPrev={};ack={};yellowOn=true;yellowOnly=false;
  catScroll={kr:0,cn:0,other:0,drinks:0};orderScroll={kr:0,cn:0,other:0,drinks:0};
  window.__ccx.copied=[];window.__ccx.shared=[];window.__ccx.reads=0;
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.__ccx.copied.push(text)}});
  Object.defineProperty(navigator,'share',{configurable:true,value:async value=>window.__ccx.shared.push(value.text)});
  render();window.scrollTo(0,0);
 },
 enableAmend(role){
  this.setup(role,'finalized');sessionStorage.clear();amendment=null;amendmentCell=null;
  let received=C.clone(order);
  api.read=async()=>C.clone(received);
  peerApi.amend=async(id,changes,mutationId)=>{
   if(this.failNext){this.failNext=false;throw Error('simulated lost connection');}
   const next=C.clone(peerBase.draft);
   for(const c of changes){
    next.items[c.id].quantity=c.quantity;next.items[c.id].unit=c.unit;next.items[c.id].decision=c.quantity?'order':'skip';
    received.quantities[c.id]=C.quantity(c.quantity);received.units[c.id]=c.unit;
   }
   received.revision++;received.mutationId=mutationId;received.snapshot=JSON.stringify(next);
   return {...peerBase,revision:peerBase.revision+1,mutationId,draft:next};
  };
  this.failNext=false;loadAmendment(order);render();
 },
 paint(){render();},
 changedVersion(){
  // Seed a contiguous order timeline rather than two isolated v3/v4 rows.
  // It must be possible to distinguish the reader's initial submission from
  // the next two changes, both made by another account.
  if(!history.length){
   member.active=true;member.name='大伟';draft.date=order.date=koreaDay(Date.now());
   Object.assign(order,{revision:1,updatedBy:user.uid,updatedByName:member.name,
    mutationId:'layout-save-1',updatedAt:Date.now()-120000,snapshot:JSON.stringify(draft)});
   history=[C.clone(order)];
  }
  const next=C.clone(order),previous=history;
  next.mutationId='layout-save-'+(++next.revision);next.updatedBy='second-user';next.updatedByName='于姐';
  next.updatedAt=Date.now()-(4-next.revision)*30000;
  next.quantities['cn:9']+=1000;
  draft.items['cn:9'].quantity=String(next.quantities['cn:9']/1000);
  next.snapshot=JSON.stringify(draft);
  peerBase=peerLatest={...peerLatest,date:draft.date,body:next.snapshot,draft:C.clone(draft),
   revision:peerLatest.revision+1,mutationId:next.mutationId};
  orderCat='cn';acceptOrder(next,true);history=[C.clone(next),...previous];render();window.scrollTo(0,0);
  return blockText(orderCat);
 },
 state(){return {draftValues:draft&&C.clone(draft.items),screen,orderCat,viewCat,query,searchScroll,searchCat,preparedExport:preparedExport&&{cat:preparedExport.cat,text:preparedExport.text},order:order&&{revision:order.revision,quantities:order.quantities,units:order.units,snapshot:order.snapshot},stockUnits:['kr:31','cn:21'].map(id=>stockUnitOf(product(id))),reads:this.reads};},
 holdNewFinal(){
  const nextOrder=C.clone(order);
  nextOrder.revision++;nextOrder.mutationId='re-finalized';nextOrder.quantities['cn:9']=4500;
  api.read=()=>new Promise(resolve=>{window.__ccx.finishOrderRead=()=>resolve(nextOrder);});
  peerReceive({...peerBase,revision:peerBase.revision+3,mutationId:nextOrder.mutationId});
 },
 block(cat){return blockText(cat);},
 counts(){return Object.fromEntries(CATS.map(([cat])=>[cat,catalog().filter(p=>(Flow.catOf?Flow.catOf(p):p.cat)===cat).length]));},
 hideAll(cat){for(const p of catalog())if((Flow.catOf?Flow.catOf(p):p.cat)===cat)order.quantities[p.id]=0;orderBase=C.clone(order);baseQty={...order.quantities};render();},
};window.__ccx.setup();
`;
const js=esbuild.buildSync({stdin:{contents:core+imports+stripped+expose,resolveDir:sourceDir,sourcefile:'isolated-mobile-fixture.js'},bundle:true,format:'iife',write:false}).outputFiles[0].text;
const css=fs.readFileSync(process.env.CCX_LAYOUT_CSS||path.join(sourceDir,'redesign-preview/preview.css'),'utf8');
const html=`<!doctype html><html lang="zh-CN" data-order-mode="production"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${css}</style></head><body><div class="banner">川川香 · 订货总控台<small>共同盘货、实时同步、双方定稿</small></div><div id="app"></div><nav class="tabs"><button data-act="tab" data-tab="count">盘货</button><button data-act="tab" data-tab="order">订单</button><button data-act="tab" data-tab="more">更多</button></nav><div id="toast" role="status"></div><script>${fs.readFileSync(path.join(sourceDir,"redesign-preview/keyboard-fit.js"),"utf8")}</script><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;

const report={baseline,source:sourceDir,engine:process.env.CCX_BROWSER_ENGINE||'chromium',cases:[],errors:[]};
const settle=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function runCase(name,fn){try{const detail=await fn();report.cases.push({name,pass:true,...(detail||{})});}catch(e){report.cases.push({name,pass:false,error:e.message});if(!baseline)console.error('FAIL',name,e.message);}}
async function bounds(page){return page.evaluate(()=>{
 const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,center:(r.left+r.right)/2};};
 return {viewport:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,scrollX,scale:visualViewport?.scale,app:rect(document.getElementById('app')),banner:rect(document.querySelector('.banner')),tabs:rect(document.querySelector('.tabs')),
  columns:[...document.querySelectorAll('.count-columns span')].map(rect),
  rows:[...document.querySelectorAll('#rows .line')].map(el=>({id:el.dataset.id||el.dataset.row,rect:rect(el),quantity:rect(el.lastElementChild),name:el.querySelector('.who').textContent})),
  pickers:[...document.querySelectorAll('select[data-unit]')].map(el=>({id:el.dataset.unit,field:el.dataset.field,disabled:el.disabled,value:el.value,rect:rect(el),options:[...el.options].map(o=>({value:o.value,text:o.textContent}))}))};
});}
function assertWidth(g,width){
 assert.ok(g.scrollWidth<=width+1,`document ${g.scrollWidth}px exceeds ${width}px viewport`);
 assert.equal(g.viewport,width);assert.ok(Math.abs(g.app.width-width)<=1,'full-width app');assert.ok(Math.abs(g.banner.width-width)<=1,'full-width banner');
 assert.equal(g.scrollX,0,'no horizontal scroll');
 for(const row of g.rows){assert.ok(row.rect.left>=-1&&row.rect.right<=width+1,`row outside viewport: ${row.name}`);assert.ok(Math.abs(row.quantity.center-g.columns[2].center)<=1,`quantity/header alignment: ${row.name}`);}
 for(const picker of g.pickers){assert.ok(picker.rect.left>=0&&picker.rect.right<=width+1,'unit picker inside viewport');assert.ok(picker.rect.height>=44,'native unit picker retains 44px touch target');}
}
async function compactOrderBounds(page){return page.evaluate(()=>{
 const rect=el=>{if(!el)return null;const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
 const actions=[...document.querySelectorAll('#rows button[data-act="copy"],#rows button[data-act="share"],#rows button[data-act="preview"]')];
 const card=actions[0]?.closest('.card'),first=card?.querySelector('.order'),note=card?.querySelector('p.muted'),dock=document.querySelector('.dock'),footerNote=dock?.querySelector('p'),reopen=dock?.querySelector('[data-act="reopen"]');
 return {viewport:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,scrollX,
  actions:actions.map(el=>({act:el.dataset.act,label:el.textContent.trim(),ariaLabel:el.getAttribute('aria-label'),disabled:el.disabled,rect:rect(el),clientWidth:el.clientWidth,scrollWidth:el.scrollWidth})),
  topControlHeight:card&&first?first.getBoundingClientRect().top-card.getBoundingClientRect().top:null,
  exportNote:rect(note),dock:rect(dock),reopen:rect(reopen),footerNote:footerNote?{...rect(footerNote),text:footerNote.textContent,clientHeight:footerNote.clientHeight,scrollHeight:footerNote.scrollHeight}:null,
  tabs:rect(document.querySelector('.tabs')),bar:rect(document.querySelector('.bar')),lastRow:rect([...document.querySelectorAll('#rows .order')].at(-1))};
});}
function assertCompactOrder(g,width){
 assert.equal(g.viewport,width);assert.ok(g.scrollWidth<=width+1,'compact order must not cause horizontal overflow');assert.equal(g.scrollX,0);
 assert.deepEqual(g.actions.map(b=>b.act),['copy','share','preview']);
 assert.deepEqual(g.actions.map(b=>b.label),['复制本类','分享本类','查看文字']);
 assert.deepEqual(g.actions.map(b=>b.ariaLabel),['复制本类订货文字','分享本类订货文字','查看本类订货文字']);
 const tops=g.actions.map(b=>b.rect.top);assert.ok(Math.max(...tops)-Math.min(...tops)<=1,'all three export buttons share one row');
 for(const [i,b] of g.actions.entries()){
  assert.ok(!b.disabled,'finalized export action stays enabled');assert.ok(b.rect.height>=44&&b.rect.width>=44,'export action retains 44px touch target');
  assert.ok(b.rect.left>=0&&b.rect.right<=width,'export action stays inside viewport');assert.ok(b.scrollWidth<=b.clientWidth+1,'button text is not clipped');
  if(i)assert.ok(b.rect.left>=g.actions[i-1].rect.right+3,'adjacent export targets remain separated');
 }
 assert.ok(g.topControlHeight<=112,'compact controls free space before first order row');
 assert.ok(g.reopen&&g.reopen.height>=44&&g.reopen.width>=44,'reopen retains a 44px touch target');
 assert.ok(g.dock.height<=72,'finalized footer stays compact');assert.ok(g.dock.bottom<=g.tabs.top+2,'footer does not overlap bottom navigation');
 assert.ok(g.footerNote.left>=g.reopen.right+3,'explanation is to the right of reopen');
 assert.ok(g.footerNote.top>=g.dock.top&&g.footerNote.bottom<=g.dock.bottom,'footer explanation fits vertically');
 assert.ok(g.footerNote.right<=width&&g.footerNote.scrollHeight<=g.footerNote.clientHeight+1,'footer explanation is fully visible');
 assert.equal(g.footerNote.text,'已定稿，可按分类复制或分享。');
}
(async()=>{
 const browser=await playwright[process.env.CCX_BROWSER_ENGINE||'chromium'].launch({headless:true});report.browserVersion=browser.version();
 try{
  for(const width of (process.env.CCX_BROWSER_WIDTHS?process.env.CCX_BROWSER_WIDTHS.split(',').map(Number):[430,375,320]))for(const mode of ['finalized','draft']){
   const context=await browser.newContext({viewport:{width,height:932},isMobile:true,hasTouch:true,deviceScaleFactor:1});const page=await context.newPage();page.setDefaultTimeout(5000);
   page.on('pageerror',e=>report.errors.push(e.message));
   await page.route('**/*',async route=>{if(route.request().url()==='https://ccx.invalid/ordering/')await route.fulfill({status:200,contentType:'text/html',body:html});else if(route.request().url()==='https://ccx.invalid/ordering/assets/overlay-relief-aligned.png')await route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(__dirname,'../ordering/assets/overlay-relief-aligned.png'))});else{report.errors.push('Blocked network '+route.request().url());await route.abort();}});
   try{
    await page.goto('https://ccx.invalid/ordering/');await page.evaluate(mode=>window.__ccx.setup('owner',mode),mode);await settle(page);
    await runCase(`${width}px ${mode} count all four categories fit and align`,async()=>{
     await page.locator('[data-tab="count"]').click();await settle(page);const categories={};
     for(const cat of ['kr','cn','other','drinks']){
      await page.locator(`[data-act="jumpcat"][data-cat="${cat}"]`).click();await settle(page);
      const g=await bounds(page);categories[cat]=g;
      if(cat==='other')await page.screenshot({path:path.join(outputDir,`${baseline?'baseline':'fixed'}-${width}-${mode}-other.png`)});
      assertWidth(g,width);assert.equal(g.rows.length,{kr:55,cn:76,other:16,drinks:5}[cat]);
     }
     return {categories};
    });
    // This separately inspects the same unit control inside the order layout.
    await runCase(`${width}px ${mode} order all four categories fit`,async()=>{
     await page.locator('[data-tab="order"]').click();await settle(page);const categories={};
     for(const cat of ['kr','cn','other','drinks']){
      await page.locator(`[data-act="ordercat"][data-cat="${cat}"]`).click();await settle(page);const g=await bounds(page);categories[cat]=g;assertWidth(g,width);
     }
     return {categories};
    });
    await runCase(`${width}px ${mode} native bowl unit choices stay usable`,async()=>{
     await page.locator('[data-tab="count"]').click();await page.locator('[data-act="jumpcat"][data-cat="other"]').click();await settle(page);
     let picker=page.locator('select[data-unit="other:11"][data-field="qty"]');
     assert.deepEqual(await picker.locator('option').evaluateAll(els=>els.map(el=>el.value)),['','세트','몸통만']);
     assert.match(await picker.textContent(),/盒身和盖子一套/);assert.match(await picker.textContent(),/只要盒身，不要盖子/);
     assert.equal(await picker.isDisabled(),mode==='finalized');
     if(mode==='draft'){
      const before=await page.evaluate(()=>window.__ccx.state().draftValues['other:11'].quantity);
      for(const value of ['몸통만','세트']){
       await picker.selectOption(value);await settle(page);picker=page.locator('select[data-unit="other:11"][data-field="qty"]');
       assert.equal(await picker.inputValue(),value);assert.equal(await page.evaluate(()=>window.__ccx.state().draftValues['other:11'].quantity),before);assertWidth(await bounds(page),width);
      }
      // A DOM-injected unsupported value must still be rejected by the normal
      // application handler; styling the picker cannot widen allowed units.
      await picker.evaluate(el=>{el.add(new Option('不允许的单位','invalid-unit'));el.value='invalid-unit';el.dispatchEvent(new Event('change',{bubbles:true}));});await settle(page);
      assert.equal(await page.locator('select[data-unit="other:11"][data-field="qty"]').inputValue(),'세트');
      assert.equal(await page.evaluate(()=>window.__ccx.state().draftValues['other:11'].quantity),before);
      assert.match(await page.locator('#toast').textContent(),/请选择模板规定的单位/);
     }
     const g=await bounds(page);assertWidth(g,width);return {locked:mode==='finalized',picker:g.pickers.find(p=>p.id==='other:11'),networkReads:await page.evaluate(()=>window.__ccx.reads)};
    });
    if(mode==='draft'&&width===375){
     for(const [w,h] of [[393,660],[393,760],[393,852],[440,820],[440,956]])await runCase(`keyboard fits selectable rows at ${w}x${h}`,async()=>{
      await page.locator('.banner').evaluate(b=>{b.textContent='川川香';Object.assign(b.style,{display:'',height:'37px'});});
      await page.setViewportSize({width:w,height:h});
      await page.evaluate(()=>window.__ccx.setup('editor','draft'));
      await page.locator('[data-tab="count"]').click();
      const cells=page.locator('#rows .line [data-field="stock"][data-act="open"]');
      await cells.nth(4).click();await settle(page);
      const geometry=()=>page.evaluate(()=>{
       const bar=document.querySelector('.bar').getBoundingClientRect();
       const bottom=document.querySelector('.pad').getBoundingClientRect().top;
       const rows=[...document.querySelectorAll('#rows .line')].filter(row=>{
        const r=row.getBoundingClientRect();
        return r.top>=bar.bottom-1&&r.bottom<=bottom+1&&r.height>0;
       });
       return {compact:document.body.classList.contains('compact-keyboard'),visible:rows.length,active:rows.some(row=>row.classList.contains('on'))};
      });
      const result=await geometry();
      assert.ok(result.visible>=3&&result.active,JSON.stringify(result));
      assert.equal(result.compact,true);
      const other=await page.evaluate(()=>{
       const top=document.querySelector('.bar').getBoundingClientRect().bottom,bottom=document.querySelector('.pad').getBoundingClientRect().top;
       return [...document.querySelectorAll('#rows .line:not(.on) [data-act="open"][data-field="qty"]')].find(el=>{const r=el.getBoundingClientRect();return r.top>=top&&r.bottom<=bottom;})?.dataset.id;
      });
      assert.ok(other);await page.locator(`[data-act="open"][data-field="qty"][data-id="${other}"]`).click();await settle(page);
      assert.ok((await geometry()).active);
      console.log('Measured keyboard row visibility',w,h,JSON.stringify(result));
      await page.locator('.pad [data-act="close"]').click();await settle(page);
      assert.equal(await page.locator('body.compact-keyboard').count(),0);
      await page.setViewportSize({width,height:932});
      return result;
     });
    }
    if(mode==='draft'&&width===375)await runCase('native keyboard viewport shrinks and recovers without changing the field',async()=>{
     await page.evaluate(()=>window.__ccx.setup('owner','draft'));
     await page.locator('[data-tab=count]').click();
     await page.locator('#rows [data-act=open][data-field=stock]').nth(5).click();
     await page.locator('.pad [data-mode=text]').click();
     const input=page.locator('#rows input.plain');
     await input.fill('7');await settle(page);
     await page.evaluate(()=>{
      Object.defineProperty(visualViewport,'height',{configurable:true,value:335});
      visualViewport.dispatchEvent(new Event('resize'));
     });
     await settle(page);
     assert.equal(await page.locator('body.compact-keyboard').count(),1);
     const visible=await page.evaluate(()=>{
      const top=document.querySelector('.bar').getBoundingClientRect().bottom;
      return [...document.querySelectorAll('#rows .line')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=top-1&&r.bottom<=335;}).length;
     });
     assert.ok(visible>=3,'native viewport should show three full items: '+visible);
     assert.equal(await input.inputValue(),'7');
     assert.equal(await input.evaluate(el=>document.activeElement===el),true);
     await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));});await settle(page);
     assert.equal(await page.locator('body.compact-keyboard').count(),0);
     return {visible};
    });
    if(mode==='finalized'&&width===375){
     for(const scenario of ['decimal-repaint','invalid','skip-reedit','offline-edit','identity-switch','cross-row-drag','revert']){
      await runCase('independent '+scenario,async()=>{
       await page.evaluate(()=>window.__ccx.enableAmend('editor'));
       const buttons=page.locator('#rows [data-act=amend-open]'),id=await buttons.first().getAttribute('data-id');
       const nextId=await buttons.nth(1).getAttribute('data-id');await buttons.first().click();const input=page.locator('[data-amend-qty]');
       const press=async str=>{for(const k of str)await page.locator('.pad [data-key="'+k+'"]').click();};
       const save=page.locator('[data-act=amend-save]'),close=page.locator('[data-act=amend-close]'),copy=page.locator('[data-act=copy]');
       if(scenario==='decimal-repaint'){await press('1.0');assert.equal(await input.inputValue(),'1.0');await page.evaluate(()=>window.__ccx.paint());await press('5');assert.equal(await input.inputValue(),'1.05');await close.click();await save.click();await acceptQuantityCheck(page);assert.equal(await page.evaluate(id=>window.__ccx.state().order.quantities[id],id),1050);}
       if(scenario==='invalid'){
        await press('2.1234');assert.equal(await input.inputValue(),'2.123');
        for(let i=0;i<3;i++)await page.locator('.pad [data-key="del"]').click();
        assert.equal(await input.inputValue(),'2.');await close.click();assert.equal(await save.isDisabled(),true);assert.equal(await copy.isDisabled(),true);
       }
       if(scenario==='skip-reedit'){await page.locator('[data-act=amend-zero]').click();await press('3');assert.equal(await input.inputValue(),'3');await close.click();await save.click();await acceptQuantityCheck(page);assert.equal(await page.evaluate(id=>window.__ccx.state().order.quantities[id],id),3000);}
       if(scenario==='offline-edit'){await context.setOffline(true);try{await press('3');await close.click();assert.equal(await save.isDisabled(),true);assert.equal(await copy.isDisabled(),true);}finally{await context.setOffline(false);}await save.click();await acceptQuantityCheck(page);assert.equal(await page.evaluate(id=>window.__ccx.state().order.quantities[id],id),3000);}
       if(scenario==='identity-switch'){await press('2');await settle(page);await page.locator('[data-act=amend-open][data-id="'+nextId+'"]').tap();await page.locator('[data-amend-qty="'+nextId+'"]').waitFor({state:'visible'});await press('4');await close.click();assert.match(await save.innerText(),/2 项/);await save.click();await acceptQuantityCheck(page);assert.deepEqual(await page.evaluate(ids=>ids.map(id=>window.__ccx.state().order.quantities[id]),[id,nextId]),[2000,4000]);}
       if(scenario==='cross-row-drag'){
        const thirdId=await buttons.nth(1).getAttribute('data-id'); // The open first row is now an input.
        assert.notEqual(thirdId,nextId);
        await press('2');
        const buttonFor=key=>page.locator('[data-act=amend-open][data-id="'+key+'"]');
        const from=buttonFor(nextId),to=buttonFor(thirdId);
        await from.scrollIntoViewIfNeeded();await to.scrollIntoViewIfNeeded();await settle(page);
        const a=await from.boundingBox(),b=await to.boundingBox();
        await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
        await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:4});await page.mouse.up();
        assert.equal(await page.locator('[data-amend-qty="'+nextId+'"],[data-amend-qty="'+thirdId+'"]').count(),0);
        if(await close.isVisible())await close.click();
        assert.match(await save.innerText(),/1 项/);await save.click();await acceptQuantityCheck(page);
        const amounts=await page.evaluate(ids=>ids.map(key=>window.__ccx.state().order.quantities[key]),[id,nextId,thirdId]);
        assert.deepEqual(amounts,[2000,1000,1000]);
       }
       if(scenario==='revert'){await press('2');await close.click();await page.locator('[data-act=amend-open][data-id="'+id+'"]').click();await press('1');await close.click();assert.equal(await save.count(),0);assert.equal(await copy.isEnabled(),true);}
      });
     }
     await runCase('order audit: a delayed clipboard fallback must recheck a newer shared order',async()=>{
      await page.evaluate(()=>{
       window.__ccx.enableAmend('owner');
       window.__auditWrites=[];
       Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>new Promise((_,reject)=>{window.__rejectCopy=reject;})}});
       document.execCommand=()=>{window.__auditWrites.push(document.activeElement?.value||document.querySelector('textarea:last-of-type')?.value||'');return true;};
      });
      await page.locator('[data-act="ordercat"][data-cat="cn"]').click();
      await page.locator('[data-act="copy"]').click();
      await page.waitForFunction(()=>typeof window.__rejectCopy==='function');
      await page.evaluate(()=>{window.__ccx.holdNewFinal();window.__rejectCopy(Error('simulated native failure'));});
      await settle(page);
      const writes=await page.evaluate(()=>window.__auditWrites);
      await page.evaluate(()=>{window.__ccx.finishOrderRead();delete document.execCommand;});
      await settle(page);
      assert.equal(writes.length,0,'obsolete text was written after an updated order disabled the supplier buttons');
     });
     await runCase('order audit: a replacement response does not move the user out of counting',async()=>{
      await page.evaluate(()=>window.__ccx.enableAmend('editor'));
      await page.locator('[data-tab="count"]').click();
      await page.locator('[data-act="jumpcat"][data-cat="cn"]').click();await page.locator('#find').fill('鸡精');
      await page.evaluate(()=>{window.__ccx.holdNewFinal();window.__ccx.finishOrderRead();});
      await settle(page);
      const state=await page.evaluate(()=>window.__ccx.state());
      assert.deepEqual([state.screen,state.query],['count','鸡精'],'the incoming order took over the operator’s page');
     });

     for(const [w,h] of [[393,660],[440,956]])await runCase('finalized keypad stays folded across products at '+w+'x'+h,async()=>{
      await page.setViewportSize({width:w,height:h});
      try{
       await page.evaluate(()=>window.__ccx.enableAmend('editor'));
       const quantities=page.locator('#rows [data-act="amend-open"]');
       await quantities.first().click();await settle(page);
       const visibleRows=()=>page.evaluate(()=>{
        const lo=document.querySelector('.bar').getBoundingClientRect().bottom,hi=document.querySelector('.pad').getBoundingClientRect().top;
        return [...document.querySelectorAll('#rows .order')].filter(el=>{const r=el.getBoundingClientRect();return r.top>=lo-1&&r.bottom<=hi+1;}).map(el=>el.dataset.id);
       });
       const ids=await visibleRows();assert.ok(ids.length>=3,JSON.stringify(ids));
       for(const id of ids.slice(1,3)){
        await page.locator('[data-act="amend-open"][data-id="'+id+'"]').click();await settle(page);
        assert.equal(await page.locator('.banner').isVisible(),false);
        assert.equal(await page.locator('.tabs').isVisible(),false);
        assert.equal(await page.locator('[data-amend-qty]').getAttribute('inputmode'),'none');
        assert.equal(await page.locator('[data-amend-qty]').getAttribute('data-amend-qty'),id);
        await page.locator('.pad [data-key="3"]').click();
        assert.equal(await page.locator('[data-amend-qty]').inputValue(),'3');
       }
       await page.locator('[data-act="amend-close"]').click();await settle(page);
       assert.equal(await page.locator('.tabs').isVisible(),true);
       assert.match(await page.locator('[data-act="amend-save"]').innerText(),/2 项/);
       assert.equal(await page.locator('[data-act="copy"]').isDisabled(),true);
       assert.equal(await page.evaluate(()=>window.__ccx.state().order.revision),3);
       return {visibleProducts:ids.length};
      }finally{await page.setViewportSize({width,height:932});}
     });
     for(const role of ['owner','editor'])await runCase(role+' confirms multiple supplier amendments and protects the previous preview across offline and retry',async()=>{
      await page.evaluate(role=>window.__ccx.enableAmend(role),role);
      const action=name=>page.locator('[data-act="'+name+'"]');
      await action('preview').click();
      await page.locator('[data-act="amend-name"]').first().click();
      const input=page.locator('[data-amend-qty]');
      const original=await input.inputValue();assert.equal(await action('copy').isEnabled(),true);
      const pending=page.locator('[data-amend-pending]');
      assert.equal(await pending.isVisible(),false);
      for(const key of '2.125')await page.locator('.amend-pad [data-key="'+key+'"]').click();
      assert.equal(await input.inputValue(),'2.125');
      assert.equal(await pending.isVisible(),true);
      assert.equal(await pending.innerText(),'本机待保存');
      for(const name of ['copy','share','preview','export-copy','export-share'])assert.equal(await action(name).isDisabled(),true,name);
      assert.equal(await page.locator('textarea[aria-label="待发送订货文字"]').isVisible(),false);
      await input.fill(original);assert.equal(await action('export-copy').isEnabled(),true);
      assert.equal(await pending.isVisible(),false);
      await input.fill('2.125');
      await context.setOffline(true);await page.waitForFunction(()=>document.querySelector('[data-act="amend-save"]').disabled);
      await context.setOffline(false);await page.waitForFunction(()=>!document.querySelector('[data-act="amend-save"]').disabled);
      await action("amend-close").click();
      await page.locator('[data-act="ordercat"][data-cat="cn"]').click();
      await page.locator('[data-act="amend-open"][data-id="cn:9"]').click();await action('amend-zero').click();assert.equal(await input.inputValue(),'0');await action('amend-close').click();
      assert.match(await action('amend-save').textContent(),/2 项/);assert.equal(await action('copy').isDisabled(),true);
      assert.equal(await page.locator('[data-amend-pending="cn:9"]').isVisible(),true);
      assert.match(await page.locator('.amend-review').innerText(),/本机待保存 2 项 · 涉及 2 类/);
      assert.equal(await action('amend-discard').innerText(),'放弃全部 2 项');
      await action('open-order-search').click();await page.locator('#find').fill('鸡精');
      await page.locator('[data-act="amend-open"][data-id="cn:9"]').click();for(const key of '4.5')await page.locator('.amend-pad [data-key="'+key+'"]').click();
      assert.equal(await page.locator('#find').inputValue(),'鸡精');
      assert.match(await action('amend-save').textContent(),/2 项/);
      await action('amend-close').click();
      await page.evaluate(()=>window.__ccx.failNext=true);await action('amend-save').click();await acceptQuantityCheck(page);
      assert.match(await action('amend-save').textContent(),/重试/);
      await action('amend-save').click();await acceptQuantityCheck(page);
      if(await action('cancel-find').count())await action('cancel-find').click();
      await page.locator('[data-act="ordercat"][data-cat="cn"]').click();await action('copy').click();
      assert.equal(await pending.count(),0);
      assert.match(await page.evaluate(()=>window.__ccx.copied.at(-1)),/鸡精 4\.5箱/);
      assert.equal(await page.evaluate(()=>window.__ccx.state().order.revision),4);
     });
     await runCase('an open supplier preview updates on disconnection and reconnection without losing selection',async()=>{
      await page.evaluate(()=>window.__ccx.setup('editor','finalized'));
      await page.locator('[data-act="preview"]').click();
      const text=page.getByRole('textbox',{name:'待发送订货文字'});
      await text.evaluate(el=>{el.focus();el.setSelectionRange(3,8);});
      for(const offline of [true,false]){
       await context.setOffline(offline);
       await page.waitForFunction(expected=>[document.querySelector('[data-supplier-preview-network]'),document.querySelector('.order-export-note')].every(el=>el&&el.textContent.includes('离线')===expected),offline);
       assert.deepEqual(await text.evaluate(el=>[el.selectionStart,el.selectionEnd]),[3,8]);
      }
     });
     await runCase('new finalization hides obsolete rows and reopen controls until the new supplier amounts arrive',async()=>{
      await page.evaluate(()=>window.__ccx.setup('owner','finalized'));
      await page.locator('[data-act="ordercat"][data-cat="cn"]').click();
      await page.locator('[data-act="preview"]').click();
      await page.evaluate(()=>window.__ccx.holdNewFinal());
      await page.getByRole('heading',{name:'当前盘货已更新'}).waitFor();
      for(const selector of ['.order','[data-act="export-copy"]','[data-act="copy"]','[data-act="reopen"]']){
       assert.equal(await page.locator(selector).count(),0,selector);
      }
      await page.evaluate(()=>window.__ccx.finishOrderRead());
      await page.locator('[data-act="copy"]').click();
      const copies=await page.evaluate(()=>window.__ccx.copied);
      assert.equal(copies.length,1);assert.match(copies[0],/鸡精 4\.5箱/);
     });
    }
    if(mode==='finalized')for(const role of ['owner','editor']){
     await runCase(`${width}px ${role} compact finalized order controls and unobscured last row`,async()=>{
      await page.evaluate(role=>window.__ccx.setup(role,'finalized'),role);await settle(page);
      const before=await page.evaluate(()=>window.__ccx.state().order),categories={};
      for(const cat of ['cn','kr','other','drinks']){
       await page.locator(`[data-act="ordercat"][data-cat="${cat}"]`).click();await settle(page);await page.evaluate(()=>window.scrollTo(0,0));await settle(page);
       const top=await compactOrderBounds(page);categories[cat]={top};
       if(cat==='cn'){
        fs.writeFileSync(path.join(outputDir,`${baseline?'baseline':'fixed'}-${width}-${role}-compact-geometry.json`),JSON.stringify(top,null,2)+'\n');
        await page.screenshot({path:path.join(outputDir,`${baseline?'baseline':'fixed'}-${width}-${role}-compact-order.png`)});
       }
       assertCompactOrder(top,width);
       assert.equal(await page.evaluate(()=>window.__ccx.state().orderCat),cat,'layout keeps selected supplier');
       await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await settle(page);
       const bottom=await compactOrderBounds(page);categories[cat].bottom=bottom;
       assert.ok(bottom.lastRow.top>=bottom.bar.bottom-1,'last item remains below sticky category/search controls');
       assert.ok(bottom.lastRow.bottom<=bottom.dock.top-2,'last item can be fully scrolled above fixed footer');
       if(cat==='cn')await page.screenshot({path:path.join(outputDir,`${baseline?'baseline':'fixed'}-${width}-${role}-compact-bottom.png`)});
      }
      assert.deepEqual(await page.evaluate(()=>window.__ccx.state().order),before,'layout does not alter order values');
      assert.equal(await page.evaluate(()=>window.__ccx.reads),0,'layout does not require backend reads');
      return {categories,networkReads:0};
     });
    }
    if(mode==='finalized')await runCase(width+'px reading a change keeps all supplier rows and a later change has its own unread state',async()=>{
     const before=await page.evaluate(()=>{window.__ccx.enableAmend('owner');return window.__ccx.changedVersion()});
     const banner=page.locator('.changes-banner'),open=banner.locator('[data-act="order-thread"]');
     const unread=open.locator('.thread-unread'),thread=page.locator('dialog.ccx-thread[open]');
     assert.equal(await page.locator('[data-act=yellow-only],[data-act=yellow-ok]').count(),0);
     assert.equal((await unread.innerText()).trim(),'1');
     await open.tap();
     const change=thread.locator('[data-message="layout-save-2"]');
     await change.scrollIntoViewIfNeeded();
     assert.match(await change.innerText(),/于姐/);
     assert.match(await change.innerText(),/鸡精/);
     assert.ok(await thread.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'group view fits narrow display');
     await unread.waitFor({state:'hidden'});
     await thread.locator('.thread-close').tap();
     await thread.waitFor({state:'hidden'});
     assert.equal(await page.locator('#rows .order').count(),76);
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
     for(const button of ['copy','share','preview'])await page.locator('[data-act="'+button+'"]').click();
     const [copied,shared]=await page.evaluate(()=>[window.__ccx.copied,window.__ccx.shared]);
     assert.deepEqual(copied,[before]);assert.deepEqual(shared,[before]);
     assert.equal(await page.locator('textarea[aria-label="待发送订货文字"]').inputValue(),before);
     await page.evaluate(()=>window.__ccx.changedVersion());
     await unread.waitFor();
     assert.equal((await unread.innerText()).trim(),'1');
     assert.equal(await page.locator('#rows .order').count(),76);
     await open.tap();
     assert.equal(await thread.locator('[data-message]').count(),3);
     assert.match(await thread.locator('[data-message="layout-save-3"]').innerText(),/3箱/);
     await thread.locator('.thread-close').tap();
    });
   }finally{await context.close();}
  }
 }finally{await browser.close();}
 report.passed=report.cases.filter(c=>c.pass).length;report.failed=report.cases.length-report.passed;
 fs.writeFileSync(path.join(outputDir,baseline?'baseline-layout-report.json':'layout-report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({engine:report.engine,browserVersion:report.browserVersion,baseline,passed:report.passed,failed:report.failed,errors:report.errors,cases:report.cases.map(({name,pass,error})=>({name,pass,error}))},null,2));
 if(!baseline&&(report.failed||report.errors.length))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});

async function acceptQuantityCheck(page){
 const panel=page.locator('dialog.ccx-sheet[open]');
 if(await panel.count()){
  const button=panel.getByRole('button',{name:'核对后保存'});
  if(await button.count())await button.click();
 }
}
