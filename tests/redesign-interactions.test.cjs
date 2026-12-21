const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../count-core.js');
const source=JSON.parse(fs.readFileSync(require.resolve('../current-order.json'),'utf8'));
test('defer preserves both values and unfinished input, skips the entire product, and stays uncounted',()=>{
 const h=harness();h.run(`screen='count';member={role:'owner'};viewCat='kr';pos=0;field='stock';keypad=true;Core().edit(draft,draft.catalog[0].id,'stock','2.');Core().edit(draft,draft.catalog[0].id,'quantity','3');markSeen(draft.catalog[0].id);globalThis.id=draft.catalog[0].id;deferActive()`);
 assert.equal(h.run('pos'),1);assert.equal(h.run('field'),'stock');assert.equal(h.run('draft.items[id].stock'),'2.');assert.equal(h.run('draft.items[id].quantity'),'3');assert.equal(h.run('seen(id)'),false);assert.equal(h.run('firstGap()'),0);assert.match(h.run('countRows()'),/deferred-tag/);
 assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.deferred[h.run('id')],true);
 h.run(`openCount(0,'stock');closePad()`);assert.equal(h.run('seen(id)'),false);
 h.run(`openCount(0,'stock');writeCell('2');nextCell();nextCell()`);assert.equal(h.run('seen(id)'),true);assert.equal(h.run('draft.deferred[id]'),undefined);
});
test('defer in either search respects matching product boundaries and last result does not wrap',()=>{
 for(const screen of ['count','order']){
  const h=harness();h.run(`member={role:'owner'};screen='${screen}';viewCat='kr';query='豆腐';globalThis.cells=screen==='count'?countNavigationCells():orderNavigationCells();globalThis.first=cells[0];globalThis.second=cells.find(c=>c.id!==first.id);`);
  h.run(screen==='count'?`openCount(first.i,first.which)`:`openOrderKey(first.id,first.which)`);h.run('deferActive()');
  assert.equal(h.run(screen==='count'?'draft.catalog[pos].id':'editId'),h.run('second.id'));assert.equal(h.run('seen(first.id)'),false);assert.match(h.run('searchHits()'),/待定/);
  h.run(`globalThis.last=(screen==='count'?countNavigationCells():orderNavigationCells()).at(-1);`);
  h.run(screen==='count'?`openCount(last.i,last.which)`:`openOrderKey(last.id,last.which)`);
  h.run('deferActive()');assert.equal(h.run('keypad'),false);assert.equal(h.run('seen(last.id)'),false);
 }
});
test('order draft defer keeps blank items visible and requires explicit next quantity to resolve',()=>{
 const h=harness();h.run(`member={role:'owner'};screen='order';query='土豆';openOrderKey('kr:43','qty');deferActive()`);
 assert.match(h.run(`blockHtml('kr')`),/deferred-tag/);assert.equal(h.run('seen("kr:43")'),false);
 h.run(`openOrderKey('kr:43','qty');closePad()`);assert.equal(h.run('seen("kr:43")'),false);
 h.run(`openOrderKey('kr:43','qty');advanceOrder()`);assert.equal(h.run('seen("kr:43")'),true);
});
test('defer is guarded on historical and finalized orders and both keypads place it between text and close',()=>{
 const h=harness();h.run(`member={role:'owner'}`);const html=h.run('padBar()');assert.ok(html.indexOf('>文字<')<html.indexOf('>待定<'));assert.ok(html.indexOf('>待定<')<html.indexOf('收起'));
 h.run(`buildSample('boss')`);const before=h.run('JSON.stringify([draft,order])');assert.throws(()=>h.run('deferActive()'),/当前未定稿/);assert.equal(h.run('JSON.stringify([draft,order])'),before);assert.match(h.run('padBar()'),/data-act="defer" disabled/);
});
test('deferred rows block shared finalization before any final write',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'editor'};draft.seen=Object.fromEntries(draft.catalog.map(p=>[p.id,true]));draft.deferred={'kr:43':true};peerBase={localId:draft.id,stage:'draft',revision:1,draft:C.clone(draft)};peerApi={finalize:()=>{throw Error('must not finalize')}};`);
 await assert.rejects(h.run('peerFinalize()'),/待定/);assert.equal(h.run('draft.catalog[pos].id'),'kr:43');assert.equal(h.run('seen("kr:43")'),false);
});
test('defer on no-stock goods jumps to the next quantity without inventing a stock cell',()=>{
 const h=harness();h.run(`member={role:'owner'};screen='count';viewCat='other';pos=draft.catalog.findIndex(p=>p.cat==='other');field='qty';keypad=true;globalThis.old=pos;deferActive()`);
 assert.equal(h.run('pos'),h.run('old+1'));assert.equal(h.run('field'),'qty');assert.equal(h.run('seen(draft.catalog[old].id)'),false);
});
function harness(production=false,feedbackOverride=null,speechOverride=null){
 const handlers={},saved=new Map(),find={blur(){document.activeElement=null;}};
 const document={documentElement:{dataset:{orderMode:production?'production':''}},body:{addEventListener(n,fn){handlers[n]=fn;},classList:{toggle(){},remove(){}}},
  activeElement:find,getElementById(id){return id==='find'?find:{};},
  querySelector(){return null;},querySelectorAll(){return [];},addEventListener(){}};
 const viewportHandlers={};
 const window={history:{replaceState(){}},visualViewport:{offsetTop:0,height:400,addEventListener(n,fn){viewportHandlers[n]=fn;}},CountCore:Core,scrollY:80,scrollTo(x,y){this.scrollY=y;},addEventListener(){}};
 const ctx=vm.createContext({document,window,localStorage:{setItem(k,v){saved.set(k,v);},getItem(k){return saved.get(k)??null;}},
  setTimeout(){return 1;},clearTimeout(){},requestAnimationFrame(fn){fn();},URL,URLSearchParams,Date,Intl,console,
  Shared:require('../redesign-preview/shared-draft.cjs'),ClockWindow:require('../redesign-preview/clock-window.cjs'),Auto:require('../redesign-preview/order-autosave.cjs'),C:require('../cloud/core.cjs'),A:require('../cloud/account.cjs'),S:require('../redesign-preview/search.cjs'),Flow:require('../redesign-preview/count-flow.cjs'),Backup:require('../redesign-preview/draft-backup.cjs'),Recovery:require('../redesign-preview/recovery.cjs'),Entry:require('../redesign-preview/entry-mode.cjs'),
  Feedback:feedbackOverride||require('../redesign-preview/interaction-feedback.cjs'),
  Speech:speechOverride||require('../redesign-preview/product-speech.cjs'),StockRepair:require('../redesign-preview/stock-unit-corrections.cjs'),
  fixture:structuredClone(source),location:{search:'',href:'https://example.test/redesign-preview/'}});
 let js=fs.readFileSync(require.resolve('../redesign-preview/preview.js'),'utf8');
 js=js.replace(/^import .*;\n/gm,'').replace(/boot\(\)\.catch\([\s\S]*$/,'');vm.runInContext(js,ctx);
 const run=s=>vm.runInContext(s,ctx);
 run(`sheetRequest=spec=>spec.choices||spec.input!=null?globalThis.prompt?.(spec.body,spec.input)??null:globalThis.confirm?.(spec.body)??false;source=fixture;draft=Core().create(source,'2026-10-20','count-test-interactions');draft.seen={};draft.ackWrong={};screen='order';render=()=>{};scrollActive=()=>{};toast=t=>globalThis.lastToast=t;`);
 return {handlers,viewportHandlers,ctx,run,saved,find,document,window};
}
test('production mode guards IDs and ignores clicks while entry is locked',async()=>{
 const h=harness(true);assert.equal(h.run('KEY'),'ccx-ordering-draft-v1');assert.equal(h.run('MODE.draftCollection'),'liveCountDrafts');
 assert.doesNotThrow(()=>h.run(`guardTest('count-existing')`));assert.throws(()=>h.run(`guardTest('test-count-existing')`));
 h.run(`copyOnly=async()=>{globalThis.copied=true}`);const button={dataset:{act:'fixed-link'}};
 await h.handlers.click({target:{closest:s=>s==='[data-act]'?button:null}});assert.equal(h.run('globalThis.copied'),undefined);
});
test('supplier export keeps category order, current quantities and units, excluding cancelled items despite filters',()=>{
 const h=harness();h.run(`buildSample('boss');order.quantities['cn:9']=3500;order.quantities['cn:5']=0;query='不存在';yellowOnly=true;`);
 const text=h.run(`blockText('cn')`);
 assert.match(text,/鸡精 3.5箱/);assert.doesNotMatch(text,/건고추|辣椒段|대파|탕용기/);
 const expected=h.run(`catalog().filter(p=>p.cat==='cn'&&order.quantities[p.id]>0).map(p=>({id:p.id,name:p.name,tail:' '+C.textQuantity(order.quantities[p.id])+order.units[p.id]}))`).map(p=>p.name+p.tail).join('\n');
 assert.equal(text.split('\n').slice(1).join('\n'),expected);
});
test('supplier one-tap export requires a saved finalized snapshot and never claims to send',async()=>{
 const h=harness();let copied='',reads=0;h.ctx.navigator={clipboard:{writeText:async t=>{copied=t;}}};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};api={read:async()=>{globalThis.reads=(globalThis.reads||0)+1;throw Error('unnecessary server call')}};`);
 await assert.rejects(h.run(`supplierExport('kr')`),/定稿/);
 h.run(`order.orderStage='finalized';order.quantities['kr:7']+=1000`);
 await assert.rejects(h.run(`supplierExport('kr')`),/先完成保存/);
 h.run(`baseQty={...order.quantities}`);
 await assert.rejects(h.run(`supplierExport('kr')`),/没有已确认的定稿版本/);
 h.run(`orderBase=C.clone(order)`);await h.run(`supplierExport('kr')`);
 assert.equal(copied,h.run(`blockText('kr')`));assert.equal(h.run('globalThis.reads||0'),0);assert.equal(h.run('preparedExport'),null);
 assert.equal(h.run('order.orderStage'),'finalized');assert.equal(h.run('lastToast'),'已复制');
 h.run(`supplierPreview('kr')`);assert.equal(h.run('preparedExport.text'),copied);
 await h.run('deliverPrepared(false)');assert.equal(h.run('globalThis.reads||0'),0);
 h.run(`order.orderStage='pending'`);await assert.rejects(h.run('deliverPrepared(false)'),/先定稿/);
});
test('supplier export refuses locally unacknowledged revisions and silently changed quantities',async()=>{
 const h=harness();let copied=false;h.ctx.navigator={clipboard:{writeText:async()=>{copied=true;}}};
 h.run(`buildSample('boss');sample=false;baseQty={...order.quantities};order.orderStage='finalized';orderBase=C.clone(order)`);
 h.run(`order.revision++`);await assert.rejects(h.run(`supplierExport('kr')`),/没有已确认的定稿版本/);
 h.run(`order.revision--;order.quantities['kr:7']+=1000`);await assert.rejects(h.run(`supplierExport('kr')`),/先完成保存/);
 assert.equal(copied,false);
});
test('clipboard fallback failure never reports success and removes temporary field',async()=>{
 const h=harness();let removed=0;h.ctx.navigator={clipboard:{writeText:async()=>{throw Error('denied');}}};
 h.document.createElement=()=>({select(){},remove(){removed++;}});h.document.body.appendChild=()=>{};h.document.execCommand=()=>false;
 await assert.rejects(h.run(`copyOnly('test')`),/复制失败/);assert.equal(h.run('globalThis.lastToast'),undefined);assert.equal(removed,1);
 h.document.execCommand=()=>true;await h.run(`copyOnly('test')`);assert.equal(h.run('lastToast'),'已复制');assert.equal(removed,2);
});
test('cancelling system share neither copies nor claims delivery',async()=>{
 const h=harness();h.ctx.navigator={share:async()=>{const e=Error('cancel');e.name='AbortError';throw e;},clipboard:{writeText:async()=>{throw Error('should not copy');}}};
 await h.run(`shareOrCopy('test')`);assert.equal(h.run('globalThis.lastToast'),undefined);
});
test('save success survives audit read failure and preserves input made during save',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'save-test-id'};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};order.quantities['cn:9']=2000;api={save:(id,base,q)=>new Promise(resolve=>globalThis.finishSave=()=>resolve({...base,quantities:{...q},revision:2})),history:async()=>{throw Error('audit offline')}};`);
 const saving=h.run('saveOrder()');h.run(`order.quantities['cn:9']=3000;finishSave()`);await saving;
 assert.equal(h.run(`order.quantities['cn:9']`),3000);assert.equal(h.run(`baseQty['cn:9']`),2000);assert.equal(h.run('dirtyCount()'),1);
 assert.match(h.run('lastToast'),/前一批修改已保存.*还需保存.*修改记录暂未读到/);
});
test('late save response does not restore a signed-out order',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'save-test-id'};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};order.quantities['cn:9']=2000;api={save:(id,base,q)=>new Promise(resolve=>globalThis.finishSave=()=>resolve({...base,quantities:{...q},revision:2})),history:async()=>[]};`);
 const saving=h.run('saveOrder()');h.run(`sessionEpoch++;order=null;member=null;finishSave()`);await saving;assert.equal(h.run('order'),null);
});
test('restore file keeps current draft on storage failure, and creates independent draft on success',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restored-test'};h.window.history={replaceState(){}};
 h.run(`member={role:'owner'};globalThis.backupRaw=JSON.stringify({draft});globalThis.oldDraft=draft;globalThis.originalSet=localStorage.setItem;localStorage.setItem=()=>{throw Error('quota')};`);
 h.ctx.testFile={size:100,text:async()=>h.run('backupRaw')};
 await assert.rejects(h.run('restoreBackupFile(testFile)'),/quota/);assert.equal(h.run('draft===oldDraft'),true);
 h.run('localStorage.setItem=originalSet');await h.run('restoreBackupFile(testFile)');
 assert.equal(h.run('draft.id'),'count-restored-test');assert.equal(h.run('draft.status'),'draft');assert.equal(h.run('order'),null);assert.equal(h.run('allSeen()'),false);
 assert.equal([...h.saved.keys()].some(k=>k.includes(':recovery:')),true);
});
test('cloud order URL uses browser history even when audit history is an array',()=>{
 const h=harness();let path;
 h.window.history={replaceState(a,b,p){path=p;}};
 h.run(`history=[];historyReplace(new URL('https://example.test/redesign-preview/?order=test-count-one'))`);
 assert.equal(path,'/redesign-preview/?order=test-count-one');
});
test('fixed entry scans beyond a production-only page and checks without replacing edits',async()=>{
 const h=harness();h.run(`member={role:'editor'};order={id:'test-count-old',quantities:{x:2000}};orderDirty=true;let calls=0;api={listPage:async cursor=>{calls++;return cursor?{records:[{id:'test-count-new',date:'2026-10-21'}],hasMore:false}:{records:[{id:'count-live'}],cursor:'next',hasMore:true}}};`);
 await h.run('checkLatest()');assert.equal(h.run('latestOrder.id'),'test-count-new');assert.equal(h.run('order.id'),'test-count-old');assert.equal(h.run('order.quantities.x'),2000);
 assert.equal(h.run('calls'),2);assert.match(h.run('latestText()'),/另一份/);
 h.ctx.location.href='https://example.test/redesign-preview/?order=test-count-old&sample=boss';
 assert.equal(h.run('fixedEntryUrl()'),'https://example.test/redesign-preview/');
 h.run(`api.listPage=async()=>{throw Error('断网')}`);await h.run('checkLatest()');assert.match(h.run('latestMessage'),/检查失败/);assert.equal(h.run('order.id'),'test-count-old');
});
test('date results preserve multiple same-day orders and ignore late responses',async()=>{
 const h=harness();h.run(`member={role:'editor'};api={onDate:date=>new Promise(resolve=>{globalThis.pendingDates=globalThis.pendingDates||{};pendingDates[date]=resolve})};`);
 const first=h.run(`findOrders('2026-10-20')`),second=h.run(`findOrders('2026-10-21')`);
 h.run(`pendingDates['2026-10-21']([{id:'test-count-a',date:'2026-10-21'},{id:'test-count-b',date:'2026-10-21'},{id:'count-live',date:'2026-10-21'}])`);await second;
 h.run(`pendingDates['2026-10-20']([{id:'test-count-stale'}])`);await first;
 assert.equal(h.run('directoryRecords.length'),2);assert.equal(h.run('directoryDate'),'2026-10-21');assert.doesNotMatch(h.run('directoryHtml()'),/stale|count-live/);
});
test('latest-order action does not discard input started while checking the server',async()=>{
 const h=harness();h.run(`member={role:'editor'};dirtyCount=()=>0;checkLatest=()=>new Promise(resolve=>globalThis.resolveLatest=resolve);openOrder=async()=>{globalThis.opened=true};`);
 const button={dataset:{act:'latest-order'}};
 const click=h.handlers.click({target:{closest:s=>s==='[data-act]'?button:null}});
 h.run(`editId='cn:9';editRaw='12';resolveLatest({id:'test-count-new'})`);await click;
 assert.equal(h.run('globalThis.opened'),undefined);assert.match(h.run('lastToast'),/保留/);
});
test('opening a fixed entry preserves its URL and rejects edits made while reading',async()=>{
 const h=harness();let path;h.window.history={replaceState(a,b,p){path=p;}};
 h.run(`globalThis.fixtureOrder={id:'test-count-one',snapshot:JSON.stringify(draft),quantities:{},units:{},revision:1};api={read:()=>new Promise(resolve=>globalThis.resolveRead=resolve),history:async()=>[]};`);
 const reading=h.run(`openOrder('test-count-one',true)`);h.run(`editRaw='12';resolveRead(fixtureOrder)`);
 await assert.rejects(reading,/保留当前输入/);assert.equal(h.run('order'),null);
 h.run(`editRaw=null;api.read=async()=>fixtureOrder`);await h.run(`openOrder('test-count-one',true)`);assert.equal(path,'/redesign-preview/');
 await h.run(`openOrder('test-count-one')`);assert.equal(path,'/redesign-preview/?order=test-count-one');
});
test('finalization requires saved edits, boss role and a successful server response',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'workflow-test-mutation'};
 h.run(`member={role:'editor'};order={id:'test-count-one',revision:2,quantities:{},units:{}};dirtyCount=()=>1;api={finalize:async()=>{throw Error('断网')}};`);
 await assert.rejects(h.run(`changeOrderStage('finalized')`),/先保存/);
 h.run('dirtyCount=()=>0');await assert.rejects(h.run(`changeOrderStage('finalized')`),/断网/);
 assert.equal(h.run('order.orderStage'),undefined);
 h.run(`member={role:'owner'}`);await assert.rejects(h.run(`changeOrderStage('finalized')`),/授权账号/);
 h.run(`member={role:'editor'};api={finalize:async()=>({...order,orderStage:'finalized',revision:3}),history:async()=>[]};`);
 await h.run(`changeOrderStage('finalized')`);
 assert.equal(h.run('order.orderStage'),'finalized');assert.match(h.run('dockHtml()'),/解除定稿/);
 assert.throws(()=>h.run(`applyQty('cn:9','3')`),/已定稿/);
 h.run(`openOrderKey('cn:9')`);assert.equal(h.run('keypad'),false);
});
test('search gestures: drag/cancel never edit; tap opens once; ordinary click works',async()=>{
 const h=harness();h.run('globalThis.opens=0;openFromRow=()=>{opens++};');
 const row={dataset:{act:'edit',id:'cn:9',search:'true',field:'qty'}};
 const target={closest(s){return s.includes('data-act="open"')||s==='[data-act]'?row:null;}};
 let prevented=0;
 const e=(x,y)=>({target,clientX:x,clientY:y,pointerId:1,isPrimary:true,button:0,preventDefault(){prevented++;}});
 h.handlers.pointerdown(e(30,100));assert.equal(h.run('opens'),0);assert.equal(prevented,0);
 h.handlers.pointermove(e(30,160));h.handlers.pointerup(e(30,160));await h.handlers.click(e(30,160));assert.equal(h.run('opens'),0);
 h.handlers.pointerdown(e(30,100));h.handlers.pointercancel(e(30,100));await h.handlers.click(e(30,100));assert.equal(h.run('opens'),0);
 h.handlers.pointerdown(e(30,100));h.handlers.pointerup(e(32,103));await h.handlers.click(e(32,103));assert.equal(h.run('opens'),1);
 h.document.activeElement=null;h.handlers.pointerdown(e(30,100));h.handlers.pointerup(e(30,100));await h.handlers.click(e(30,100));assert.equal(h.run('opens'),2);
});
test('search cells reuse original keypad, selected caret, text switch and stock/quantity sequence',async()=>{
 const h=harness();h.run(`query='鸡精';openFromRow({dataset:{act:'edit',search:'true',id:'cn:9',field:'stock'}})`);
 assert.equal(h.run('screen'),'order');assert.equal(h.run('query'),'鸡精');
 assert.equal(h.run('keypad'),true);assert.equal(h.run('textMode'),false);
 assert.match(h.run('searchHits()'),/class="caret"/);assert.doesNotMatch(h.run('searchHits()'),/<input/);
 assert.match(h.run('orderPad()'),/data-act="mode" data-mode="text"/);
 assert.doesNotMatch(h.run('orderPad()'),/data-act="zero"/);
 h.run(`typeOrderKey('0');advanceOrder()`);assert.equal(h.run(`draft.items['cn:9'].stock`),'0');assert.equal(h.run('editField'),'qty');
 assert.match(h.run('orderPad()'),/data-act="zero"/);
 h.run(`typeOrderKey('3')`);assert.equal(h.run(`qtyOf('cn:9')`),'3');
 h.run('advanceOrder()');assert.equal(h.run('keypad'),false);
 assert.equal(JSON.parse(h.saved.get('ccx-redesign-draft-v2')).draft.items['cn:9'].quantity,'3');
 h.run(`openOrderKey('cn:9','stock');textMode=true;`);assert.match(h.run('searchHits()'),/<input class="plain"/);
 const plain={value:'半箱'};h.document.querySelector=s=>s==='input.plain'?plain:null;
 h.run('readPlain()');assert.equal(h.run(`stockShown(product('cn:9'))`),'半箱');
 const mode={dataset:{act:'mode',mode:'num'}};
 await h.handlers.click({target:{closest(s){return s==='[data-act]'?mode:null;}}});
 assert.equal(h.run('textMode'),false);assert.equal(h.run('editRaw'),'半箱');
});
test('next field follows visible search results and Other only offers quantity',()=>{
 const h=harness();h.run(`query='豆腐';globalThis.hits=catalog().filter(p=>S.matches(p,query,aliasesOf(p)));openOrderKey(hits[0].id,'qty');advanceOrder();`);
 assert.equal(h.run('editId'),h.run('hits[1].id'));assert.equal(h.run('editField'),'stock');
 h.run(`query='탕용기';commitOrderEdit();`);assert.doesNotMatch(h.run('searchHits()'),/data-field="stock"/);
 h.run(`openOrderKey('other:11','qty')`);assert.throws(()=>h.run(`typeOrderKey('2')`),/单位/);
 assert.equal(h.run(`qtyOf('other:11')`),'');
});
test('cancel and re-enter an order quantity in search without changing stock',()=>{
 const h=harness();h.run(`query='鸡精';applyQty('cn:9','5');openOrderKey('cn:9');cancelLine('cn:9');`);
 assert.equal(h.run(`qtyOf('cn:9')`),'');assert.equal(h.run('keypad'),true);
 assert.doesNotMatch(h.run('orderPad()'),/data-act="undo"|撤销/);
 h.run("typeOrderKey('5')");assert.equal(h.run(`qtyOf('cn:9')`),'5');assert.equal(h.run('query'),'鸡精');
 assert.equal(h.run(`stockShown(product('cn:9'))`),'');
 h.run(`openOrderKey('cn:9','stock');typeOrderKey('2');advanceOrder();advanceOrder(-1);`);
 assert.equal(h.run('editField'),'stock');assert.equal(h.run(`stockShown(product('cn:9'))`),'2');
 h.run("typeOrderKey('del')");assert.equal(h.run(`stockShown(product('cn:9'))`),'');
 assert.equal(h.run(`qtyOf('cn:9')`),'5');
});
test('cancel search restores original category/scroll; incomplete input cannot silently disappear',()=>{
 const h=harness();h.run(`orderCat='cn';rememberSearchOrigin();query='鸡精';openOrderKey('cn:9');typeOrderKey('2');typeOrderKey('.');cancelFind();`);
 assert.equal(h.run('query'),'鸡精');assert.equal(h.run('keypad'),true);
 h.run(`typeOrderKey('5');cancelFind()`);assert.equal(h.run('query'),'');assert.equal(h.run('orderCat'),'cn');assert.equal(h.window.scrollY,80);
 assert.equal(h.run(`qtyOf('cn:9')`),'2.5');
});
test('boss can correct inventory with confirmation without changing the submitted snapshot',()=>{
 const h=harness();h.run(`buildSample('boss');screen='count';query='감자';`);const before=h.run('order.snapshot');
 assert.match(h.run('searchHits()'),/data-field="stock"/);
 h.ctx.confirm=()=>false;h.run(`openOrderKey('kr:7','stock')`);assert.equal(h.run('editId'),null);
 h.ctx.confirm=()=>true;h.run(`openOrderKey('kr:7','stock');typeOrderKey('0');closePad()`);assert.equal(h.run(`stocks['kr:7']`),'0');
 h.run(`openOrderKey('kr:7');typeOrderKey('1');typeOrderKey('1')`);assert.equal(h.run(`qtyOf('kr:7')`),'11');
 h.run(`typeOrderKey('del');typeOrderKey('0')`);assert.equal(h.run(`qtyOf('kr:7')`),'10');
 h.run(`cancelLine('kr:7');typeOrderKey('1');typeOrderKey('0')`);assert.equal(h.run(`qtyOf('kr:7')`),'10');
 assert.equal(h.run('order.snapshot'),before);
});
test('text stock 0 is inventory zero, cloud text quantity blocks close/save and local failure is explicit',async()=>{
 const h=harness();h.run(`query='鸡精';openOrderKey('cn:9','stock');textMode=true;`);
 const plain={value:'0'};h.document.querySelector=s=>s==='input.plain'?plain:null;
 h.run('readPlain()');assert.equal(h.run(`stockShown(product('cn:9'))`),'0');
 h.document.querySelector=()=>null;h.run(`textMode=false;commitOrderEdit();buildSample('boss');openOrderKey('cn:9');textMode=true;`);
 plain.value='两箱';h.document.querySelector=s=>s==='input.plain'?plain:null;
 assert.equal(h.run('closePad()'),false);assert.equal(h.run('textMode'),true);
 assert.match(h.run('lastToast'),/只能存数字/);
 const local=harness();local.run(`openOrderKey('cn:9');globalThis.realSave=localStorage.setItem;localStorage.setItem=()=>{throw Error('quota')}`);
 assert.throws(()=>local.run(`typeOrderKey('5')`),/本机保存失败/);
 assert.equal(local.run('localSaveFailed'),true);
 local.run('localStorage.setItem=realSave;commitOrderEdit()');assert.equal(local.run('localSaveFailed'),false);
});

