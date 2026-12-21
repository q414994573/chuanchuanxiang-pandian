'use strict';
// Same isolated app, product list and blocked network as mobile-workflow.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const runner=path.join(__dirname,'mobile-workflow.browser.cjs');
const src=fs.readFileSync(runner,'utf8').split('(async()=>{\n const browser=')[0].replace(' state(){return {screen,',`
 moreFixture(role,mode){
  this.setup(role,mode);
  member.name=role==='owner'?'大伟':'于姐';
  draft.scope=['kr','cn','other','drinks'];draft.date='2026-12-13';
  peerLatest=peerBase={...peerBase,draft:C.clone(draft),date:draft.date,updatedAt:'2026-12-13T08:05:00Z'};
  if(mode==='archive'){
   order.date='2026-12-11';order.updatedAt='2026-12-11T12:18:00Z';
   peerViewing=false;draft.status='draft';
   peerLatest=peerBase={...peerBase,orderId:'count-current',stage:'draft',draft:C.clone(draft)};
   peerApi.read=async()=>C.clone(peerLatest);
  }
  api.listPage=async()=>({records:[],hasMore:false});api.onDate=async()=>[];
  status='';setup84=null;
  screen='count';render();window.scrollTo(0,0);
 },
 guardFixture(mode){
  this.moreFixture('owner',mode);
  shopEpoch=sessionEpoch;
  openingDay=async()=>verifiedDay();
  api.sealHistory=()=>{};peerApi.amend=()=>{throw Error('Unexpected amendment');};
  if(order){
   order.date=draft.date;order.snapshot=JSON.stringify(draft);
   order.mutationId=peerLatest.mutationId='mock-confirmed';orderBase=C.clone(order);loadAmendment(order);
  }
  this.guardTime('02:59:00');render();
 },
 guardTime(time){
  clockAnchor={epoch:sessionEpoch,ms:Date.parse('2026-12-14T'+time+'+09:00'),tick:clockTick(),slack:0,source:'server'};
  updateSupplierNetworkNotes();
 },
 newRevision(){peerReceive({...C.clone(peerLatest),revision:peerLatest.revision+1});},
 recoveryFixture(){
  this.guardFixture('finalized');this.guardTime('08:00:00');
  this.restored=[];
  peerApi.newBlank=async(next,base,check)=>{
   check(next.date);this.restored.push([next.date,next.status,next.items['kr:4'].quantity,next.deferred['kr:4']]);
   return {stage:'draft',draft:next,localId:next.id,orderId:next.id,revision:base.revision+1,date:next.date,mutationId:'restore-test'};
  };
  return JSON.stringify({draft});
 },
 statsAudio(enabled){interactionFeedback.set('sound',enabled);},
 statsFixture(){
  this.guardFixture('finalized');
  api.statistics=async(from,to)=>{
   if(window.failStats)throw Error('offline');
   const snap={date:to,catalog:source.products.slice(0,1)};
   const p=snap.catalog[0];
   return [1,2].map(i=>({date:to,id:'count-stats-'+i,orderStage:'finalized',revision:1,
     snapshot:JSON.stringify(snap),units:{[p.id]:p.unit},quantities:{[p.id]:i*1000}}));
  };
  render();
 },
 snapshot(){return JSON.stringify([draft,order,peerLatest]);},
 state(){return {screen,`);
const {playwright,html,outputDir,engine}=Function('require','__dirname','__filename','process',src+
 '\nreturn {playwright,html,outputDir,engine:report.engine};')(require,__dirname,runner,process);
