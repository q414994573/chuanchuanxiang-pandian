'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {client}=require('./order-audit/fixture.cjs');
const ID='kr:4';
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function phone(screen='count',initial=''){
 const {h}=client();
 Object.assign(h.ctx,{initial,mode:screen});
 h.run(`
  releaseLocked=false;order=null;cloudReady=true;cloudPhase='saved';member.name='大伟';
  draft=Core().create(source,'2026-12-17','count-isolated-clash');
  draft.scope=['kr','cn','other','drinks'];draft.seen={};draft.ackWrong={};
  const garlic='kr:4',other='kr:7';
  if(initial){Core().edit(draft,garlic,'quantity',initial);draft.seen[garlic]=true;}
  screen=mode;pos=draft.catalog.findIndex(p=>p.id===garlic);field='qty';orderCat=viewCat='kr';query='';
  let server=peerLatest=peerBase={orderId:draft.id,localId:draft.id,date:draft.date,stage:'draft',revision:1,mutationId:'fake-1',draft:C.clone(draft)};
  let reads=0,saves=0,writes=0,finals=0,requests=[],answers=[];
  sheetRequest=spec=>{requests.push(spec);return answers.shift()??null;};
  function commit(next,who='于姐'){
   Shared.trace.record(server.draft,next,Core(),who,who);
   server={...server,draft:next,revision:server.revision+1,mutationId:'fake-'+(server.revision+1),updatedByName:who};
  }
  function remote(q,id=garlic,watch=true,who='于姐'){
   const next=C.clone(server.draft);
   Core().edit(next,id,q==='skip'?'decision':'quantity',q);next.seen[id]=true;
   commit(next,who);if(watch)peerReceive(C.clone(server));
  }
  function save(base,next){
   saves++;
   if(server.stage!=='draft'||server.localId!==base.localId)throw Shared.failure('盘货已更新');
   const result=Shared.merge(base.draft,next,server.draft);
   if(Shared.signature(result)!==Shared.signature(server.draft)){writes++;commit(result,member.name);}
   return C.clone(server);
  }
  peerApi={read:async()=>{reads++;return C.clone(server);},save:async(...args)=>save(...args),finalize:()=>{finals++;throw Error('unexpected write');}};
  const key=k=>mode==='count'?typeKey(k):typeOrderKey(k);
  if(mode==='count')openCount(pos,'qty');else openOrderKey(garlic,'qty');
  saveLocalEnvelope();`);
 return h;
}
const data=h=>JSON.parse(h.run('JSON.stringify([draft.items[garlic].quantity,server.draft.items[garlic].quantity,writes,cloudConflict])'));
const stored=h=>JSON.parse(h.saved.get(h.run('KEY'))).draft.items[ID];
for(const screen of ['count','order']){
 for(const initial of ['','6'])test(screen+' focus on '+(initial||'blank')+' follows cloud and keeps the explicit replacement',async()=>{
  const h=phone(screen,initial);
  h.run("remote('2')");
  assert.deepEqual(data(h),['2','2',0,false]);
  assert.match(h.run('lastToast'),/于姐已填 2 봉/);
  assert.equal(h.run('keypad'),true);assert.equal(stored(h).quantity,'2');
  assert.equal(h.run("keySelected(mode,garlic,'qty')"),true);
  h.run("key('1');closePad()");assert.equal(stored(h).quantity,'1');
  assert.doesNotMatch(h.run("mode==='count'?countPad():orderPad()"),/data-act="undo"/);
  await h.run('peerSave()');
  assert.deepEqual(data(h),['1','1',1,false]);
 });
 test(screen+' independent peer work never resets the next digit or position',async()=>{
  const h=phone(screen);
  h.run("key('1');remote('5',other);key('8')");
  await h.run('peerSave()');
  assert.deepEqual(data(h),['18','18',1,false]);assert.equal(h.run('server.draft.items[other].quantity'),'5');
  assert.equal(h.run("mode==='count'?draft.catalog[pos].id:editId"),ID);
  assert.equal(h.window.scrollY,80);
 });
 test(screen+' equal decisions do not write twice or reset the caret',async()=>{
  const h=phone(screen);
  h.run("key('2');remote('2')");await h.run('peerSave()');
  assert.deepEqual(data(h),['2','2',0,false]);assert.equal(h.run("saves+reads+requests.length"),0);
  h.run("key('4')");assert.equal(stored(h).quantity,'24');
 });
 test(screen+' a genuine conflict preserves both values and suspends this phone’s confirmation',async()=>{
  const h=phone(screen);
  h.run("key('1');remote('2');remote('3',other,true,'老板娘')");
  assert.match(h.run('keypadReview()'),/大伟 1 봉.*于姐 2 봉/);
  await h.run('resolveCells()');await h.run('peerSave()');
  await assert.rejects(h.run('peerFinalize()'),/冲突/);
  assert.deepEqual(data(h),['1','2',0,true]);assert.equal(stored(h).quantity,'1');
  assert.equal(h.run('finals+reads+saves'),0);
 });
 for(const pick of ['1','2'])test(screen+' explicit choice '+pick+' preserves other edits and checks the server once',async()=>{
  const h=phone(screen);
  await h.run("key('1');remote('2');remote('6',other);answers.push('"+pick+"');resolveCells()");
  assert.deepEqual(data(h),[pick,pick,pick==='1'?1:0,false]);assert.equal(stored(h).quantity,pick);
  assert.equal(h.run('reads'),1);assert.equal(h.run('draft.items[other].quantity'),'6');
  assert.equal(h.run('peerDirty()||cloudPending'),false);
  assert.equal(h.run('keypad'),true);
  if(pick==='2'){h.run("key('7')");assert.equal(stored(h).quantity,'7');}
 });
 test(screen+' partial decimal survives a race while its neighboring product saves',async()=>{
  const h=phone(screen);
  h.run("Core().edit(draft,other,'quantity','6');peerApi.save=(base,sent)=>new Promise(resolve=>globalThis.finish=()=>resolve(save(base,sent)))");
  const pending=h.run('peerSave()');
  h.run("key('1');key('.');remote('2',garlic,false);finish()");
  await pending;
  assert.deepEqual(data(h),['1.','2',1,true]);assert.equal(stored(h).quantity,'1.');
  assert.match(h.run('keypadReview()'),/1\. 봉/);
  assert.equal(h.run('server.draft.items[other].quantity'),'6');
  await h.run("answers.push('2');resolveCells()");
  assert.deepEqual(data(h),['2','2',1,false]);
 });
 test(screen+' fresh read supersedes a choice made against an older quantity',async()=>{
  const h=phone(screen);
  await h.run("key('1');remote('2');remote('3',garlic,false);answers.push('1');resolveCells()");
  assert.deepEqual(data(h),['1','3',0,true]);assert.equal(h.run('saves'),0);
  assert.match(h.run('keypadReview()'),/大伟 1 봉.*于姐 3 봉/);
  await h.run("answers.push('2');resolveCells()");
  assert.deepEqual(data(h),['3','3',0,false]);
 });
}
test('a deliberate skip and a temporary blank remain separate during review',async()=>{
 const h=phone('count','6');
 h.run("key('del');remote('2')");
 assert.match(h.run('keypadReview()'),/未盘（空白）/);assert.equal(stored(h).decision,'pending');
 await h.run("answers.push('1');resolveCells()");
 assert.equal(h.run('server.draft.items[garlic].decision'),'pending');
 assert.equal(h.run('seen(garlic)'),false);
 const g=phone();
 g.run("remote('2',garlic,false);nextCell()");await g.run('peerFlight');
 assert.match(g.run('keypadReview()'),/本次不订/);assert.equal(stored(g).decision,'skip');
 await g.run("answers.push('1');resolveCells()");
 assert.equal(g.run('server.draft.items[garlic].decision'),'skip');
 assert.equal(g.run('seen(garlic)'),true);
});
test('a draft saved offline keeps the conflict after account-matched reload',async()=>{
 const h=phone();
 h.run("key('1');remote('2');draft=peerBase=null;keypad=false;loadLocal();peerBase=peerSavedBase;peerReceive(C.clone(server),true)");
 assert.deepEqual(data(h),['1','2',0,true]);
 await assert.rejects(h.run("answers.push('2');peerApi.read=async()=>{throw Error('offline')};resolveCells()"),/offline/);
 assert.equal(stored(h).quantity,'1');
 assert.deepEqual(data(h),['1','2',0,true]);
});
test('a watch that advances during the prompt invalidates the old choice',async()=>{
 const h=phone();
 const pending=h.run("key('1');remote('2');sheetRequest=()=>new Promise(r=>globalThis.pick=r);resolveCells()");
 h.run("remote('3');pick('1')");await pending;
 assert.deepEqual(data(h),['1','3',0,true]);assert.equal(h.run('saves'),0);
});
test('session switch while checking a choice cannot reattach the earlier draft',async()=>{
 const h=phone();
 const pending=h.run("key('1');remote('2');answers.push('1');peerApi.read=()=>new Promise(r=>globalThis.finish=r);resolveCells()");
 await turn();h.run("sessionEpoch++;user=null;draft=peerBase=peerLatest=null;finish(server)");await pending;
 assert.equal(h.run('draft'),null);assert.equal(h.run('saves'),0);assert.equal(stored(h).quantity,'1');
});
for(const stage of ['finalized','new order'])test(stage+' during a choice keeps the unsent amount local',async()=>{
 const h=phone();
 h.run("key('1');remote('2');answers.push('1');server=C.clone(server);server.revision++");
 if(stage==='finalized')h.run("server.stage='finalized';server.draft.status='reviewed'");
 else h.run("server.localId=server.orderId=server.draft.id='count-new-doc'");
 await h.run('resolveCells()');
 assert.deepEqual(data(h),['1','2',0,true]);assert.equal(stored(h).quantity,'1');
 assert.equal(h.run('saves'),0);assert.equal(h.run('cellReviewButton()'),'');
});
test('a racing commit after the decision read cannot overwrite the newer amount',async()=>{
 const h=phone();
 await h.run("key('1');remote('2');peerApi.save=async(...args)=>{remote('3',garlic,false);return save(...args)};answers.push('1');resolveCells()");
 assert.deepEqual(data(h),['1','3',0,true]);assert.match(h.run('keypadReview()'),/于姐 3 봉/);
});
test('cancelling the second of two conflicting choices changes neither product',async()=>{
 const h=phone();
 await h.run("key('1');Core().edit(draft,other,'quantity','7');persistLocal();remote('2');remote('6',other);answers.push('2',null);resolveCells()");
 assert.deepEqual(data(h),['1','2',0,true]);assert.equal(h.run('draft.items[other].quantity'),'7');
 await h.run("answers.push('2','1');resolveCells()");
 assert.deepEqual(data(h),['2','2',1,false]);assert.equal(h.run('server.draft.items[other].quantity'),'7');
});
test('switching to a different order while a decimal is unfinished keeps the original side copy',async()=>{
 const h=phone('order');
 h.run("key('1');key('.');server=C.clone(server);server.revision++;server.localId=server.orderId=server.draft.id='count-new-doc';peerReceive(server)");
 assert.match(h.run('keypadReview()'),/保留本机副本/);
 await h.run('peerUseRemote()');
 assert.equal(h.run('draft.id'),'count-new-doc');
 assert.equal(h.run('!!(keypad||editId||editRaw||keySelection||entered)'),false);
 const held=[...h.saved.entries()].find(([key])=>key.includes(':before-shared:'));
 assert.equal(JSON.parse(held[1]).draft.items[ID].quantity,'1.');
 assert.equal(stored(h).quantity,'');
});
test('an untouched quantity updated through a delayed save receipt still selects its new value once',async()=>{
 const h=phone('order');
 h.run("Core().edit(draft,other,'quantity','5');remote('2',garlic,false)");
 await h.run('peerSave()');
 assert.equal(h.run('editRaw'),'2');assert.match(h.run('lastToast'),/于姐已填 2/);
 h.run("key('4');key('7')");
 assert.equal(stored(h).quantity,'47');
});
const narrowScope=`
 const next=C.clone(server.draft);next.scope=['kr'];next.contentVersion++;
 Core().edit(next,'cn:3','decision','pending');delete next.seen['cn:3'];
 commit(next);peerReceive(C.clone(server));
`;
for(const viaSave of [false,true]){
 const route=viaSave?'save receipt':'live update';
 for(const typing of [false,true])test(route+' removes an open category '+(typing?'during typing':'before typing'),async()=>{
  const h=phone();
  if(!typing)h.run("remote('6','cn:3')");
  if(viaSave)h.run("key('9');peerApi.save=(base,sent)=>new Promise(resolve=>globalThis.finish=()=>resolve(save(base,sent)))");
  h.run("tryLeave('order');openOrderKey('cn:3','qty')");
  assert.equal(h.run('draft.catalog[pos].id'),ID);
  const pending=viaSave?h.run('peerSave()'):null;
  if(typing)h.run("typeOrderKey('3')");
  h.run(narrowScope);
  if(viaSave){h.run('finish()');await pending;}
  assert.equal(h.run('Core().validate(draft,source)'),true);
  assert.equal(h.run('Core().validate(JSON.parse(localStorage.getItem(KEY)).draft,source)'),true);
  assert.equal(h.run("server.draft.items['cn:3'].quantity"),'');
  assert.equal(h.run("server.draft.items[garlic].quantity"),viaSave?'9':'');
  assert.equal(h.run('cloudConflict'),typing);
  if(typing){
   assert.equal(h.run("draft.items['cn:3'].quantity"),'3');
   assert.equal(h.run("JSON.parse(localStorage.getItem(KEY)).draft.items['cn:3'].quantity"),'3');
   await assert.rejects(h.run('peerFinalize()'),/冲突/);
   await h.run('peerSave()');
   assert.equal(h.run('saves'),viaSave?1:0);
  }else{
   assert.equal(h.run('!!(keypad||editId||editRaw||entered||keySelection)'),false);
   assert.equal(h.run('draft.scope.join()'),'kr');
   assert.match(h.run('lastToast'),/移出本单范围/);
   assert.throws(()=>h.run("openOrderKey('cn:3')"),/范围/);
   assert.throws(()=>h.run("applyQty('cn:3','7')"),/范围/);
   await h.handlers.click({target:{closest:s=>s==='[data-act]'?{dataset:{act:'key',key:'3'}}:null}});
   assert.equal(h.run('peerDirty()'),false);
  }
 });
}
test('removing the previous category leaves an in-scope order editor active and clears held quantities outside it',()=>{
 const h=phone();
 h.run("remote('2','cn:3');tryLeave('order');openOrderKey('cn:3');typeOrderKey('del');openOrderKey(garlic)");
 assert.equal(h.run("draft.items['cn:3'].quantity"),'');
 const held=h.run("heldPrev['cn:3']");
 assert.equal(held.quantity,'2');
 assert.equal(held.unit,h.run("draft.items['cn:3'].unit"));
 assert.equal(held.draftId,h.run('draft.id'));
 assert.equal(h.run('draft.catalog[pos].id'),'cn:3');
 h.run(narrowScope);
 assert.equal(h.run("!!(heldPrev['cn:3']||cloudConflict)"),false);
 assert.equal(h.run('keypad&&editId'),ID);assert.equal(h.run('draft.catalog[pos].id'),ID);
 h.run("typeOrderKey('4')");
 assert.equal(stored(h).quantity,'4');
});