test('template unit choices persist independently, export correctly and lock submitted inventory',()=>{
 const h=harness();h.run(`member={role:'owner'};selectUnit('cn:45','stock','봉');selectUnit('cn:45','qty','박스');applyQty('cn:45','2');`);
 assert.equal(h.run(`draft.items['cn:45'].stockUnit`),'봉');assert.equal(h.run(`draft.items['cn:45'].unit`),'박스');
 assert.match(h.run(`blockText('cn')`),/연근분모자 2박스/);
 assert.match(h.run(`countRows()`),/data-row/);
 assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items['cn:45'].unit,'박스');
 assert.throws(()=>h.run(`selectUnit('cn:45','qty','袋')`),/模板/);
 h.run(`buildSample('boss');sample=false;baseQty={...order.quantities};member={role:'editor'};globalThis.originalStock=order.snapshot;selectUnit('other:11','qty','몸통만');applyQty('other:11','3');`);
 assert.equal(h.run('dirtyCount()'),1);assert.match(h.run(`blockText('other')`),/탕용기\(소\) 3몸통만/);
 assert.equal(h.run('order.snapshot===originalStock'),true);
 h.ctx.confirm=()=>true;h.run(`selectUnit('cn:45','stock','박스')`);assert.equal(h.run(`order.stockUnits['cn:45']`),'박스');
 h.run(`order.orderStage='finalized'`);assert.throws(()=>h.run(`selectUnit('other:11','qty','세트')`),/只能查看/);
});
test('unit-only edits save, remain dirty on failure and record old and new units',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'unit-only-save'};
 h.run(`buildSample('boss');sample=false;baseQty={...order.quantities};member={role:'editor'};selectUnit('cn:45','qty','봉');api={save:async()=>{throw Error('断网')}};`);
 await assert.rejects(h.run('saveOrder()'),/断网/);assert.equal(h.run('dirtyCount()'),1);
 h.run(`api={save:async(id,base,q,mid,patch)=>({...base,quantities:{...q},units:{...patch.units},revision:2}),history:async()=>[]};`);
 await h.run('saveOrder()');assert.equal(h.run('dirtyCount()'),0);assert.equal(h.run(`baseUnits['cn:45']`),'봉');
 const html=h.run(`C.historyHtml(catalog(),[{revision:2,quantities:{'cn:45':2000},units:{'cn:45':'봉'}},{revision:1,quantities:{'cn:45':2000},units:{'cn:45':'박스'}}],false)`);
 assert.match(html,/2박스 → 2봉/);
});