const home=fs.readFileSync(path.join(__dirname,'../ordering/index.html'),'utf8');
const markup=html.replace(/<div class="banner">.*?<\/div>/,home.match(/<div class="banner">.*?<\/div>/)[0])
 .replace('</style>',home.match(/\.banner\{display:flex.*\n\.banner img\{.*\}/)[0]+'</style>');
const root='https://ccx.invalid/ordering/';
const errors=[];
(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{
  for(const [width,height] of [[440,956],[320,568],[360,740],[375,812],[393,852]]){
   const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,timezoneId:'Asia/Seoul'});
   await ctx.addInitScript(()=>{
    window.statsTones=0;
    const Native=window.AudioContext||window.webkitAudioContext;
    window.AudioContext=class extends Native{
     constructor(options){
      super(options);window.statsContext=this;
      const create=this.createOscillator.bind(this);
      this.createOscillator=()=>{
       const osc=create(),start=osc.start.bind(osc);
       osc.start=(...args)=>{window.statsTones++;return start(...args);};
       return osc;
      };
     }
    };
   });
   const page=await ctx.newPage();page.setDefaultTimeout(5000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===root)return route.fulfill({contentType:'text/html',body:markup});
    if(['assets/emblem-small.png','assets/overlay-relief-aligned.png'].some(p=>root+p===url))
     return route.fulfill({path:path.join(__dirname,'../ordering',url.slice(root.length))});
    const file=new URL(url).pathname.slice(1);
    if(url==='https://ccx.invalid/'+file&&['assets/storefront.jpg','redesign-preview/logo.jpg'].includes(file)&&require('../scripts/site-files.cjs').includes(file))
     return route.fulfill({path:path.join(__dirname,'..',file)});
    errors.push(url);return route.abort();
   });
   await page.goto(root);
   const tap=selector=>page.locator(selector).tap();
   const snapshot=()=>page.evaluate(()=>window.__ccx.snapshot());
   for(const mode of ['draft','finalized','archive']){
    await page.evaluate(mode=>window.__ccx.moreFixture(mode==='draft'?'editor':'owner',mode),mode);
    const before=await snapshot();
    await tap('[data-tab=more]');
    await page.waitForSelector('[data-act=scope-new]');
    await page.evaluate(()=>document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
    const file=name=>path.join(outputDir,width+'-'+mode+'-'+name+'.png');
    await page.screenshot({path:file('home')});
    const boxes=await page.locator('.count-actions button').evaluateAll(buttons=>buttons.map(button=>{
     const {x,y,width,height}=button.getBoundingClientRect();
     const help=button.nextElementSibling.querySelector('summary').getBoundingClientRect();
     return {act:button.dataset.act,x,y,width,height,help:help.width,hit:help.height,edge:help.x,gap:button.scrollWidth-button.clientWidth};
    }));
    assert.deepEqual(boxes.map(b=>b.act),['peer-current','scope-new','trace-open',...(mode==='draft'?['scope-adjust']:[])]);
    assert.equal(await page.locator('[data-act=peer-current]').count(),1);
    assert.equal(boxes[0].y,boxes[1].y);assert.ok(boxes[1].x>boxes[0].x+boxes[0].width);
    assert.ok(boxes[2].y>=boxes[0].y+boxes[0].height);
    assert.ok(boxes[2].y+boxes[2].height<height-80);
    if(mode==='draft')assert.equal(boxes[2].y,boxes[3].y);
    else assert.ok(boxes[2].width>boxes[0].width*1.8);
    for(const b of boxes){
     assert.ok(b.width>=44&&b.height>=48&&b.hit>=44&&b.help>=44&&b.height<60&&b.gap<=1,JSON.stringify(b));
     assert.ok(b.x+b.width<=b.edge+1&&b.edge+b.help<=width);
    }
    assert.match(await page.locator('.count-overview').innerText(),/17:05/);
    const feedback=page.locator('details[data-more-section="feedback"]');
    assert.equal(await feedback.evaluate(el=>el.open),false);
    assert.equal(await feedback.locator(':scope > summary').innerText(),'操作反馈');
    assert.equal(await feedback.locator('[data-feedback]').count(),1);
    assert.equal(await feedback.locator('[data-kind=sound]').isVisible(),false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
     ['.count-shortcuts','.more-lookup','details[data-more-section="feedback"]','[data-more-section=backup]','#ccx-health']
      .map(s=>document.querySelector(s).getBoundingClientRect().y).every((y,i,a)=>!i||a[i-1]<y)));
    if(mode==='archive'){
     assert.match(await page.locator('.more-lookup .archive-hint').innerText(),/2026-12-11 · 21:18/);
     assert.match(await page.locator('.count-overview').innerText(),/12月13日.*草稿.*17:05/);
     assert.equal(await page.locator('[data-act=return-draft]').count(),0);
    }else assert.equal(await page.locator('.more-lookup .archive-hint').count(),0);
    if(mode==='draft'){
     for(const b of boxes){
      await tap('[data-act="'+b.act+'"] + details summary');
      const help=page.locator('.count-actions details[open] p');
      assert.equal(await help.count(),1);
      const pop=await help.boundingBox();assert.ok(pop.x>=0&&pop.x+pop.width<=width&&pop.y+pop.height<height-56,JSON.stringify(pop));
      if(b.act==='scope-new'){
       await page.locator('.action-help[open]').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished)));
       await page.screenshot({path:file('help')});
      }
      await help.tap();
      assert.equal(await help.count(),1,'inside the explanation');
      // Tap the actual coordinates, including the underlying new order
      // button and the tab bar. Only the explanation may close.
      const under=b.act==='trace-open'?'[data-tab=order]':b.act==='scope-new'?'[data-act=scope-new]':'.more-account';
      const at=await page.locator(under).first().boundingBox();
      await page.touchscreen.tap(at.x+at.width/2,at.y+at.height/2);
      assert.equal(await page.locator('.action-help[open]').count(),0);
      assert.equal(await page.locator('#scope-date').count(),0);
      assert.equal(await page.evaluate(()=>window.__ccx.state().screen),'more');
      assert.equal(await snapshot(),before);
     }
     await tap('[data-act=scope-new] + details summary');
     await page.keyboard.press('Escape');
     assert.equal(await page.locator('.action-help[open]').count(),0);
     for(const act of ['scope-adjust','scope-new']){
      await tap('[data-act='+act+']');await page.waitForSelector('#scope-date');
      assert.equal(await page.locator('#scope-date').isDisabled(),act==='scope-adjust');
      assert.equal(await page.locator('[data-act=scope-adjust]').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await tap('[data-act=scope-cancel]');
      assert.equal(await page.locator('#scope-date').count(),0);
     }
    }
    await tap('.more-lookup [data-order-entry]>details>summary');assert.ok(await page.locator('#orderDate').isVisible());
    await tap('#ccx-health>summary');assert.ok(await page.locator('#cache-health').isVisible());
    assert.equal(await snapshot(),before);
    if(mode==='archive'){
     await tap('[data-act=peer-current]');
     await page.waitForSelector('[data-tab=count].on');
     assert.equal(await page.evaluate(()=>window.__ccx.state().order),null);
    }
    console.log(engine,width,mode,'OK');
   }
   if(width===393){
    await page.evaluate(()=>window.__ccx.guardFixture('finalized'));
    const before=await snapshot();
    assert.ok(await page.locator('[data-act=reopen]').isVisible());
    await page.evaluate(()=>window.__ccx.guardTime('03:00:00'));
    assert.equal(await page.locator('[data-act=reopen]').count(),0);
    assert.match(await page.locator('.dock-finalized').innerText(),/03:00/);
    await tap('[data-tab=more]');await tap('[data-act=scope-new]');
    const input=page.locator('#scope-date');
    assert.equal(await input.getAttribute('min'),'2026-12-14');
    assert.equal(await input.getAttribute('max'),'2026-12-21');
    await input.fill('2026-12-20');
    await input.dispatchEvent('change');
    assert.match(await page.locator('.more-setup').innerText(),/原单立即不能复制或分享/);
    await tap('[data-act=scope-cancel]');
    assert.equal(await snapshot(),before);
    await page.evaluate(()=>window.__ccx.guardFixture('draft'));
    await tap('[data-tab=more]');await tap('[data-act=scope-adjust]');
    assert.ok(await input.isVisible());
    await page.evaluate(()=>window.__ccx.newRevision());
    assert.equal(await input.count(),0);
    await tap('[data-more-section=history]>summary');await tap('[data-pane=archive]');
    const decoded=await page.locator('.hero').evaluate(async hero=>{
     const image=hero.querySelector('img'),bg=new Image();
     bg.src=getComputedStyle(hero).backgroundImage.split('url("')[1].split('"')[0];
     await Promise.all([image.decode(),bg.decode()]);
     return [image,bg].map(i=>i.naturalWidth>0&&i.naturalHeight>0);
    });
    assert.deepEqual(decoded,[true,true]);
    console.log(engine,width,'cutoff, advance warning, scope expiry and archive images OK');
   }
   {
    const json=await page.evaluate(()=>window.__ccx.recoveryFixture());
    const before=await snapshot();
    await tap('[data-tab=more]');
    for(const action of ['cancel','danger']){
     const section=page.locator('[data-more-section=backup]');
     if(!await section.evaluate(node=>node.open))await tap('[data-more-section=backup]>summary');
     await page.locator('#restoreFile').setInputFiles({name:'draft.json',mimeType:'application/json',buffer:Buffer.from(json)});
     await tap('[data-act=restore-file]');
     const dialog=page.locator('dialog[open]');
     await dialog.waitFor();
     assert.match(await dialog.innerText(),/恢复为全店新的共同盘货/);
     assert.match(await dialog.innerText(),/所有成员将进入新的共同盘货。恢复后，当前单立即不能再复制、分享或修改/);
     assert.match(await dialog.innerText(),/12月13日.*12月14日/);
     assert.equal(await dialog.locator('[data-sheet=danger]').innerText(),'按今天恢复');
     assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
     await tap('[data-sheet='+action+']');
     if(action==='cancel'){
      assert.deepEqual(await page.evaluate(()=>window.__ccx.restored),[]);
      assert.equal(await snapshot(),before);
     }
    }
    await page.waitForSelector('[data-tab=count].on');
    assert.deepEqual(await page.evaluate(()=>window.__ccx.restored),[['2026-12-14','draft','1',true]]);
    console.log(engine,width,'explicit recovery, cancellation and renewed review OK');
   }
   {
    // A full prior month and enough days for the calendar and ledger, even
    // when this check runs on the first day of a new month in Korea.
    await page.clock.setFixedTime(new Date('2027-04-21T03:00:00Z'));
    await page.evaluate(()=>{window.__ccx.statsFixture();window.__ccx.statsAudio(true);});
    await tap('[data-tab=more]');
    await page.waitForFunction(()=>window.statsContext?.state==='running');
    const before=await snapshot();
    const soundTap=async(locator,expected=1,activate=el=>el.tap())=>{
     await page.waitForTimeout(85);
     const n=await page.evaluate(()=>window.statsTones);
     await activate(locator);
     assert.equal(await page.evaluate(()=>window.statsTones),n+expected,String(locator));
    };
    await soundTap(page.locator('[data-act=order-stats]'));
    const stats=page.locator('#ccx-order-stats');
    await stats.locator('.summary').waitFor();
    const checkFullScreen=async()=>{
     assert(await stats.evaluate(el=>{
      const r=el.getBoundingClientRect(),style=getComputedStyle(el);
      return r.x===0&&r.y===0&&Math.abs(r.width-innerWidth)<=1&&Math.abs(r.height-innerHeight)<=1&&style.borderRadius==='0px';
     }),'statistics must fill the entire viewport');
     assert(await stats.locator('header .brand').evaluate(async brand=>{
      const banner=document.querySelector('body > .banner'),image=brand.querySelector('img');
      await image.decode();
      return brand.textContent===banner.textContent&&image.src===banner.querySelector('img').src&&image.naturalWidth>0;
     }),'statistics must show the main app name and loaded emblem');
    };
    await checkFullScreen();
    assert.match(await stats.locator('.summary').innerText(),/2 张定稿单.*1 个定稿日/);
    const press=selector=>soundTap(stats.locator(selector).first());
    if(width===393){
     // A future control must inherit the one-tap sound without a separate
     // audio call in its handler. Tap a descendant to exercise delegation.
     await stats.locator('main').evaluate(main=>{
      const button=document.createElement('button');
      button.dataset.go='fixture';
      button.innerHTML='<span>新功能</span>';
      main.prepend(button);
     });
     await press('[data-go=fixture] span');
     await stats.locator('[data-go=fixture]').evaluate(el=>el.remove());
     await press('[data-go=prev]');
     await press('[data-go=next]');
     // Exercise the mounted app's own sound settings, not a dialog-only spy.
     // ArrowDown commits a trusted change. Playwright selectOption does not.
     await soundTap(stats.locator('#status'),1,el=>el.press('ArrowDown'));
     assert.equal(await stats.locator('#status').inputValue(),'ordered');
     await press('[data-go=filters]');
     await press('#shade [data-help]');
     await press('[data-go=dismiss]');
     await press('input[name=weekdays]');
     await press('[data-go=clear]');
     await press('input[name=cats][value=kr]');
     await press('input[name=rateMin]');
     await press('[data-go=apply]');
     await press('[data-remove=cats]');
     await press('[data-go=cats]');
     await press('[data-go=cancel]');
     await press('[data-go=cats]');
     await soundTap(stats.locator('#shade'),1,el=>el.tap({position:{x:12,y:12}}));
     await press('.summary [data-help]');
     await soundTap(stats.locator('#explain'),1,el=>el.tap({position:{x:12,y:12}}));
     await press('[data-go=reset]');
     await press('[data-tab=rank]');
     await press('.rk-entry');
     await press('[data-go=list]');
     await press('[data-tab=compare]');
     await press('[data-go=compareDates]');
     await press('[data-go=auto]');
     await press('.rk-pair');
     await press('[data-go=list]');
     await press('[data-tab=products]');
     await press('input[type=search]');
     await stats.locator('input[type=search]').fill('测试');
     await press('[data-go=clearSearch]');
     assert.equal(await stats.locator('input[type=search]').inputValue(),'');
    }
    await stats.locator('input[type=search]').fill('生菜');
    await soundTap(stats.locator('.row strong').first());
    await checkFullScreen();
    assert.match(await stats.locator('section h2').innerText(),/3통/);
    assert.equal(await stats.locator('section .bar').count()>=8,true);
    assert(await stats.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(width===393){
     await press('.detail-heading [data-go=refresh] svg');
     await press('.detail [data-help] svg');
     await press('[data-go=dismiss]');
     await press('#stats-calendar button[data-day] b');
     await press('[data-ledger]');
     await press('details.sd-ledger .bar');
     await press('details.sd-ledger summary');
     // Source -> ledger -> same product, then the ordinary Back returns to the list.
     await soundTap(stats.locator('[data-go=list]'));
     assert.match(await stats.locator('.sd-hero').innerText(),/生菜|양상추/);
     await soundTap(stats.locator('[data-go=list]'));
     assert.match(await stats.locator('.sd-hero').innerText(),/生菜|양상추/);
    }
    await soundTap(stats.locator('[data-go=list]'));
    await soundTap(stats.locator('[data-go=week]'));
    await stats.locator('.summary').waitFor();
    for(const go of ['now','month','now']){
     await soundTap(stats.locator('[data-go='+go+']'));
     await stats.locator('.summary').waitFor();
    }
    await page.evaluate(()=>window.failStats=true);
    await soundTap(stats.locator('[data-go=refresh]'));
    await stats.getByText(/无法核实完整订单/).waitFor();
    assert.equal(await stats.locator('.row').count(),0);
    await soundTap(stats.locator('[data-go=close]'));
    assert.equal(await snapshot(),before);
    await page.evaluate(()=>{window.failStats=false;});
    await soundTap(page.locator('details[data-more-section="feedback"] > summary'));
    const soundSwitch=page.locator('[data-act=feedback-toggle][data-kind=sound]');
    await soundTap(soundSwitch,0);
    assert.equal(await soundSwitch.getAttribute('aria-pressed'),'false');
    await soundTap(page.locator('[data-act=order-stats]'),0);
    await soundTap(stats.locator('[data-go=week]'),0);
    if(width===393){
     for(const selector of ['[data-go=filters]','#shade [data-help]','[data-go=dismiss]','[data-go=cancel]']){
      await soundTap(stats.locator(selector).first(),0);
     }
    }
    await soundTap(stats.locator('[data-go=close]'),0);
    assert.equal(await snapshot(),before);
    console.log('PASS statistics sound on/off',width);
   }
   await ctx.close();
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