for(const failure of ['network','json','http','shape']){
 test(`preview config ${failure} failure preserves local recovery while production stays locked`,async()=>{
  for(const production of [false,true]){
   const h=harness(production),requests=[];
   h.run(`draft.items['cn:9'].quantity='12';draft.items['cn:9'].decision='order';draft.items['kr:3'].stock='0';globalThis.envelope=JSON.stringify({draft,pos:2,field:'qty'});localStorage.setItem(KEY,envelope);draft=null;loadArchives=()=>{};`);
   h.ctx.fetch=async url=>{requests.push(url);if(url.includes('firebase-config')){
    if(failure==='network')throw Error('offline');
    return {ok:failure!=='http',json:async()=>{if(failure==='json')throw SyntaxError('bad JSON');return failure==='shape'?null:{enabled:true};}};
   }return {ok:true,json:async()=>url.includes('aliases')?{items:[]}:structuredClone(source)};};
   await h.run('boot()');
   assert.equal(h.run('releaseLocked'),production);
   assert.equal(h.saved.get(h.run('KEY')),h.run('envelope'));
   if(production){assert.equal(h.run('draft'),null);assert.equal(requests.length,1);assert.match(h.run('app.innerHTML'),/暂时无法连接川川香/);}
   else{
    assert.equal(h.run(`draft.items['cn:9'].quantity`),'12');assert.equal(h.run(`draft.items['kr:3'].stock`),'0');
    assert.match(h.run('backupMessage()'),/配置加载失败.*暂未备份/);
    assert.match(h.run('moreHtml()'),/保存这份盘货备份/);
    h.run(`Core().edit(draft,'cn:9','quantity','13');persistLocal()`);
    assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items['cn:9'].quantity,'13');
   }
  }
 });
}

test('More separates backup, account and history without losing tools or changing permissions',()=>{
 const h=harness(true);h.run(`releaseLocked=false;member={role:'owner',name:'大伟'};api={};`);
 let html=h.run('moreHtml()');
 for(const title of ['账号 · 大伟','盘货日期','查订单','修改记录','数据备份与恢复','账号设置','历史资料','作废当前盘货'])assert.ok(html.includes(title),title);
 for(const act of ['backup-export','restore-file','fresh','logout'])assert.ok(html.includes('data-act="'+act+'"'),act);
 assert.doesNotMatch(html,/data-act="sample"|备用工具|moreTools/);
 for(const id of ['backup','account','history','legacy','restart','home'])assert.ok(html.includes('data-more-section="'+id+'"'),id);
 assert.match(html,/data-act="find-date"/);assert.match(html,/data-act="fixed-link"/);
 h.handlers.toggle({target:{dataset:{moreSection:'history'},open:true}});h.run(`morePane='archive'`);html=h.run('moreHtml()');assert.match(html,/data-more-section="history" open/);assert.match(html,/只看已经确认的旧单/);
 h.run(`buildSample('boss');sample=false;member={role:'editor',name:'老板娘'};api={};`);html=h.run('moreHtml()');
 for(const act of ['restore-file','fresh','backup-export','legacy-import'])assert.ok(!html.includes('data-act="'+act+'"'),act);
 assert.match(html,/data-act="order-backup"/);assert.match(html,/id="pass"/);
 assert.match(html,/当前打开的订单/);assert.match(html,/下载备份不会把修改上传云端/);
 const preview=harness();assert.match(preview.run('moreHtml()'),/data-act="sample"/);
});
test('reviewed count has next-count entry, unfinished count has explicit discard and help',()=>{
 const h=harness(true);h.run(`member={role:'owner'};draft.status='reviewed'`);
 assert.match(h.run('moreHtml()'),/开始下一次盘货/);assert.doesNotMatch(h.run('moreHtml()'),/>作废当前盘货</);
 h.run(`draft.status='draft'`);assert.match(h.run('moreHtml()'),/作废当前盘货的说明/);
 assert.match(h.run('moreHtml()'),/这不是删除云端订单/);
});

test('search lifts results above native keyboard without changing order or input; resize follows viewport',()=>{
 const h=harness();let top=430;const moves=[];
 h.window.scrollBy=(x,y)=>{moves.push(y);top-=y;};
 h.document.querySelector=s=>s==='.search'?{getBoundingClientRect:()=>({top})}:s==='.banner'?{getBoundingClientRect:()=>({bottom:58})}:null;
 h.run(`buildSample('boss');globalThis.beforeSearch=JSON.stringify(order);query='土豆';`);
 h.handlers.focusin({target:{id:'find'}});
 assert.equal(top,66);assert.equal(h.document.activeElement,h.find);
 assert.equal(h.run('JSON.stringify(order)===beforeSearch'),true);
 h.window.visualViewport.offsetTop=25;h.window.visualViewport.height=300;top=350;
 h.viewportHandlers.resize();assert.equal(top,66);
 h.document.activeElement=null;const count=moves.length;h.viewportHandlers.resize();assert.equal(moves.length,count);
});
test('search viewport respects counting sticky bar and ignores unfocused/keypad mode',()=>{
 const h=harness();let top=500;
 h.window.scrollBy=(x,y)=>{top-=y;};
 h.document.querySelector=s=>s==='.search'?{getBoundingClientRect:()=>({top})}:s==='.bar'?{getBoundingClientRect:()=>({bottom:190})}:null;
 h.run(`screen='count';scrollSearch()`);assert.equal(top,198);
 h.run(`textMode=true;scrollActive=()=>{globalThis.numericScrolled=true}`);
 top=500;h.viewportHandlers.resize();assert.equal(h.run('numericScrolled'),true);assert.equal(top,500);
});

test('reviewed local record resumes its exact cloud order after fixed-entry reload, then quantities save and reload',async()=>{
 const h=harness();h.window.history={replaceState(){}};h.ctx.crypto={randomUUID:()=> 'test-save-order-state'};
 h.run(`member={role:'owner',name:'大伟'};user={uid:'test-owner'};Core().edit(draft,'kr:7','quantity','1');
 for(const p of draft.catalog){draft.seen[p.id]=true;Core().finish(draft,p.id,p.id!=='kr:7');}
 api={create:async(id,payload)=>{globalThis.remote={id,...payload,revision:1,orderStage:'pending'};return C.clone(remote)},read:async id=>{if(id!==remote.id)throw Error('wrong order');return C.clone(remote)},history:async()=>[],save:async(id,base,q,mutation,patch)=>{C.assertRevision(remote.revision,base.revision);remote={...remote,quantities:{...q},units:patch.units,revision:remote.revision+1};return C.clone(remote)}};`);
 await h.run('confirmShare()');assert.equal(h.run('order.id'),h.run('C.cloudOrderId(draft.id,MODE.test)'));
 assert.equal(h.run('draft.status'),'reviewed');
 h.run(`order=null;screen='count';loadLocal()`);assert.equal(h.run('screen'),'order');
 assert.doesNotMatch(h.run('draftOrderHtml()'),/盘货中|盘货草稿预览/);
 await h.run('resumeReviewedOrder()');h.run(`openOrderKey('kr:7');applyQty('kr:7','3');editRaw='3';`);
 await h.run('saveOrder()');assert.equal(h.run("remote.quantities['kr:7']"),3000);
 h.run('order=null');await h.run('resumeReviewedOrder()');assert.equal(h.run("order.quantities['kr:7']"),3000);
 assert.equal(h.run('draft.items["kr:7"].quantity'),'1');
});
test('reviewed local record cannot open editable keypad when cloud read fails; draft and other cloud order preserved',async()=>{
 const h=harness();h.run(`draft.status='reviewed';member={role:'owner'};api={read:async()=>{throw Error('断网')}};globalThis.originalDraft=JSON.stringify(draft)`);
 h.run(`openOrderKey('kr:7')`);assert.equal(h.run('keypad'),false);assert.equal(h.run('editId'),null);
 assert.throws(()=>h.run(`applyQty('kr:7','2')`),/云端订单/);
 await h.run('resumeReviewedOrder()');assert.equal(h.run('order'),null);assert.match(h.run('status'),/断网/);
 assert.equal(h.run('JSON.stringify(draft)===originalDraft'),true);
 h.run(`draft.status='draft';globalThis.reads=0;api.read=async()=>{reads++}`);await h.run('resumeReviewedOrder()');assert.equal(h.run('reads'),0);
 h.run(`draft.status='reviewed';order={id:'other-open-order'}`);await h.run('resumeReviewedOrder()');assert.equal(h.run('order.id'),'other-open-order');assert.equal(h.run('reads'),0);
});
test('finalized cloud order never opens keypad, pending cloud order does',()=>{
 const h=harness();h.run(`buildSample('boss');order.orderStage='finalized';keypad=false;openOrderKey('kr:7')`);assert.equal(h.run('keypad'),false);
 h.run(`order.orderStage='pending';openOrderKey('kr:7')`);assert.equal(h.run('keypad'),true);
});

test('order screen keeps only current order; More owns lookup and accessible help',()=>{
 const h=harness();h.run(`buildSample('boss');sample=false;member={role:'editor'};api={};`);
 assert.doesNotMatch(h.run('orderHtml()'),/data-order-entry|data-act="latest-order"|data-act="find-date"/);
 const more=h.run('moreHtml()');assert.match(more,/data-act="latest-order">查看最新订单/);
 assert.doesNotMatch(more,/data-act="check-latest"/);
 assert.match(more,/aria-label="查看最新订单的说明"/);assert.match(more,/若当前有未保存的修改/);
 assert.match(h.run('orderContentHtml()'),new RegExp(h.run('order.date')));
 h.run(`order=null`);assert.match(h.run('orderContentHtml()'),/更多 → 查订单/);
 for(const file of ['ordering/index.html','redesign-preview/index.html']){
  const html=fs.readFileSync(require.resolve('../'+file),'utf8');assert.match(html,/data-tab="order">订单</);assert.doesNotMatch(html,/今日订单/);
 }
});
test('latest button protects edits, then opens latest submitted order in order tab',async()=>{
 const h=harness();h.window.history={replaceState(){}};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};baseUnits={...order.units};screen='more';globalThis.latestFixture=C.clone(order);latestFixture.id='test-count-new';latestFixture.date='2026-10-19';globalThis.reads=0;api={listPage:async()=>({records:[latestFixture],hasMore:false}),read:async()=>{reads++;return C.clone(latestFixture)},history:async()=>[]};order.quantities['cn:9']+=1000;`);
 const b={dataset:{act:'latest-order'}},event={target:{closest:s=>s==='[data-act]'?b:null}};
 await h.handlers.click(event);assert.equal(h.run('reads'),0);assert.equal(h.run('screen'),'more');assert.match(h.run('lastToast'),/先保存/);
 h.run('baseQty={...order.quantities}');await h.handlers.click(event);
 assert.equal(h.run('order.id'),'test-count-new');assert.equal(h.run('order.date'),'2026-10-19');assert.equal(h.run('screen'),'order');
});
test('search return label does not change close-keypad or retained quantity behavior',()=>{
 const h=harness();h.run(`buildSample('boss');query='柠檬';openOrderKey('kr:7');typeOrderKey('2');`);
 assert.match(h.run(`searchBar('search')`),/>返回订单<\/button>/);
 h.run('closePad()');assert.equal(h.run('query'),'柠檬');const before=h.run(`JSON.stringify(order.quantities)`);
 h.run('cancelFind()');assert.equal(h.run('query'),'');assert.equal(h.run('screen'),'order');assert.equal(h.run(`JSON.stringify(order.quantities)`),before);
 h.run(`screen='count'`);assert.match(h.run(`searchBar('search')`),/>取消<\/button>/);
});
test('pending supplier buttons are disabled; finalized and draft exports retain distinct behavior',()=>{
 const h=harness();h.run(`buildSample('boss');sample=false;member={role:'editor'};`);
 let html=h.run(`blockHtml('kr')`);assert.match(html,/定稿后可复制或分享订货文字/);
 for(const act of ['copy','share'])assert.match(html,new RegExp('data-act="'+act+'"[^>]*disabled'));
 h.run(`order.orderStage='finalized'`);html=h.run(`blockHtml('kr')`);
 assert.doesNotMatch(html,/data-act="(?:copy|share)"[^>]*disabled/);assert.match(html,/复制本类订货文字/);assert.match(html,/分享本类订货文字/);
 h.run('order=null;history=[];heldPrev={}');html=h.run(`blockHtml('kr')`);assert.match(html,/本分类暂无订货商品/);assert.match(html,/data-act="(?:copy|share)"[^>]*disabled/);
});
test('fixed entry copy reports only copied; help dismisses without switching orders',async()=>{
 const h=harness();h.ctx.navigator={clipboard:{writeText:async()=>{}}};
 const b={dataset:{act:'fixed-link'}},help={open:true,contains:()=>false};
 const listeners={};
 h.document.addEventListener=(name,fn)=>{listeners[name]=fn;};
 h.document.querySelector=s=>s==='.action-help[open]'&&help.open?help:null;
 h.run('Entry.outside.bindHelp(document)');
 const tap=async()=>{
  let stopped=false,prevented=false;
  const e={target:{closest:s=>s==='[data-act]'?b:null},clientX:20,clientY:20,button:0,pointerId:3,
   timeStamp:30,detail:1,stopImmediatePropagation(){stopped=true;},preventDefault(){prevented=true;}};
  listeners.pointerdown(e);listeners.pointerup(e);listeners.click(e);
  if(!stopped)await h.handlers.click(e);
  return [stopped,prevented];
 };
 assert.deepEqual(await tap(),[true,true]);assert.equal(help.open,false);assert.equal(h.run('globalThis.lastToast'),undefined);
 assert.deepEqual(await tap(),[false,false]);
 assert.equal(h.run('lastToast'),'已复制');assert.equal(help.open,false);assert.equal(h.run('screen'),'order');
});
test('save status stays pending until confirmed, persists after audit failure, and never hides unsaved edits',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'save-test-id'};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};order.quantities['cn:9']=2000;api={save:(id,base,q)=>new Promise(resolve=>globalThis.finishSave=()=>resolve({...base,quantities:{...q},revision:2})),history:async()=>{throw Error('audit offline')}};`);
 const saving=h.run('saveOrder()');assert.equal(h.run('orderSaveMessage()'),'正在保存到云端…');assert.match(h.run('dockHtml()'),/data-act="save" disabled/);
 h.run('finishSave()');await saving;assert.match(h.run('orderSaveMessage()'),/^已保存到云端 · \d\d:\d\d$/);
 assert.match(h.run('dockHtml()'),/已保存到云端/);
 h.run(`order.quantities['cn:9']=3000`);assert.match(h.run('dockHtml()'),/有 1 处改动/);assert.match(h.run('orderSaveMessage()'),/当前还有修改未保存/);
 h.run('sessionEpoch++');assert.equal(h.run('orderSaveMessage()'),'');
});
for(const code of ['unavailable','ccx/conflict'])test('failed save preserves edits and visible status: '+code,async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'save-test-id'};h.ctx.failureCode=code;
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};order.quantities['cn:9']=2000;api={save:async()=>{const e=Error('failure');e.code=failureCode;throw e;}};`);
 await assert.rejects(h.run('saveOrder()'),/failure/);
 assert.equal(h.run(`order.quantities['cn:9']`),2000);assert.equal(h.run('dirtyCount()'),1);
 assert.match(h.run('orderSaveMessage()'),code==='ccx/conflict'?/本次未保存/:/未能确认云端保存成功/);
 assert.doesNotMatch(h.run('dockHtml()'),/data-act="save" disabled/);
});

test('starting next count preserves recovery copy and cannot discard unsaved order edits',()=>{
 const h=harness(true);h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'new-count'};
 h.run(`member={role:'owner'};draft.status='reviewed';globalThis.oldDraft=draft;flushCloud=()=>{};`);
 h.run('startFreshCount()');assert.notEqual(h.run('draft.id'),h.run('oldDraft.id'));assert.equal(h.run('screen'),'count');assert.equal(h.run('order'),null);
 assert.ok([...h.saved.keys()].some(k=>k.includes(':recovery:')));
 h.run('dirtyCount=()=>1');assert.throws(()=>h.run('startFreshCount()'),/先保存/);
});
test('failed new-count local write keeps original draft and current order',()=>{
 const h=harness(true);h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'new-count'};
 h.run(`member={role:'owner'};globalThis.oldDraft=draft;globalThis.write=localStorage.setItem;localStorage.setItem=(k,v)=>{if(k===KEY)throw Error('quota');write(k,v)};`);
 assert.throws(()=>h.run('startFreshCount()'),/本机保存失败/);assert.equal(h.run('draft===oldDraft'),true);
});

test('submitted count list and search show linked order quantities without rewriting original count',()=>{
 const h=harness(true);h.run(`member={role:'owner'};draft.status='reviewed';screen='count';const p=draft.catalog.find(p=>p.name==='감자수제비');globalThis.testId=p.id;globalThis.original=JSON.stringify(draft);order={id:C.cloudOrderId(draft.id,MODE.test),snapshot:JSON.stringify(draft),quantities:{[testId]:2000},units:Object.fromEntries(draft.catalog.map(p=>[p.id,p.unit])),orderStage:'pending'};baseQty={...order.quantities};baseUnits={...order.units};`);
 assert.equal(h.run('countLinkedOrder()'),true);assert.equal(h.run(`cellText(draft.catalog.find(p=>p.id===testId),'qty')`),'2');
 assert.match(h.run('countRows()'),/<b>2<\/b>/);h.run(`query='土豆面片'`);assert.match(h.run('countRows()'),/<b>2<\/b>/);
 assert.equal(h.run('JSON.stringify(draft)'),h.run('original'));
 h.run(`order.quantities[testId]=3500`);assert.match(h.run('countNotice()'),/有修改未保存/);assert.match(h.run('countRows()'),/<b>3.5<\/b>/);
 h.run(`order.quantities[testId]=0`);assert.equal(h.run(`cellText(draft.catalog.find(p=>p.id===testId),'qty')`),'');
 assert.equal(h.run(`cellText(draft.catalog.find(p=>p.id===testId),'stock')`),'');
});
test('owner opens historical order while local draft differs: both tabs show opened order, draft remains separate',async()=>{
 const h=harness(true);h.ctx.crypto={randomUUID:()=> 'context-save-01'};
 h.run(`member={role:'owner'};globalThis.localDraft=JSON.stringify(draft);const d=Core().create(source,'2026-10-18','count-history');order={id:'count-history',date:d.date,revision:2,snapshot:JSON.stringify(d),quantities:Object.fromEntries(d.catalog.map(p=>[p.id,p.id==='kr:38'?2000:0])),units:Object.fromEntries(d.catalog.map(p=>[p.id,p.unit||''])),orderStage:'pending'};rememberStocks();baseQty={...order.quantities};baseUnits={...order.units};screen='count';query='土豆面片';`);
 assert.equal(h.run('countLinkedOrder()'),false);assert.equal(h.run('sharedCount()'),true);
 assert.match(h.run('countHtml()'),/2026-10-18/);assert.match(h.run('countRows()'),/<b>2<\/b>/);
 h.run(`applyQty('kr:38','5');tryLeave('order')`);assert.match(h.run(`blockHtml('kr')`),/5봉/);
 h.run(`tryLeave('count');query='土豆面片'`);assert.match(h.run('countRows()'),/<b>5<\/b>/);
 assert.equal(h.run('JSON.stringify(draft)'),h.run('localDraft'));
 assert.throws(()=>h.run('returnToDraft()'),/先保存/);
 h.run(`api={save:async(id,base,q,mid,patch)=>({...C.clone(base),...patch,quantities:q,revision:base.revision+1}),history:async()=>[]};historyReplace=()=>{};`);
 await h.run('saveOrder()');assert.equal(h.run('dirtyCount()'),0);
 h.run(`order=C.clone(order);rememberStocks();query='土豆面片'`);assert.match(h.run('countRows()'),/<b>5<\/b>/);
 h.run('returnToDraft()');assert.equal(h.run('order'),null);assert.equal(h.run('JSON.stringify(draft)'),h.run('localDraft'));
});
test('owner on another device with no local draft still sees same opened order in count',()=>{
 const h=harness();h.run(`buildSample('boss');sample=false;member={role:'owner'};draft=null;screen='count';query='柠檬'`);
 assert.equal(h.run('sharedCount()'),true);assert.match(h.run('countRows()'),/<b>3<\/b>/);
});
test('order list and search display inventory text without inventory editing controls',()=>{
 const h=harness();h.run(`buildSample('boss');sample=false;member={role:'editor'};stocks['kr:9']='0';screen='order';query='柠檬'`);
 assert.match(h.run(`blockHtml('kr')`),/库存 0개/);assert.doesNotMatch(h.run(`blockHtml('kr')`),/data-field="stock"|search-cell/);
 assert.doesNotMatch(h.run('searchHits()'),/data-field="stock"|data-unit="cn:45" data-field="stock"/);
 h.run(`openOrderKey('kr:9','stock')`);assert.equal(h.run('editId'),null);assert.match(h.run('lastToast'),/盘货页/);
});
test('linked reviewed count shows selected order unit read-only, keeping stock unit and original unit',()=>{
 const h=harness(true);h.run(`screen='count';draft.status='reviewed';draft.items['cn:45'].unit='박스';draft.items['cn:45'].stockUnit='봉';order={id:C.cloudOrderId(draft.id,MODE.test),quantities:{'cn:45':2000},units:{'cn:45':'봉'}};`);
 assert.equal(h.run(`countUnit(draft.catalog.find(p=>p.id==='cn:45'))`),'봉');
 const cell=h.run(`countCell(draft.catalog.find(p=>p.id==='cn:45'),0,'qty')`);
 assert.match(cell,/<b>2<\/b>/);assert.match(cell,/<span class="cell-unit">봉<\/span>/);assert.doesNotMatch(cell,/data-act|<select/);
 assert.equal(h.run(`draft.items['cn:45'].unit`),'박스');
});

test('both members edit the same pending inventory and quantities across count/list/search, with save feedback',async()=>{
 for(const role of ['owner','editor']){
  const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'inventory-save-001'};
  h.run(`buildSample('boss');sample=false;member={role:'${role}'};draft=JSON.parse(order.snapshot);order.id=C.cloudOrderId(draft.id,MODE.test);baseQty={...order.quantities};baseUnits={...order.units};rememberStocks();screen='count';query='土豆面片';globalThis.beforeSnapshot=order.snapshot;globalThis.beforeQty=JSON.stringify(order.quantities);`);
  h.run(`openOrderKey('kr:38','stock');typeOrderKey('0');closePad()`);
  assert.equal(h.run('screen'),'count');assert.equal(h.run(`stockShown(product('kr:38'))`),'0');assert.equal(h.run('JSON.stringify(order.quantities)'),h.run('beforeQty'));
  assert.match(h.run('countHtml()'),/有 1 处改动 · 立即保存/);
  h.run(`tryLeave('order')`);assert.match(h.run('searchHits()'),/<b>0<\/b>/);
  h.run(`applyQty('kr:38','2');tryLeave('count')`);assert.match(h.run('countRows()'),/<b>2<\/b>/);
  h.run(`api={save:async(id,base,q,mutation,patch)=>({...C.clone(base),...patch,quantities:{...q},revision:base.revision+1}),history:async()=>[]}`);
  await h.run('saveOrder()');assert.equal(h.run('dirtyCount()'),0);assert.match(h.run('countHtml()'),/已保存到云端/);
  assert.equal(h.run('order.snapshot'),h.run('beforeSnapshot'));assert.equal(h.run(`C.inventorySnapshot(order).items['kr:38'].stock`),'0');
  h.run(`order=C.clone(order);rememberStocks()`);assert.equal(h.run(`stocks['kr:38']`),'0');
  assert.equal(h.run(`Recovery.fromOrder(order,source).draft.items['kr:38'].stock`),'0');
  h.run(`order.orderStage='finalized'`);assert.match(h.run('countRows()'),/aria-disabled="true"/);assert.throws(()=>h.run(`applyOrderValue('kr:38','stock','3')`),/只能查看/);
 }
});
test('inventory save failures, conflicts, in-flight edits and blank vs zero remain visible in count',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'inventory-failure'};
 h.run(`buildSample('boss');sample=false;member={role:'editor'};baseQty={...order.quantities};rememberStocks();screen='count';applyOrderValue('kr:38','stock','0');api={save:async()=>{throw Object.assign(Error('冲突'),{code:'ccx/conflict'})}}`);
 await assert.rejects(h.run('saveOrder()'));assert.match(h.run('countHtml()'),/本次未保存/);assert.equal(h.run('dirtyCount()'),1);
 h.run(`orderAutoBlocked=false;api.save=(id,base,q,mid,patch)=>new Promise(resolve=>{globalThis.finishSave=()=>resolve({...C.clone(base),...patch,quantities:{...q},revision:base.revision+1})});api.history=async()=>[];`);
 const saving=h.run('saveOrder()');assert.match(h.run('countHtml()'),/正在保存到云端/);
 h.run(`applyOrderValue('kr:38','stock','');finishSave()`);await saving;
 assert.equal(h.run(`stocks['kr:38']`),'');assert.equal(h.run('dirtyCount()'),1);assert.match(h.run('countHtml()'),/当前还有修改未保存/);
 const log=h.run(`C.historyHtml(catalog(),[{...order,stockEdits:{'kr:38':''},revision:3},{...order,stockEdits:{'kr:38':'0'},revision:2}],false)`);assert.match(log,/库存 0봉 → 未填写/);
});

test('new count units use the confirmed 16 stock units without changing catalog/order units or historical source',()=>{
 const before=JSON.stringify(source),d=Core.create(source,'2026-10-22','count-units');
 const expected={'kr:31':'개','cn:21':'包','kr:43':'개','cn:9':'包','cn:12':'包','cn:13':'包','cn:14':'包','cn:25':'통','cn:33':'包','cn:37':'包','cn:39':'瓶','cn:42':'단','cn:44':'包','cn:45':'包','cn:46':'包','cn:47':'包'};
 assert.equal(Object.keys(expected).length,16);
 for(const p of source.products){assert.equal(d.items[p.id].stockUnit,expected[p.id]??p.unit??'');assert.equal(d.items[p.id].unit,p.unit||'');assert.equal(d.items[p.id].stock,'');}
 assert.equal(JSON.stringify(source),before);assert.equal(d.catalog.length,152);assert.equal(d.items['cn:56'].stockUnit,'봉');
});
function autosaveHarness(role='owner'){
 const h=harness();h.ctx.crypto={randomUUID:()=> 'autosave-test-id'};h.ctx.navigator={onLine:true};h.window.history={replaceState(){}};
 h.run(`buildSample('boss');sample=false;member={role:'${role}',name:'tester'};user={uid:'${role}'};baseQty={...order.quantities};baseUnits={...order.units};rememberStocks();api={history:async()=>[]};beginOrderSession(order);globalThis.saves=[];api.save=async(id,base,q,mid,patch)=>{saves.push({q:C.clone(q),mid,patch:C.clone(patch)});return {...C.clone(base),...patch,quantities:{...q},revision:base.revision+1};};`);
 return h;
}
test('both roles debounce shared edits and retain the keypad; no save of an incomplete decimal',async()=>{
 for(const role of ['owner','editor']){
  const h=autosaveHarness(role);const timers=new Map();let seq=0;h.ctx.setTimeout=(f,ms)=>{timers.set(++seq,{f,ms});return seq;};h.ctx.clearTimeout=i=>timers.delete(i);
  h.run(`editId='kr:7';editField='qty';editRaw='1';applyQty(editId,'1');orderEdited()`);
  assert.equal([...timers.values()].filter(t=>t.ms===1500).length,1);
  h.run(`editRaw='12';applyQty(editId,'12');orderEdited()`);
  assert.equal([...timers.values()].filter(t=>t.ms===1500).length,1);assert.equal(h.run('saves.length'),0);
  h.run(`editRaw='12.';orderEdited()`);await h.run('flushOrder()');assert.equal(h.run('saves.length'),0);
  assert.match([...h.saved.values()].find(x=>x.includes('ccx-order-edit-1')),/12\./);
  h.run(`editRaw='12.5';applyQty(editId,editRaw);orderEdited()`);await h.run('flushOrder()');
  assert.equal(h.run('saves.length'),1);assert.equal(h.run(`saves[0].q['kr:7']`),12500);assert.equal(h.run('editId'),'kr:7');assert.equal(h.run('dirtyCount()'),0);assert.match(h.run('orderSaveMessage()'),/已保存到云端/);
 }
});
test('shared autosave offline, single in-flight request, later input, and retry use no silent overwrites',async()=>{
 const h=autosaveHarness();h.run(`applyQty('kr:7','2');orderEdited();navigator.onLine=false`);await h.run('flushOrder()');assert.equal(h.run('saves.length'),0);assert.match(h.run('orderSaveMessage()'),/断网/);
 h.run(`navigator.onLine=true;api.save=(id,base,q,mid,patch)=>new Promise(resolve=>{saves.push({mid});globalThis.finish=()=>resolve({...C.clone(base),...patch,quantities:{...q},revision:base.revision+1})});`);
 const a=h.run('flushOrder()'),b=h.run('saveOrder()');assert.equal(h.run('saves.length'),1);
 h.run(`applyQty('kr:7','3');orderEdited();finish()`);await Promise.all([a,b]);assert.equal(h.run(`order.quantities['kr:7']`),3000);assert.equal(h.run(`baseQty['kr:7']`),2000);assert.equal(h.run('dirtyCount()'),1);
 const stored=JSON.parse([...h.saved.values()].find(x=>x.includes('ccx-order-edit-1')));assert.equal(stored.base.revision,2);assert.equal(stored.working.quantities['kr:7'],3000);
 h.run(`api.save=async()=>{throw Object.assign(Error('conflict'),{code:'ccx/conflict'})}`);await h.run('flushOrder()');assert.equal(h.run('orderAutoBlocked'),true);const n=h.run('saves.length');await h.run('flushOrder()');assert.equal(h.run('saves.length'),n);
});
test('reload restores unsent edits only against the same revision, including stock zero and unfinished input',async()=>{
 const h=autosaveHarness('editor');h.run(`globalThis.remote=C.clone(order);applyOrderValue('kr:38','stock','0');applyQty('kr:7','2');editId='kr:7';editField='qty';editRaw='2.';orderEdited();order=C.clone(remote);rememberStocks();baseQty={...order.quantities};editId=null;beginOrderSession(order);`);
 assert.equal(h.run(`stocks['kr:38']`),'0');assert.equal(h.run(`order.quantities['kr:7']`),2000);assert.equal(h.run('editRaw'),'2.');assert.equal(h.run('orderAutoBlocked'),false);
 h.run(`order={...remote,revision:8,orderStage:'finalized'};editId=null;beginOrderSession(order)`);assert.equal(h.run('orderAutoBlocked'),true);await h.run('flushOrder()');assert.equal(h.run('saves.length'),0);assert.match(h.run('orderSaveMessage()'),/云端已更新或定稿/);
});
test('another local tab or storage failure pauses automatic writes without false success',async()=>{
 const h=autosaveHarness();h.run(`localStorage.setItem(orderLocalKey,'external edit');applyQty('kr:7','2');orderEdited()`);assert.equal(h.run('orderAutoBlocked'),true);await h.run('flushOrder()');assert.equal(h.run('saves.length'),0);assert.equal(h.saved.get(h.run('orderLocalKey')),'external edit');assert.match(h.run('orderSaveMessage()'),/本机备份失败/);
});
test('subsequent edits after a successful autosave retain a usable journal and save again',async()=>{
 const h=autosaveHarness();h.run(`applyQty('kr:7','2');orderEdited()`);await h.run('flushOrder()');
 h.run(`applyQty('kr:7','3');orderEdited()`);assert.equal(h.run('orderAutoBlocked'),false);await h.run('flushOrder()');assert.equal(h.run('saves.length'),2);assert.equal(h.run('order.revision'),3);assert.equal(h.run('dirtyCount()'),0);
});
test('lost acknowledgement retries the same mutation ID; changing account never uploads old edits',async()=>{
 const h=autosaveHarness();h.run(`applyQty('kr:7','2');orderEdited();let attempts=0;const ok=api.save;api.save=async(...args)=>{if(!attempts++){saves.push({mid:args[3]});throw Error('network');}return ok(...args);}`);
 await h.run('flushOrder()');await h.run('flushOrder()');assert.equal(h.run('saves[0].mid'),h.run('saves[1].mid'));assert.equal(h.run('dirtyCount()'),0);
 h.run(`applyQty('kr:7','3');orderEdited();sessionEpoch++;member=null;api=null;user={uid:'different'}`);await h.run('flushOrder()');assert.equal(h.run('saves.length'),2);
});
test('finalization waits for the last save and blocks further editing during the final transaction',async()=>{
 const h=autosaveHarness('editor');h.ctx.confirm=()=>true;
 h.run(`applyQty('kr:7','2');orderEdited();api.save=(id,base,q,mid,patch)=>new Promise(resolve=>globalThis.saved=()=>resolve({...C.clone(base),...patch,quantities:{...q},revision:2}));api.finalize=(id,base)=>new Promise(resolve=>{globalThis.finalBase=base.revision;globalThis.finalized=()=>resolve({...base,orderStage:'finalized',revision:3});});`);
 const saving=h.run('flushOrder()'),final=h.run(`changeOrderStage('finalized')`);assert.equal(h.run('globalThis.finalBase'),undefined);
 h.run('saved()');await saving;await new Promise(resolve=>setImmediate(resolve));assert.equal(h.run('finalBase'),2);
 assert.throws(()=>h.run(`applyQty('kr:7','4')`),/确认订单状态/);assert.throws(()=>h.run(`applyOrderValue('kr:38','stock','4')`),/确认订单状态/);
 h.run('finalized()');await final;assert.equal(h.run('order.orderStage'),'finalized');await h.run('flushOrder()');assert.throws(()=>h.run(`applyQty('kr:7','4')`),/定稿/);
});

test('autosave accepts complete decimal spellings without closing the keypad for either role',async()=>{
 for(const role of ['owner','editor'])for(const raw of ['1.0','01','1.250']){
  const h=autosaveHarness(role);h.run(`editId='kr:7';editField='qty';editRaw='${raw}';keypad=true;applyQty(editId,editRaw);orderEdited()`);
  assert.equal(h.run('unfinishedOrderInput()'),false);await h.run('flushOrder()');
  assert.equal(h.run('saves.length'),1);assert.equal(h.run('dirtyCount()'),0);assert.equal(h.run('editRaw'),raw);assert.equal(h.run('keypad'),true);
 }
});
test('a manual save cannot bypass a failed local journal write',async()=>{
 const h=autosaveHarness();h.run(`applyQty('kr:7','2');localStorage.setItem=()=>{throw Error('quota')}`);
 await assert.rejects(h.run('saveOrder()'),/本机备份失败/);assert.equal(h.run('saves.length'),0);assert.equal(h.run('orderAutoBlocked'),true);
});
test('conflict resolution preserves partial input and does not replace edits made while reading',async()=>{
 const h=autosaveHarness('editor');h.ctx.confirm=()=>true;
 h.run(`globalThis.remote=C.clone(order);applyQty('kr:7','2');editId='kr:7';editField='qty';editRaw='2.';orderEdited();orderAutoBlocked=true;api.read=()=>new Promise(resolve=>globalThis.finishRead=resolve);`);
 const reading=h.run('useCloudOrder()');await new Promise(resolve=>setImmediate(resolve));assert.equal(h.run('typeof finishRead'),'function');h.run(`editRaw='2.5';applyQty(editId,editRaw);finishRead({...remote,revision:2})`);
 await assert.rejects(reading,/读取期间/);assert.equal(h.run(`order.quantities['kr:7']`),2500);
 h.run(`editRaw='2.';api.read=async()=>({...remote,revision:2,orderStage:'finalized'})`);await h.run('useCloudOrder()');
 assert.equal(h.run('order.revision'),2);assert.equal(h.run('order.orderStage'),'finalized');assert.equal(h.run('orderAutoBlocked'),false);
 const recovery=[...h.saved.entries()].filter(([k])=>k.includes(':recovery:')).map(([,v])=>JSON.parse(v));
 assert.equal(recovery.length,1);assert.equal(recovery[0].editor.raw,'2.');assert.equal(recovery[0].working.quantities['kr:7'],2500);
});
test('next count clears an old order URL and refuses an unfinished shared edit',()=>{
 const h=harness(true);h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'next-clean'};let path;
 h.window.history.replaceState=(a,b,p)=>{path=p;};h.ctx.location.href='https://example.test/ordering/?order=count-previous&v=26';
 h.run(`member={role:'owner'};flushCloud=()=>{};startFreshCount()`);
 assert.equal(path,'/ordering/?v=26');assert.equal(h.run('draft.id'),'count-next-clean');assert.equal(h.run('order'),null);
 h.run(`editId='kr:7';editField='qty';editRaw='2.'`);assert.throws(()=>h.run('startFreshCount()'),/完成当前数字/);
});
test('both account screens show the same 16 stock units after submit and reread; historical units remain intact',()=>{
 for(const role of ['owner','editor']){
  const h=autosaveHarness(role);h.run(`screen='count';`);
  for(const [id,unit] of Object.entries(Core.stockDefaults)){
   assert.equal(h.run(`stockUnitOf(product('${id}'))`),unit);
   h.run(`query=product('${id}').name`);assert.match(h.run('searchHits()'),new RegExp(unit));
   assert.equal(h.run(`order.units['${id}']`),source.products.find(p=>p.id===id).unit||'');
  }
  h.run(`globalThis.old=JSON.parse(order.snapshot);old.items['cn:9'].stock='2';old.items['cn:9'].stockUnit='箱';order.snapshot=JSON.stringify(old);rememberStocks();`);
  assert.equal(h.run(`stockUnitOf(product('cn:9'))`),'箱');assert.equal(h.run(`stocks['cn:9']`),'2');
 }
});

test('server key ordering is not a conflict and later inventory input survives',async()=>{
 const h=autosaveHarness('editor');h.run(`applyOrderValue('kr:38','stock','2');applyOrderValue('cn:9','stock','3');orderEdited();api.save=(id,base,q,mid,patch)=>new Promise(resolve=>globalThis.finish=()=>resolve({...C.clone(base),...patch,stockEdits:Object.fromEntries(Object.entries(patch.stockEdits).sort()),quantities:{...q},revision:2}));`);
 const pending=h.run('flushOrder()');h.run(`applyOrderValue('kr:38','stock','4');orderEdited();finish()`);await pending;
 assert.equal(h.run('orderAutoBlocked'),false);assert.equal(h.run(`stocks['kr:38']`),'4');assert.equal(h.run('dirtyCount()'),1);
 const Auto=require('../redesign-preview/order-autosave.cjs');
 const a={quantities:{a:1000,b:0},units:{a:'箱',b:'包'},stockEdits:{b:'0',a:'2'}};
 const b={quantities:{b:0,a:1000},units:{b:'包',a:'箱'},stockEdits:{a:'2',b:'0'}};
 assert.equal(Auto.values(a),Auto.values(b));assert.equal(Auto.choice({working:a},b),'saved');
});

test('count cells show separate saved units without changing blank, zero or historical values',()=>{
 const h=harness();h.run(`screen='count';member={role:'owner'};globalThis.p=product('kr:43');globalThis.i=draft.catalog.findIndex(x=>x.id===p.id);`);
 assert.match(h.run(`countCell(p,i,'stock')`),/<b><\/b><span class="cell-unit">개<\/span>/);
 assert.match(h.run(`countCell(p,i,'qty')`),/<b><\/b><span class="cell-unit">봉<\/span>/);
 h.run(`Core().edit(draft,p.id,'stock','0');Core().edit(draft,p.id,'quantity','1');`);
 assert.match(h.run(`countCell(p,i,'stock')`),/<b>0<\/b>/);
 assert.match(h.run(`countCell(p,i,'qty')`),/<b>1<\/b>/);
 h.run(`draft.items[p.id].stockUnit='봉';globalThis.before=JSON.stringify(draft);`);
 assert.match(h.run(`countCell(p,i,'stock')`),/cell-unit">봉/);
 assert.equal(h.run('JSON.stringify(draft)'),h.run('before'));
 assert.doesNotMatch(h.run('countRows()'),/土豆 · 봉/);
 assert.match(h.run('countHtml()'),/count-columns/);
 h.run(`draft.status='reviewed'`);
 assert.match(h.run(`countCell(p,i,'stock')`),/aria-disabled="true".*cell-unit">봉/);
});

test('draft supplier exports are disabled and blocked for both copy and share',async()=>{
 const h=harness();h.run(`member={role:'owner'};copyOnly=async()=>{throw Error('clipboard touched')};shareOrCopy=async()=>{throw Error('share touched')};`);
 assert.match(h.run(`blockHtml('kr')`),/data-act="copy"[^>]*disabled/);
 assert.match(h.run(`blockHtml('kr')`),/data-act="share"[^>]*disabled/);
 await assert.rejects(h.run(`supplierExport('kr')`),/先完成盘货/);
 await assert.rejects(h.run(`supplierExport('kr',true)`),/先完成盘货/);
});
test('sticky count search and the open order search screen each keep a single input',()=>{
 const h=harness();let scrolled=false;const search={};h.window.scrollBy=()=>{scrolled=true;};
 h.document.querySelector=s=>s==='.search'?search:s==='.bar'?{contains:el=>el===search}:null;
 h.run('scrollSearch()');assert.equal(scrolled,false);
 h.run(`screen='count';member={role:'owner'}`);
 const count=h.run('countHtml()');
 assert.match(h.run(`orderShell('test','')`),/data-act="open-order-search"/);
 assert.doesNotMatch(h.run(`orderShell('test','')`),/id="find"/);
 h.run(`screen='order';orderSearchOpen=true`);
 for(const html of [count,h.run(`orderShell('test','')`)]){
  assert.equal((html.match(/id="find"/g)||[]).length,1);
  assert.ok(/class="bar(?: |")/.test(html.slice(0,html.indexOf('id="find"'))));
  assert.ok(html.indexOf('id="find"')<html.indexOf('id="rows"'));
 }
});

test('draft previous and next stay in filtered cells and preserve zero and blanks',()=>{
 const h=harness();h.run(`screen='count';member={role:'owner'};viewCat='kr';query='豆腐';globalThis.cells=countNavigationCells();pos=cells[0].i;field=cells[0].which;keypad=true;captureEntered();`);
 assert.ok(h.run('cells.length')>1);
 const first=h.run('pos');h.run(`writeCell('0');nextCell();nextCell(-1)`);
 assert.equal(h.run('pos'),first);assert.equal(h.run('field'),'stock');assert.equal(h.run('draft.items[draft.catalog[pos].id].stock'),'0');
 assert.match(h.run('countPad()'),/data-act="prev" disabled/);
 h.run(`nextCell(-1)`);assert.equal(h.run('pos'),first);
 h.run(`writeCell('1.');nextCell()`);assert.equal(h.run('pos'),first);assert.equal(h.run('field'),'stock');
 h.run(`writeCell('');nextCell();nextCell(-1)`);assert.equal(h.run('draft.items[draft.catalog[pos].id].stock'),'');
});
test('order search moves backward through editable cells and skips shared read-only stock',()=>{
 const h=harness();h.run(`query='鸡精';openOrderKey('cn:9','qty');advanceOrder(-1)`);
 assert.equal(h.run('editField'),'stock');assert.equal(h.run('editId'),'cn:9');
 h.run(`advanceOrder();`);assert.equal(h.run('editField'),'qty');
 h.run(`buildSample('boss');query='鸡精';screen='order';`);
 assert.equal(h.run(`orderNavigationCells().every(c=>c.which==='qty')`),true);
 h.run(`order.orderStage='finalized'`);assert.equal(h.run('orderNavigationCells().length'),0);
});

test('peer roles share count rights and current draft status, keeping history open on updates',()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'owner'};peerApi={};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};`);
 assert.equal(h.run('canCount()'),true);h.run(`member={role:'editor'}`);assert.equal(h.run('canCount()'),true);
 assert.doesNotMatch(h.run('currentStageText()'),/双方实时同步/);h.run('cloudReady=true');assert.match(h.run('currentStageText()'),/共同盘货中/);
 h.run(`peerViewing=false;globalThis.before=C.clone(draft);globalThis.remote={...peerBase,revision:2,draft:C.clone(draft)};remote.draft.items['kr:43'].stock='8';peerReceive(remote)`);
 assert.equal(h.run(`draft.items['kr:43'].stock`),'');assert.equal(h.run('peerLatest.revision'),2);
});
test('peer remote cell conflict preserves local input and does not falsely report saved',()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'owner'};peerApi={};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};draft.items['kr:43'].stock='3';globalThis.remote={...peerBase,revision:2,draft:C.clone(peerBase.draft)};remote.draft.items['kr:43'].stock='4';peerReceive(remote)`);
 assert.equal(h.run(`draft.items['kr:43'].stock`),'3');assert.equal(h.run('cloudConflict'),true);assert.equal(h.run('peerBase.revision'),1);
});
test('peer autosave preserves input typed while request is in flight',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'editor'};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};draft.items['kr:43'].stock='3';peerApi={save:()=>new Promise(resolve=>globalThis.saveDone=resolve)};`);
 const saving=h.run('peerSave()');h.run(`globalThis.remote={...peerBase,revision:2,draft:C.clone(draft)};draft.items['cn:9'].quantity='2';draft.items['cn:9'].decision='order';saveDone(remote)`);await saving;
 assert.equal(h.run(`draft.items['cn:9'].quantity`),'2');assert.equal(h.run('cloudPending'),true);assert.equal(h.run('peerBase.revision'),2);
});
test('shared save refreshes merged quantities and count progress without requiring another tap',async()=>{
 for(const screen of ['count','order'])for(const watchFirst of [false,true]){
  const h=harness();h.run(`peerEnabled=true;member={role:'editor'};screen='${screen}';keypad=true;peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};
   Core().edit(draft,'kr:8','stock','2');peerApi={save:()=>new Promise(resolve=>globalThis.saveDone=resolve)};
   render=paintRows=()=>{globalThis.shownQty=draft.items['kr:7'].quantity;globalThis.shownSeen=seen('kr:7');};paintRows();`);
  const saving=h.run('peerSave()');
  h.run(`globalThis.remote={...peerBase,revision:2,draft:C.clone(draft)};Core().edit(remote.draft,'kr:7','quantity','1');remote.draft.seen['kr:7']=true;Core().edit(draft,'kr:8','stock','3');`);
  if(watchFirst)h.run('peerReceive(remote)');
  h.run('saveDone(remote)');await saving;
  if(!watchFirst)h.run('peerReceive(remote)');
  assert.equal(h.run('shownQty'),'1');assert.equal(h.run('shownSeen'),true);
  assert.equal(h.run(`draft.items['kr:8'].stock`),'3');assert.equal(h.run('cloudPending'),true);
  assert.equal(h.run('cloudConflict'),false);
 }
});
test('shared save does not replace an active text input or an opened historical order',async()=>{
 for(const state of [`textMode=true`, `peerViewing=false;order={id:'history'}`]){
  const h=harness();h.run(`peerEnabled=true;member={role:'editor'};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};Core().edit(draft,'kr:7','quantity','1');peerApi={save:()=>new Promise(resolve=>globalThis.saveDone=resolve)};`);
  const saving=h.run('peerSave()');h.run(`${state};globalThis.paints=0;render=paintRows=()=>paints++;saveDone({...peerBase,revision:2,draft:C.clone(draft)})`);await saving;
  assert.equal(h.run('paints'),0);
 }
});
test('shared startup keeps conflicting legacy local draft and still subscribes',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'owner'};paintBackupStatus=()=>{};Core().edit(draft,'kr:43','stock','3');globalThis.remoteDraft=Core().create(source,'2026-10-22','count-remote');peerApi={read:async()=>({localId:remoteDraft.id,revision:1,stage:'draft',draft:remoteDraft}),watch:()=>{globalThis.watched=true;return ()=>{}}};`);
 await h.run('peerStart()');assert.equal(h.run('watched'),true);assert.equal(h.run('cloudConflict'),true);assert.equal(h.run(`draft.items['kr:43'].stock`),'3');
});
test('shared save from an old login cannot clear the new login flight',async()=>{
 const h=harness();h.run(`peerEnabled=true;paintBackupStatus=()=>{};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};Core().edit(draft,'kr:43','stock','3');peerApi={save:()=>new Promise(resolve=>globalThis.resolvePeer=resolve)};`);
 const saving=h.run('peerSave()');h.run(`sessionEpoch++;peerFlight='new-login-flight';resolvePeer({...peerBase,revision:2})`);await saving;assert.equal(h.run('peerFlight'),'new-login-flight');
});
test('shared current read after logout cannot restore the previous session',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.run(`peerEnabled=true;backupRecovery=()=>{};peerApi={read:()=>new Promise(resolve=>globalThis.resolvePeerRead=resolve)};globalThis.oldDraft=C.clone(draft);`);
 const opening=h.run('peerUseRemote()');h.run(`sessionEpoch++;draft=null;resolvePeerRead({localId:oldDraft.id,revision:2,stage:'draft',draft:oldDraft})`);await opening;assert.equal(h.run('draft'),null);
});
test('shared count and order both direct signed-out users to the same login entry',()=>{
 const h=harness();h.run(`peerEnabled=true;member=null;user=null;`);
 assert.match(h.run('countHtml()'),/登录后共同盘货/);assert.match(h.run('orderContentHtml()'),/登录后共同盘货/);
 assert.doesNotMatch(h.run('countHtml()'),/打开已提交订单/);
});
test('shared restart with unchanged server revision resumes unsent local edits',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'owner'};peerSavedBase={localId:draft.id,orderId:draft.id,revision:4,stage:'draft',draft:C.clone(draft)};globalThis.remote=C.clone(peerSavedBase);Core().edit(draft,'kr:43','stock','9');peerApi={read:async()=>remote,watch:()=>()=>{}};scheduleCloud=()=>globalThis.scheduled=true;`);
 await h.run('peerStart()');assert.equal(h.run('cloudReady'),true);assert.equal(h.run('cloudPending'),true);assert.equal(h.run('scheduled'),true);assert.equal(h.run(`draft.items['kr:43'].stock`),'9');
});
test('shared restart reopens a finalized order even when its revision has not changed',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'editor'};draft.status='reviewed';peerSavedBase={localId:draft.id,orderId:draft.id,revision:4,stage:'finalized',draft:C.clone(draft)};globalThis.remote=C.clone(peerSavedBase);peerApi={read:async()=>remote,watch:()=>()=>{}};openOrder=async id=>globalThis.opened=id;`);
 await h.run('peerStart()');assert.equal(h.run('opened'),h.run('draft.id'));assert.equal(h.run('cloudReady'),true);
});
test('a delayed shared snapshot cannot roll back a newer revision',()=>{
 const h=harness();h.run(`peerEnabled=true;peerLatest={revision:5};peerBase={localId:draft.id,revision:5,stage:'draft',draft:C.clone(draft)};peerReceive({...peerBase,revision:4})`);
 assert.equal(h.run('peerLatest.revision'),5);assert.equal(h.run('peerBase.revision'),5);
});
test('shared cloud recovery cannot discard input typed while reading',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.run(`peerEnabled=true;backupRecovery=()=>{};globalThis.remote={localId:draft.id,revision:2,stage:'draft',draft:C.clone(draft)};peerApi={read:()=>new Promise(resolve=>globalThis.finishPeerRead=resolve)};`);
 const reading=h.run('peerUseRemote()');h.run(`Core().edit(draft,'kr:43','stock','8');finishPeerRead(remote)`);await assert.rejects(reading,/读取期间/);assert.equal(h.run(`draft.items['kr:43'].stock`),'8');
});
test('shared historical conflict recovery uses the loaded order identity',async()=>{
 const h=autosaveHarness('editor');h.ctx.confirm=()=>true;
 h.run(`peerEnabled=true;peerLatest={orderId:'count-other'};globalThis.remote=C.clone(order);api.read=async()=>({...remote,revision:2});api.history=async()=>[];orderAutoBlocked=true;`);
 await h.run('useCloudOrder()');assert.equal(h.run('order.revision'),2);assert.equal(h.run('peerViewing'),false);
});
test('both roles render identical shared draft, finalized, and historical pending controls',()=>{
 const h=harness();h.run(`peerEnabled=true;user={uid:'viewer'};member={role:'owner',name:'同一个显示名'};peerApi={};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};`);
 for(const phase of ['draft','finalized','historical']){
  if(phase!=='draft')h.run(`buildSample('boss');sample=false;demoRole=null;order.orderStage='${phase==='finalized'?'finalized':'pending'}';`);
  h.run(`member.role='owner'`);const owner=h.run(`JSON.stringify([countHtml(),orderHtml(),moreHtml()])`);
  h.run(`member.role='editor'`);const editor=h.run(`JSON.stringify([countHtml(),orderHtml(),moreHtml()])`);
  assert.equal(editor,owner,phase);
 }
});
test('reopen keeps both members on editable order page without a false login prompt',async()=>{
 for(const role of ['owner','editor']){
  const h=harness(true);h.ctx.confirm=()=>true;
  h.run(`releaseLocked=false;peerEnabled=true;member={role:'${role}',name:'共同盘货成员'};user={uid:'shared-user'};peerViewing=true;
   for(const p of draft.catalog){Core().finish(draft,p.id,true);draft.seen[p.id]=true;}
   Core().edit(draft,'cn:9','quantity','2');Core().finish(draft,'cn:9');draft.status='reviewed';
   order={id:'count-test-interactions',orderStage:'finalized',revision:3};
   location.search='?order=count-test-interactions';screen='order';
   globalThis.finalHead={localId:draft.id,orderId:order.id,stage:'finalized',revision:6,draft:C.clone(draft)};
   peerBase=C.clone(finalHead);peerLatest=C.clone(finalHead);
   peerApi={reopen:async base=>{globalThis.calledWith=base.revision;const d=C.clone(base.draft);d.status='draft';d.reviewedAt=null;return {...base,stage:'draft',revision:base.revision+1,draft:d};}};`);
  await h.run(`changeOrderStage('pending')`);
  assert.equal(h.run('calledWith'),6,role);
  assert.equal(h.run('screen'),'order',role);
  assert.equal(h.run('order'),null,role);
  assert.equal(h.run('draft.status'),'draft',role);
  assert.equal(h.run('peerBase.stage'),'draft',role);
  assert.doesNotMatch(h.run('orderContentHtml()'),/去登录|登录后看这份订单/,role);
  assert.match(h.run('orderContentHtml()'),/可在订单页修改订货数量/,role);
  assert.match(h.run('orderContentHtml()'),/data-act="peer-save">保存到云端/,role);
  assert.match(h.run('orderContentHtml()'),/data-act="confirm">定稿/,role);
  h.run(`openOrderKey('cn:9');applyQty('cn:9','3');editRaw='3';`);
  assert.equal(h.run("draft.items['cn:9'].quantity"),'3',role);
  assert.equal(h.run('peerDirty()'),true,role);
  assert.match(h.run('orderContentHtml()'),/3包|3箱|3/,role);
  h.run(`peerApi.save=async(base,sent)=>({...base,revision:base.revision+1,draft:C.clone(sent)});
   peerApi.finalize=async(base,reviewed)=>({...base,stage:'finalized',revision:base.revision+1,draft:C.clone(reviewed)});
   openOrder=async id=>globalThis.finalOrderOpened=id;`);
  const saveButton={dataset:{act:'peer-save'}};
  await h.handlers.click({target:{closest:s=>s==='[data-act]'?saveButton:null}});
  assert.equal(h.run('peerDirty()'),false,role);
  assert.equal(h.run('screen'),'order',role);
  assert.match(h.run('lastToast'),/已保存到云端/,role);
  await h.run('peerFinalize()');
  assert.equal(h.run('peerBase.stage'),'finalized',role);
  assert.equal(h.run('finalOrderOpened'),'count-test-interactions',role);
  assert.equal(h.run('screen'),'order',role);
 }
});
test('shared linked draft stays on order tab when opened directly or received from another member',async()=>{
 const h=harness(true);
 h.run(`peerEnabled=true;member={role:'editor',name:'共同盘货成员'};peerViewing=true;
  globalThis.current={localId:draft.id,orderId:'count-test-interactions',stage:'draft',revision:10,draft:C.clone(draft)};
  peerLatest=C.clone(current);peerBase=C.clone(current);peerApi={};
  location.search='?order=count-test-interactions';screen='order';order=null;`);
 await h.run(`openOrder('count-test-interactions')`);
 assert.equal(h.run('screen'),'order');
 assert.doesNotMatch(h.run('orderContentHtml()'),/去登录/);
 h.run(`order={id:'count-test-interactions',orderStage:'finalized'};peerLatest={...current,stage:'finalized',revision:11};
  peerBase=C.clone(peerLatest);screen='order';peerReceive({...current,revision:12});`);
 assert.equal(h.run('screen'),'order');
 assert.equal(h.run('order'),null);
 assert.doesNotMatch(h.run('orderContentHtml()'),/去登录/);
 h.run(`location.search='?order=count-some-other-order'`);
 assert.match(h.run('orderContentHtml()'),/你仍处于登录状态/);
 assert.doesNotMatch(h.run('orderContentHtml()'),/去登录/);
 h.run(`member=null`);
 assert.match(h.run('orderContentHtml()'),/登录后共同盘货/);
});
test('prepared supplier copy is invalidated when local finalized order reopens',async()=>{
 const h=harness();let copied=false;h.ctx.navigator={clipboard:{writeText:async()=>{copied=true;}}};
 h.run(`buildSample('boss');sample=false;order.orderStage='finalized';baseQty={...order.quantities};orderBase=C.clone(order)`);
 h.run(`supplierPreview('kr')`);h.run(`order.orderStage='pending';order.revision++`);
 await assert.rejects(h.run('deliverPrepared(false)'),/订单已经切换/);assert.equal(copied,false);
});
test('shared logout waits for pending draft save and refuses unresolved conflicts',async()=>{
 const h=harness();let signedOut=0;h.ctx.signOut=async()=>{signedOut++};h.run(`peerEnabled=true;member={role:'owner'};peerViewing=true;peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};Core().edit(draft,'kr:43','stock','3');cloudConflict=true;`);
 await h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act:'logout'}}:null}});assert.equal(signedOut,0);assert.match(h.run('lastToast'),/保存共同盘货/);
});
test('iPhone share opens from the original tap, without any await on Firestore',async()=>{
 const h=harness();let shared='',reads=0;
 h.ctx.navigator={share:async data=>{shared=data.text;},clipboard:{writeText:async()=>{}}};
 h.run(`buildSample('boss');sample=false;order.orderStage='finalized';baseQty={...order.quantities};orderBase=C.clone(order);api={read:()=>{globalThis.reads=(globalThis.reads||0)+1;return new Promise(()=>{})}}`);
 const sharing=h.run(`supplierExport('kr',true)`);assert.equal(shared,h.run(`blockText('kr')`));await sharing;
 assert.equal(h.run('globalThis.reads||0'),0);
});
test('offline supplier copies use only acknowledged finalized snapshot for both accounts',async()=>{
 for(const role of ['owner','editor']){
  const h=harness();let copied='';h.ctx.navigator={onLine:false,clipboard:{writeText:async text=>{copied=text;}}};
  h.run(`buildSample('boss');sample=false;member={role:'${role}'};order.orderStage='finalized';baseQty={...order.quantities};orderBase=C.clone(order)`);
  await h.run(`supplierExport('kr')`);assert.equal(copied,h.run(`blockText('kr')`));assert.equal(h.run('lastToast'),'已复制');
  assert.match(h.run("blockHtml('kr')"),/当前离线.*已确认的定稿订单/);
  h.run(`order.revision++`);copied='';await assert.rejects(h.run(`supplierExport('kr')`),/没有已确认的定稿版本/);assert.equal(copied,'');
 }
});
test('neither keypad offers a stale rollback action after a peer edit or a count switch',()=>{
 const h=harness();
 h.run(`screen='count';openCount(draft.catalog.findIndex(p=>p.id==='kr:43'),'stock');typeKey('3');nextCell();`);
 for(const update of ["Core().edit(draft,'kr:43','stock','4')","draft.id='count-another'"]){
  h.run(update);
  assert.doesNotMatch(h.run('countPad()+orderPad()'),/data-act="undo"|撤销/);
  assert.equal(h.run("productNavigationAction({dataset:{act:'undo'}})"),null);
  assert.equal(h.run(`draft.items['kr:43'].stock`),'4');
 }
 for(const fn of ['showUndo','doUndo'])assert.equal(h.run('typeof '+fn),'undefined');
});
test('clean retry applies a newer shared revision instead of falsely declaring saved',async()=>{
 const h=harness();h.run(`peerEnabled=true;peerApi={};peerBase={localId:draft.id,revision:1,stage:'draft',draft:C.clone(draft)};peerLatest={...peerBase,revision:2,draft:C.clone(draft)};peerLatest.draft.items['kr:43'].stock='7';`);
 await h.run('peerSave()');assert.equal(h.run('peerBase.revision'),2);assert.equal(h.run(`draft.items['kr:43'].stock`),'7');
});
test('backup restoration preserves typing that happens during shared creation',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restore-race'};
 h.run(`peerEnabled=true;member={role:'editor'};peerLatest={localId:'count-old',stage:'finalized'};globalThis.backupRaw=JSON.stringify({draft});peerApi={start:()=>new Promise(resolve=>globalThis.finishRestore=resolve)};`);
 h.ctx.testFile={size:100,text:async()=>h.run('backupRaw')};const restoring=h.run('restoreBackupFile(testFile)');await new Promise(resolve=>setImmediate(resolve));
 h.run(`globalThis.result={localId:draft.id,stage:'draft',revision:1,draft:C.clone(draft)};Core().edit(draft,'kr:43','stock','8');finishRestore(result)`);
 await assert.rejects(restoring,/恢复期间有新输入/);assert.equal(h.run(`draft.items['kr:43'].stock`),'8');assert.equal(h.run('cloudConflict'),true);
});
test('starting a new shared count does not discard an edit made while creating it',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'next-race'};
 h.run(`peerEnabled=true;member={role:'owner'};peerLatest={localId:draft.id,stage:'finalized'};peerApi={start:next=>new Promise(resolve=>globalThis.finishNext=()=>resolve({localId:next.id,stage:'draft',revision:1,draft:next}))};`);
 const starting=h.run('peerStartFresh()');await new Promise(resolve=>setImmediate(resolve));assert.equal(h.run('typeof finishNext'),'function');h.run(`Core().edit(draft,'kr:43','stock','9');localSerial++;finishNext()`);
 await assert.rejects(starting,/创建期间有新输入/);assert.equal(h.run(`draft.items['kr:43'].stock`),'9');assert.equal(h.run('cloudConflict'),true);
});
test('restore watch arriving before start response cannot overwrite new input or local envelope',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restore-watch-race'};
 h.run(`peerEnabled=true;member={role:'editor'};globalThis.backupRaw=JSON.stringify({draft});draft.status='reviewed';peerBase={localId:draft.id,orderId:draft.id,revision:10,stage:'finalized',draft:C.clone(draft)};peerLatest=C.clone(peerBase);peerApi={watch:cb=>{globalThis.watchRestore=cb;return ()=>{}},start:next=>{globalThis.remoteRestore={localId:next.id,orderId:next.id,revision:11,stage:'draft',draft:C.clone(next)};return new Promise(resolve=>globalThis.finishRestore=resolve)}};peerSubscribe(sessionEpoch);`);
 h.ctx.testFile={size:100,text:async()=>h.run('backupRaw')};const restoring=h.run('restoreBackupFile(testFile)');const outcome=restoring.then(()=>null,e=>e);await new Promise(resolve=>setImmediate(resolve));
 h.run(`Core().edit(draft,'kr:43','stock','8');saveLocalEnvelope();watchRestore(remoteRestore)`);
 const afterWatch=h.run(`draft.items['kr:43'].stock`),savedAfterWatch=JSON.parse(h.saved.get(h.run('KEY'))).draft.items['kr:43'].stock;
 h.run('finishRestore(remoteRestore)');const error=await outcome;
 assert.equal(afterWatch,'8');assert.equal(savedAfterWatch,'8');assert.match(error?.message||'',/恢复期间有新输入/);
 h.run('watchRestore({...remoteRestore,revision:12})');assert.equal(h.run(`draft.items['kr:43'].stock`),'8');assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items['kr:43'].stock,'8');
 assert.ok([...h.saved.entries()].some(([k,v])=>k.includes(':before-shared:')&&JSON.parse(v).draft.items['kr:43'].stock==='8'));
});
test('restore applies the newest queued watch after start, without false input conflict',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restore-watch-clean'};
 h.run(`peerEnabled=true;member={role:'owner'};globalThis.backupRaw=JSON.stringify({draft});peerBase={localId:draft.id,revision:10,stage:'finalized',draft:C.clone(draft)};peerLatest=C.clone(peerBase);peerApi={watch:cb=>{globalThis.watchRestore=cb;return ()=>{}},start:next=>{globalThis.started={localId:next.id,revision:11,stage:'draft',draft:C.clone(next)};return new Promise(resolve=>globalThis.finishRestore=resolve)}};peerSubscribe(sessionEpoch);`);
 h.ctx.testFile={size:100,text:async()=>h.run('backupRaw')};const restoring=h.run('restoreBackupFile(testFile)');await new Promise(resolve=>setImmediate(resolve));
 h.run(`globalThis.newer=C.clone(started);newer.revision=12;Core().edit(newer.draft,'kr:43','stock','6');watchRestore(started);watchRestore(newer);finishRestore(started)`);await restoring;
 assert.equal(h.run('peerBase.revision'),12);assert.equal(h.run(`draft.items['kr:43'].stock`),'6');assert.equal(h.run('cloudConflict'),false);assert.equal(h.run('peerRestoreFlight'),null);
});
test('failed restore request keeps new input protected from later watch events',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restore-watch-fail'};
 h.run(`peerEnabled=true;member={role:'editor'};globalThis.backupRaw=JSON.stringify({draft});peerBase={localId:draft.id,revision:10,stage:'finalized',draft:C.clone(draft)};peerLatest=C.clone(peerBase);peerApi={watch:cb=>{globalThis.watchRestore=cb;return ()=>{}},start:next=>{globalThis.started={localId:next.id,revision:11,stage:'draft',draft:C.clone(next)};return new Promise((resolve,reject)=>globalThis.failRestore=reject)}};peerSubscribe(sessionEpoch);`);
 h.ctx.testFile={size:100,text:async()=>h.run('backupRaw')};const restoring=h.run('restoreBackupFile(testFile)');const rejected=assert.rejects(restoring,/断网/);await new Promise(resolve=>setImmediate(resolve));
 h.run(`Core().edit(draft,'kr:43','stock','9');saveLocalEnvelope();watchRestore(started);failRestore(Error('断网'))`);await rejected;
 h.run('watchRestore({...started,revision:12})');assert.equal(h.run(`draft.items['kr:43'].stock`),'9');assert.equal(JSON.parse(h.saved.get(h.run('KEY'))).draft.items['kr:43'].stock,'9');assert.equal(h.run('cloudConflict'),true);assert.equal(h.run('peerRestoreFlight'),null);
});
test('normal restore click keeps busy lock and blocks tab and keypad clicks while start waits',async()=>{
 const h=harness();h.ctx.confirm=()=>true;h.ctx.crypto={randomUUID:()=> 'restore-ui-busy'};
 h.run(`peerEnabled=true;member={role:'editor'};screen='more';globalThis.backupRaw=JSON.stringify({draft});peerBase={localId:draft.id,revision:10,stage:'finalized',draft:C.clone(draft)};peerLatest=C.clone(peerBase);peerApi={watch:cb=>{globalThis.watchRestore=cb;return ()=>{}},start:next=>{globalThis.started={localId:next.id,revision:11,stage:'draft',draft:C.clone(next)};return new Promise(resolve=>globalThis.finishRestore=resolve)}};peerSubscribe(sessionEpoch);`);
 assert.doesNotMatch(h.run('moreHtml()'),/class="plain"/);
 const file={size:100,text:async()=>h.run('backupRaw')};h.document.getElementById=id=>id==='restoreFile'?{files:[file]}:{};
 const click=dataset=>h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset}:null}});
 const restoring=click({act:'restore-file'});await new Promise(resolve=>setImmediate(resolve));assert.equal(h.run('busy'),true);
 const before=h.run('Shared.signature(draft)');await click({act:'tab',tab:'count'});await click({act:'key',key:'8'});
 assert.equal(h.run('Shared.signature(draft)'),before);assert.equal(h.run('busy'),true);
 h.run('watchRestore(started)');assert.equal(h.run('Shared.signature(draft)'),before);h.run('finishRestore(started)');await restoring;
 assert.equal(h.run('busy'),false);assert.equal(h.run('cloudConflict'),false);
});
test('both roles always have adjacent count shortcuts above date, with separate help',()=>{
 const h=harness();h.run(`peerEnabled=true;user={uid:'same'};member={role:'owner',name:'成员'};`);
 for(const state of ['draft','reviewed']){
  h.run(`draft.status='${state}';member.role='owner'`);const a=h.run('moreHtml()');h.run(`member.role='editor'`);assert.equal(h.run('moreHtml()'),a);
  assert.ok(a.indexOf('count-shortcuts')<a.indexOf('盘货日期'));assert.ok(a.indexOf('data-act="peer-current"')<a.indexOf('data-act="scope-new"'));
  assert.match(a,/新建空白盘货/);assert.match(a,/未定稿内容会先确认并保留/);assert.equal((a.match(/data-act="scope-new"/g)||[]).length,1);assert.doesNotMatch(a,/作废与重新填写/);
 }
});
test('new blank confirmation can cancel without a cloud write',async()=>{
 const h=harness();h.ctx.confirm=()=>false;h.run(`peerEnabled=true;member={role:'editor'};peerBase={localId:draft.id,revision:4,stage:'draft',draft:C.clone(draft)};peerLatest=peerBase;peerApi={read:async()=>peerBase,newBlank:()=>{throw Error('must not write')}};`);
 const before=h.run('JSON.stringify(draft)');await h.run('peerNewBlank()');assert.equal(h.run('JSON.stringify(draft)'),before);
});
test('new blank uses confirmed server revision and defers watch until the transaction returns',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'blank-ui'};let message;h.ctx.confirm=t=>{message=t;return true;};
 h.run(`peerEnabled=true;member={role:'editor'};peerBase={localId:draft.id,revision:4,stage:'draft',draft:C.clone(draft)};peerLatest=peerBase;globalThis.oldId=draft.id;peerApi={read:async()=>peerBase,newBlank:(next,base)=>{globalThis.sentBase=base;globalThis.remote={localId:next.id,revision:5,stage:'draft',draft:C.clone(next)};return new Promise(resolve=>globalThis.finishBlank=resolve)}};`);
 const creating=h.run('peerNewBlank()');await new Promise(resolve=>setImmediate(resolve));h.run('peerReceive(remote)');assert.equal(h.run('draft.id'),h.run('oldId'));h.run('finishBlank(remote)');await creating;
 assert.match(message,/未定稿[\s\S]*所有成员/);assert.equal(h.run('sentBase.revision'),4);assert.equal(h.run('draft.id'),'count-blank-ui');assert.equal(h.run('screen'),'count');assert.equal(h.run('peerRestoreFlight'),null);
});
test('archived draft browsing is read-only and leaves active draft and order unchanged',async()=>{
 const h=harness();h.run(`peerApi={archives:async()=>({records:[{id:'count-old',date:'2026-10-20',revision:3}],more:false,cursor:null}),archive:async()=>({date:'2026-10-20',revision:3,draft:C.clone(draft)})};globalThis.before=JSON.stringify([draft,order]);`);
 await h.run('loadPeerArchives()');await h.run(`openPeerArchive('count-old')`);assert.equal(h.run('JSON.stringify([draft,order])'),h.run('before'));
 const html=h.run('peerArchivesHtml()');assert.match(html,/只读/);assert.match(html,/下载这份草稿/);assert.doesNotMatch(html,/data-act="edit"|data-act="copy"/);
});
test('new blank rejects outstanding historical edits and preserves in-flight local mutations',async()=>{
 const h=harness();h.ctx.crypto={randomUUID:()=> 'blank-input'};h.ctx.confirm=()=>true;
 h.run(`peerEnabled=true;member={role:'owner'};peerBase={localId:draft.id,revision:4,stage:'draft',draft:C.clone(draft)};peerLatest=peerBase;peerApi={read:async()=>peerBase,newBlank:(next)=>new Promise(resolve=>globalThis.finishBlank=()=>resolve({localId:next.id,revision:5,stage:'draft',draft:next}))};`);
 const creating=h.run('peerNewBlank()');await new Promise(resolve=>setImmediate(resolve));h.run(`Core().edit(draft,'kr:43','stock','8');finishBlank()`);await assert.rejects(creating,/新建期间有新输入/);assert.equal(h.run(`draft.items['kr:43'].stock`),'8');assert.equal(h.run('cloudConflict'),true);
});
for(const role of ['owner','editor'])test('v87 '+role+' tap leaves blank pending and keyboard Next explicitly skips it',()=>{
 const h=harness();h.run(`draft.scope=['kr'];draft.seen={};member={role:'${role}'};peerEnabled=false;pos=0;field='qty';openCount(0);openCount(1);nextCell();`);
 assert.equal(h.run('pos'),2);assert.equal(h.run('field'),'qty');assert.equal(h.run('seen(draft.catalog[0].id)'),false);assert.equal(h.run('seen(draft.catalog[1].id)'),true);assert.equal(h.run('draft.items[draft.catalog[1].id].decision'),'skip');
 h.run("typeKey('1');typeKey('.');typeKey('0');typeKey('5');nextCell()");
 assert.equal(h.run('draft.items[draft.catalog[2].id].quantity'),'1.05');assert.equal(h.run('seen(draft.catalog[2].id)'),true);
 assert.equal(h.run('allSeen()'),false);assert.equal(h.run('catalog().length'),55);
 assert.deepEqual(JSON.parse(h.run("JSON.stringify([defaults84('2026-12-06'),defaults84('2026-12-07'),defaults84('2026-12-08')])")),[['kr','cn','other','drinks'],['kr'],[]]);
});
for(const role of ['owner','editor'])test('v86 clean login reads shared head without private restore or write '+role,async()=>{
 const h=harness();h.run(`globalThis.head={localId:draft.id,date:draft.date,stage:'draft',revision:1404,draft:C.clone(draft)};draft=null;db={};user={uid:'fixture'};peerEnabled=true;member={role:'${role}'};peerApi={read:async()=>head,watch:()=>()=>{}};globalThis.sharedCountStore=()=>peerApi;pullDraft=()=>{throw Error('unexpected private read')};`);
 await h.run('openSharedSession(sessionEpoch)');assert.equal(h.run('draft.id'),h.run('head.localId'));assert.equal(h.run('cloudPending'),false);
 assert.match(h.run('entryHtml()'),/当前共同盘货/);assert.equal(h.run('moreHtml().includes("private-history-download")'),role==='owner');
});
test('v86 private archive download uses owner path and leaves live draft unchanged',async()=>{
 const h=harness();h.run("user={uid:'a'};member={role:'owner'};db={};globalThis.raw=JSON.stringify(draft);globalThis.doc=(db,c,id)=>id;globalThis.getDocFromServer=async id=>{if(id!=='a')throw Error('wrong owner');return {exists:()=>true,data:()=>({body:JSON.stringify({draft}),pos:0,field:'qty'})}};globalThis.Blob=class {};globalThis.URL={createObjectURL:()=> 'backup'};document.createElement=()=>({click(){globalThis.download=this.download}})");
 await h.run('privateHistory86()');assert.match(h.run('download'),/私人旧草稿/);assert.equal(h.run('JSON.stringify(draft)'),h.run('raw'));h.run("member.role='editor'");await assert.rejects(h.run('privateHistory86()'),/负责人/);
});
test('v86 refresh merges two offline/peer changes and resumes upload without opening private history',async()=>{
 const h=harness();h.run(`peerEnabled=true;member={role:'owner',name:'测试'};user={uid:'a'};draft.date='2026-12-07';draft.scope=['kr'];peerSavedBase={localId:draft.id,date:draft.date,revision:7,stage:'draft',draft:C.clone(draft)};globalThis.head=C.clone(peerSavedBase);head.revision++;Core().edit(head.draft,'kr:6','quantity','3');Core().edit(draft,'kr:7','quantity','1.05');globalThis.sharedCountStore=()=>({read:async()=>head,watch:()=>()=>{},save:async(b,d)=>({...head,revision:9,draft:C.clone(d)})});pullDraft=()=>{throw Error('private restore forbidden')};`);
 await h.run('openSharedSession(sessionEpoch)');assert.equal(h.run('cloudConflict'),false);assert.equal(h.run("draft.items['kr:7'].quantity"),'1.05');assert.equal(h.run("draft.items['kr:6'].quantity"),'3');await h.run('peerSave()');assert.equal(h.run('peerBase.revision'),9);assert.equal(h.run('cloudPending'),false);
});

test('shared login protects member handles and onboarding describes the shared order',()=>{
 const h=harness(true);h.run('peerEnabled=true;member=null;user=null');
 const login=h.run('moreHtml()');
 assert.doesNotMatch(login,/fixturea|fixtureb|fixturec|scope-adjust|scope-start/);assert.match(login,/password/);
 const overview=h.run('countHtml()');
 assert.doesNotMatch(overview+login,/两个账号|双方当前盘货/);
});

function draftPhone(){
 const h=harness(true);
 h.run(`peerEnabled=true;backupUid='first';user={uid:'first'};peerBase={localId:draft.id,stage:'draft',revision:1,draft:C.clone(draft)};saveLocalEnvelope();loadLocal();`);
 return h;
}
test('offline requires matching saved account and intact draft',()=>{
 const h=draftPhone();
 assert.equal(h.run("openLocalOnly({uid:'second'})"),false);
 assert.equal(h.run("openLocalOnly(user)"),true);
 assert.match(h.run("localOnlyHtml()"),/仅保存到本机/);
 assert.equal(h.run("draft.catalog[0].alias='invalid';openLocalOnly(user)"),false);
});
test('switching accounts preserves original local edits without importing them',()=>{
 const h=draftPhone();
 assert.equal(h.run("selectLocalAccount('second');draft"),null);
 assert.equal(h.run("selectLocalAccount('first');openLocalOnly(user)"),true);
});
for(const [answer,expected] of [['1','2'],['2','3'],[null,'2']])test('same product conflict '+answer,async()=>{
 const h=draftPhone();
 h.ctx.prompt=()=>answer;
 await h.run(`globalThis.pid=draft.catalog[0].id;peerLatest=C.clone(peerBase);peerLatest.revision++;
 Core().edit(draft,pid,'quantity','2');Core().edit(peerLatest.draft,pid,'quantity','3');
 cloudConflict=true;resolveCells()`);
 assert.equal(h.run('draft.items[pid].quantity'),expected);
 assert.equal(h.run('cloudConflict'),answer===null);
});

test('production confirmation requires a matching worker reply and unchanged account',async()=>{
 const h=harness(true);
 h.run("user={uid:'first'};auth={currentUser:{uid:'first',getIdToken:async()=>'fixture'}}");
 h.ctx.AbortSignal=AbortSignal;
 const request={mutationId:'test-approval',revision:8};
 h.ctx.data=request;
 let reply={ok:true,...request};
 h.ctx.fetch=async(url,opt)=>{
  assert.equal(url,'https://ccx-order-notices.q414994573.workers.dev/validate-count');
  assert.equal(opt.headers.Authorization,'Bearer fixture');
  assert.deepEqual(JSON.parse(opt.body),request);
  return {ok:true,json:async()=>reply};
 };
 await h.run('approveCount(data)');
 for(const patch of [{ok:false},{revision:9},{mutationId:'other-approval'}]){
  reply={ok:true,...request,...patch};
  await assert.rejects(h.run('approveCount(data)'),/未通过云端核验/);
 }
 h.ctx.fetch=async()=>{throw Error('offline');};
 await assert.rejects(h.run('approveCount(data)'),/暂时无法联网核验/);
 h.run("auth.currentUser.uid='other'");
 await assert.rejects(h.run('approveCount(data)'),/账号已变化/);
});

test('More keeps lookup, count shortcuts, settings and maintenance separate across role and draft changes',()=>{
 const h=harness(true);
 h.run("member={role:'owner',name:'成员'};user={uid:'fixture'};api={};peerEnabled=true;draft.scope=['kr'];phonePushUrl='example'");
 for(const role of ['owner','editor']){
  const html=h.run("member.role='"+role+"';moreHtml()");
  const sequence=['count-shortcuts','peer-current','scope-new','trace-open','scope-adjust','查订单','data-feedback','ccx-phone-settings','账号设置','历史资料','数据备份与恢复','本机空间清理','ccx-health'];
  const pos=sequence.map(tag=>html.indexOf(tag));
  assert.ok(pos.every((n,i)=>n>=0&&(!i||n>pos[i-1])),JSON.stringify(pos));
  for(const act of ['peer-current','scope-new','trace-open','scope-adjust','latest-order','find-date','backup-export','logout'])
   assert.equal(html.split('data-act="'+act+'"').length-1,1,act);
  assert.doesNotMatch(h.run('lookupHtml()'),/peer-current|scope-new|trace-open|scope-adjust/);
 }
 assert.doesNotMatch(h.run("user=null;member=null;moreHtml()"),/count-shortcuts|scope-adjust|trace-open|ccx-health/);
});

test('More starts with two closed settings summaries and keeps the original notification eligibility',()=>{
 const h=harness(true);
 h.run("member={role:'editor',name:'成员'};user={uid:'fixture'};api={};peerEnabled=true;draft.scope=['kr'];phonePushUrl='example'");
 for(const setup of ['sample=false','sample=true','sample=false;phonePushUrl=null',"phonePushUrl='example';member=null;user=null"]){
  const html=h.run(setup+';moreHtml()');
  assert.match(html,/<details class="card" data-more-section="feedback"\s*><summary>操作反馈<\/summary><div data-feedback>/);
  assert.equal(html.split('操作反馈').length-1,1);
  if(setup==='sample=false')
   assert.match(html,/<details class="card" data-more-section="notifications"\s*><summary>定稿通知<\/summary><ccx-phone-settings>/);
  else assert.doesNotMatch(html,/data-more-section="notifications"|<ccx-phone-settings>/);
 }
});

test('short negative clock age blocks export and schedules exactly one verified repaint',()=>{
 const h=harness(true);let tick=976,callback,scheduled=0,repainted=0;
 h.ctx.performance={now:()=>tick};
 h.ctx.setTimeout=(fn,delay)=>{assert.equal(delay,25);scheduled++;callback=fn;return 1;};
 h.ctx.repaint=()=>{repainted++;};
 h.run("peerEnabled=true;shopEpoch=sessionEpoch;clockAnchor={epoch:sessionEpoch,ms:Date.parse('2026-12-17T08:45:00+09:00'),tick:1000,slack:0};updateSupplierNetworkNotes=()=>repaint()");
 assert.equal(h.run('verifiedDay()'),'');assert.equal(h.run('verifiedDay()'),'');assert.equal(scheduled,1);
 tick=1001;callback();assert.equal(repainted,1);assert.equal(h.run('verifiedDay()'),'2026-12-17');
});
