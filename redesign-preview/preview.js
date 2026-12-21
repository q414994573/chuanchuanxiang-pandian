import {initializeApp} from 'firebase/app';
import {getAuth,onAuthStateChanged,signInWithEmailAndPassword,signOut,EmailAuthProvider,reauthenticateWithCredential,updatePassword} from 'firebase/auth';
import {getFirestore,doc,getDocFromServer,runTransaction,serverTimestamp} from 'firebase/firestore';
import {store} from '../cloud/store.js';
import C from '../cloud/core.cjs';
import A from '../cloud/account.cjs';
import S from './search.cjs';
import warmIntro from './intro-idle.cjs';
import Flow from './count-flow.cjs';
import ClockWindow from './clock-window.cjs';
import Backup from './draft-backup.cjs';
import Recovery from './recovery.cjs';
import Entry from './entry-mode.cjs';
import Auto from './order-autosave.cjs';
import Shared from './shared-draft.cjs';
import Feedback from './interaction-feedback.cjs';
import Speech from './product-speech.cjs';
import StockRepair from './stock-unit-corrections.cjs';
import {sharedCountStore} from '../cloud/shared-count.js';

const Core=()=>window.CountCore;
const exportOffline=()=>typeof navigator!=='undefined'&&navigator.onLine===false;
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS=Flow.CATS;
const PRODUCTION=document.documentElement?.dataset.orderMode==='production';
const MODE=Entry.settings(PRODUCTION);let KEY=MODE.key;
const productSpeech=Speech.create(window,{key:KEY+':product-speech',onActiveChange:on=>{if(on)interactionFeedback.duckSound?.();}});
const interactionFeedback=Feedback.create(window,{key:KEY+':feedback',soundMuted:()=>productSpeech.active(),interruptSpeech:()=>productSpeech.stop()});
const searchActivity=S.createActivity(window,{key:KEY+':search-activity'});
let releaseLocked=PRODUCTION,configFailed=false;
let entryPhase='',entryVisual=null,entryTimer=null,retryAccount=null,accountSubmitting=false;
const app=document.getElementById('app');
const cloudWait=document.createElement?Entry.wait.create(window,document):null;
// Keep the sticky control stack flush with the actual rendered header height.
const stickyBanner=document.querySelector('.banner');
if(stickyBanner){
 const syncBanner=()=>document.documentElement.style.setProperty('--banner',Math.ceil(stickyBanner.getBoundingClientRect().height)+'px');
 syncBanner();
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncBanner).observe(stickyBanner,{box:'border-box'});
}

let source,aliasById=new Map(),draft,pos=0,field='stock',screen='count',keypad=false,textMode=false,viewCat='kr',orderCat='kr',moduleEnd=false,entered=null;
let catScroll=Object.fromEntries(CATS.map(([cat])=>[cat,0])),orderScroll=Object.fromEntries(CATS.map(([cat])=>[cat,0]));
const moduleScroll={count:0,order:0,more:0};
let user=null,member=null,auth,db,api=null,order=null,baseQty={},baseUnits={},stocks={},stockBase={},stockBaseUnits={},history=[];
let query='',status='正在准备…',sample=false,demoRole=null,busy=false,orderDirty=false,editId=null,editRaw=null;
let deletingQty=null;
let heldPrev={},ack={},yellowOn=true,yellowOnly=false,archives=[],archiveAmounts=null,archiveRequest=0,archiveNotice='',cloudTimer=null,cloudPending=false,morePane='';
let searchScroll=null,searchCat=null,wantFind=false,skipActUntil=0;
let orderSearchOpen=false,searchContext=null,searchComposing=false;
let searchCatalogKey=null,searchAliasKey=null,searchIndex=null,searchQuery=null,searchResult=null;
let progressSnapshotKey=null,progressSnapshot=null;
let rowTap=null;
let editField='qty';
// Selection belongs only to the current keypad edit, never to saved data.
// Opening a number selects it visually; only the first numeric key replaces it.
let keySelection=null;
let localSaveFailed=false;
let lastLocalRaw=null,localSerial=0,localBlocked=false,localConflict=false;
let backupUid=null,cloudBase,cloudReady=false,cloudReading=false,cloudWriting=false,cloudConflict=false;
let cloudPhase='waiting',cloudAt=null,retryDelay=5000,sessionEpoch=0;
let latestOrder=null,latestMessage='',latestRequest=0,directoryRecords=[],directoryCursor=null,directoryMore=false,directoryDate='',directoryMessage='',directoryRequest=0;
let preparedExport=null,orderOpenRequest=0,noticeDetailFlight=null,firstRead=null;
let peerArchivePage=null,peerArchiveDetail=null;
let orderSaveNotice=null;
const moreSections={};
// Keep these panels open during in-place updates, but start each visit collapsed.
function resetMoreSettings(){
 moreSections.feedback=moreSections.notifications=moreSections.updates=false;
}
// Shared-order autosave is separate from the owner's private draft backup.
let orderStageWriting=false,orderTimer=null,orderFlight=null,orderBase=null,orderAutoBlocked=false,orderRetry=5000;
let orderObserved='',orderLocalRaw=null,orderLocalKey=null,orderLocalFailed=false,orderMutation=null;
let peerEnabled=false,peerApi=null,peerBase=null,peerLatest=null,peerStop=null,peerViewing=true,peerFlight=null,peerConflict='',peerSavedBase=null,peerRestoreFlight=null;
let storagePlan=null,storageContext='',storageNotice='';
function storageToken(){return JSON.stringify([sessionEpoch,localSerial,lastLocalRaw,peerLocalToken(),orderLocalKey,orderLocalRaw]);}
function storageIdle(){
 if(sample)throw Error('样例模式不清理本机记录');
 if(peerFlight||peerRestoreFlight||cloudWriting||cloudReading||orderFlight||orderStageWriting||keypad||textMode||editId)throw Error('请先收起键盘，等待正在进行的保存完成，再检查本机空间');
}
function storageSize(n){return n>=1048576?(n/1048576).toFixed(2)+' MiB':(n/1024).toFixed(1)+' KiB';}
function storageHtml(){
 const info=storagePlan?Entry.storageCleanup.summary(storagePlan):null;
 const details=info?`<p>找到旧副本 ${info.total} 份，约 ${storageSize(info.bytes)}。</p><p>可清理 ${info.removable} 份，约 ${storageSize(info.freeable)}：重复 ${info.duplicates} 份，云端完整存档 ${info.archived} 份。保留 ${info.retained} 份未确认可清理的记录。</p>${info.cloudUnavailable?'<p>部分云端存档未能核对，对应记录已保留；联网后可重新检查。</p>':''}`:'';
 return toolSection('storage','本机空间清理',`<p>仅清理重复副本或已核对有完整云端存档的旧副本。当前盘货、未确认安全的记录、登录和设置保留。云端历史订单不删除。</p><p class="muted">容量按本机文字长度估算，不是手机剩余空间或浏览器总额度。</p>${details}<p role="status">${E(storageNotice)}</p><button type="button" class="ghost" data-act="storage-inspect">检查可清理空间</button>${info?.removable?'<button type="button" class="ghost" data-act="storage-clean">清理已核对的旧副本</button>':''}`);
}
async function inspectStorage(){
 storageIdle();storagePlan=null;storageNotice='正在核对旧副本…';
 moreSections.storage=true;render();
 const token=storageToken();
 const plan=Entry.storageCleanup.inspect(localStorage,{key:KEY,source,legacy:PRODUCTION,activeIds:[draft?.id,peerLatest?.localId,order?.id]});
 await Entry.storageCleanup.verifyArchives(plan,source,peerEnabled&&peerApi&&member?async id=>peerApi.archive(C.cloudOrderId(id,MODE.test)):null);
 if(token!==storageToken())throw Error('检查期间当前盘货发生变化，未删除任何记录，请重新检查');
 storagePlan=plan;storageContext=token;
 storageNotice=plan.candidates.length?'检查完成，可以清理下方已核对的副本。':'检查完成，暂未找到可以安全清理的副本。';
 moreSections.storage=true;render();
}
function cleanStorage(approved=false){
 storageIdle();
 if(!storagePlan||storageContext!==storageToken())throw Error('当前盘货已变化，请重新检查可清理空间');
 const info=Entry.storageCleanup.summary(storagePlan);if(!info.removable)return;
 if(!approved)return afterChoice(ask('清理本机旧副本','确认清理',`清理这部设备上已核对的 ${info.removable} 份旧副本，预计释放 ${storageSize(info.freeable)}？当前盘货、保留的完整副本和云端记录不变。`,true),()=>cleanStorage(true));
 // Recheck after the dialog as well: another tab may have written meanwhile.
 if(storageContext!==storageToken())throw Error('当前盘货已变化，请重新检查可清理空间');
 const result=Entry.storageCleanup.execute(localStorage,storagePlan);
 storagePlan=null;storageContext='';
 storageNotice=`已清理 ${result.removed} 份旧副本，约释放 ${storageSize(result.bytes)}。`+(result.changed?`另有 ${result.changed} 份已变化，未删除。`:'')+(result.failed?`另有 ${result.failed} 份清理失败，已保留，请重新检查。`:'');
 // Freeing space alone must not label pending edits as cloud-saved. Retry only
 // the current local envelope, keeping the existing conflict/merge protections.
 if(result.removed&&localSaveFailed&&!localBlocked&&!localConflict){try{saveLocalEnvelope();scheduleCloud();}catch(e){storageNotice+=' 当前盘货仍未保存成功，请保留页面并下载备份。';}}
 moreSections.storage=true;render();toast(storageNotice);
}
function peerDirty(){return !!peerBase&&draft?.id===peerBase.localId&&Shared.signature(draft)!==Shared.signature(peerBase.draft);}
function peerKeepLocal(confirmed=null){
 if(!draft)return;
 // Only a fresh server read may make this extra copy redundant. newBlank
 // archives that exact head atomically; stale peerBase is not proof of backup.
 if(confirmed?.localId===draft.id&&Shared.signature(confirmed.draft)===Shared.signature(draft)&&JSON.stringify(confirmed.draft.catalog)===JSON.stringify(draft.catalog))return;
 try{
  const k=KEY+':before-shared:'+Date.now(),v=JSON.stringify({draft,pos,field,peerBase});localStorage.setItem(k,v);if(localStorage.getItem(k)!==v)throw Error('副本写入失败');
 }catch(e){
  throw Error('本机存储空间不足或不可用，无法保留当前盘货备份；本次操作已暂停。请保留页面并下载备份，不要清除浏览器数据');
 }
}
function peerLocalToken(){return JSON.stringify([Shared.signature(draft),editId,editRaw,Auto.values(order||{})]);}
let shopEpoch=null,clockAnchor=null,clockFlight=null,clockErr=false,clockTimer=0;
const clockTick=()=>typeof performance!=='undefined'?performance.now():Date.now();
const koreaDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
function readableDay(day){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return '日期未核实';
 const [y,m,d]=day.split('-');return y+'年'+Number(m)+'月'+Number(d)+'日（周'+'日一二三四五六'[new Date(day+'T12:00:00Z').getUTCDay()]+'）';
}
const Time=Shared.displayTime,Orders=Entry.history;
let sheetRequest=Entry.sheet.show,vaultStatus='',vaultRunning=false;
// A shared order may advance while the phone's confirmation sheet is open.
// Never apply an old decision to a new account, document, edit or revision.
function decision(spec){
 const token=()=>JSON.stringify([sessionEpoch,screen,localSerial,order?.id,order?.revision,order?.mutationId,
  peerLatest?.orderId,peerLatest?.revision,draft?.id,draft?.contentVersion,editId,editRaw,localConflict,cloudConflict]);
 const start=token();
 const check=value=>{
  if(value!=null&&value!==false&&start!==token()){toast('内容已变化，请核对后再操作');return null;}
  return value;
 };
 const result=sheetRequest(spec);
 return result?.then?result.then(check):check(result);
}
function ask(title,action,body,danger=false){return decision({title,action,body,danger});}
function afterChoice(answer,then,decline=()=>{}){
 const go=ok=>ok?then():decline();
 return answer?.then?answer.then(go).catch(e=>toast(Entry.sheet.message(e))):go(answer);
}
async function archiveOldOrders(){
 if(!user||!member||!PRODUCTION||sample||!api?.sealHistory||vaultRunning)return;
 const epoch=sessionEpoch,client=api;
 if(!await ask('备份旧单','开始核对','将 2026 年 12 月 13 日前的共同订单、修订和保留的草稿复制到门店云端存档，逐份回读。原件保留，不会发出通知。'))return;
 if(vaultRunning||epoch!==sessionEpoch||client!==api)return;
 vaultRunning=true;vaultStatus='正在逐份读取、备份并核对…';render();
 try{
  const result=await client.sealHistory(()=>epoch===sessionEpoch&&client===api);
  if(epoch===sessionEpoch)vaultStatus=Orders.report(result);
 }catch(e){if(epoch===sessionEpoch)vaultStatus='备份未完成，原件保留。'+Entry.sheet.message(e);}
 finally{if(epoch===sessionEpoch){vaultRunning=false;render();}}
}
function recordDate(r){return (r.date||r.draft?.date||'日期未记录')+' · '+Time.update(r);}
function draftDate(d){return d.date+' · '+Time.saved(d);}
function headTime(r){return r.updatedAt===null?'更新时间同步中':Time.update(r);}
function headTimeHtml(r){
 return '<span class="head-time" data-head-time="'+E(r.localId)+'" data-day="'+E(r.date||r.draft?.date)+'">'+E(headTime(r))+'</span>';
}
// A transaction can resolve before OR after the server snapshot for the same
// mutation. Do not lose the known timestamp, or borrow one from another save.
function timedHead(next){
 if(next?.updatedAt===null&&peerLatest?.updatedAt&&next.mutationId&&next.mutationId===peerLatest.mutationId&&
    next.localId===peerLatest.localId&&next.revision===peerLatest.revision)return {...next,updatedAt:peerLatest.updatedAt};
 return next;
}
function showHeadTime(r){
 if(!r)return;
 if(r.updatedAt&&peerBase&&r.localId===peerBase.localId&&r.revision===peerBase.revision&&r.mutationId===peerBase.mutationId){
  const el=document.querySelector('[data-backup-status] > span');
  if(el)el.textContent=backupMessage();
 }
 document.querySelectorAll('[data-head-time]').forEach(el=>{
  if(el.dataset.headTime===r.localId&&el.dataset.day===(r.date||r.draft?.date))el.textContent=headTime(r);
 });
}
const overnightGrace=3*3600000;
// A short clock regression is not evidence of the date. Keep export locked,
// but repaint when the monotonic tick catches up instead of waiting for the
// next ordinary clock refresh. At most one timer per anchor is outstanding.
let clockRepaint=null;
function verifiedDay(shift=0){
 const anchor=clockAnchor,tick=clockTick();
 const delay=ClockWindow.recoveryDelay(anchor,sessionEpoch,tick);
 if(delay&&clockRepaint?.anchor!==anchor){
  if(clockRepaint)clearTimeout(clockRepaint.timer);
  const retry=clockRepaint={anchor};
  retry.timer=setTimeout(()=>{
   if(clockRepaint!==retry)return;
   clockRepaint=null;
   if(clockAnchor===anchor&&anchor.epoch===sessionEpoch&&shopLive())updateSupplierNetworkNotes();
  },delay);
 }
 return ClockWindow.verifiedDay(anchor,sessionEpoch,tick,Date.now(),shift);
}
function eligibleShopDate(date,day=verifiedDay()){
 return !!day&&(date===day||date===verifiedDay(overnightGrace));
}
// Date checks use the same bounded KST clock as supplier export. No network
// request on a tap. A clock interval spanning midnight or 03:00 isn't proof.
function orderWindowBlock(date){
 if(!shopLive())return '';
 const day=verifiedDay();
 if(!day||date!==day&&!verifiedDay(overnightGrace))return '正在核对韩国时间，暂时只读';
 if(!eligibleShopDate(date,day))return date>day?'还没到本单日期，暂时只读':'已过韩国时间次日 03:00，本单只供查阅';
 return '';
}
function amendmentBlock(){
 if(!shopLive()||order?.orderStage!=='finalized')return '';
 if(!peerLatest||peerLatest.date!==order.date)return '正在核对当前定稿日期，暂时只读';
 return orderWindowBlock(order.date);
}
// Pass this into the transaction, too. An approval request or a transaction
// retry can finish on the other side of the cutoff.
function shopCommitCheck(date,opening=null){
 if(!shopLive())return;
 const epoch=sessionEpoch;
 return actual=>{
  if(epoch!==sessionEpoch||!shopLive()||date!==actual)throw Error('账号或订单日期已变化，请重新核对');
  const reason=opening?openingDateBlock(actual,opening):orderWindowBlock(actual);
  if(reason)throw Error(reason);
 };
}
let reviewTimer=0,reviewPosting=null;
function reviewNow(committedAt){
 // The phone-only date check starts one minute early to protect midnight.
 // Never reuse that lower bound as a clock for a 90-second review.
 if(reviewClockReady())return clockAnchor.ms+clockTick()-clockAnchor.tick;
 return Number.isFinite(committedAt)?committedAt:Date.now();
}
function peerReviewPause(){
 const pause=peerLatest?.localId===draft?.id&&peerApi?.pendingReview?.(peerLatest);
 if(pause>0){
  const client=peerApi;
  clearTimeout(reviewTimer);
  reviewTimer=setTimeout(()=>{if(client===peerApi)updateSupplierNetworkNotes();},Math.ceil(pause)+20);
  return '同事正在核对订货冲突，请稍后确认整单。';
 }
 return '';
}
function reviewClockReady(){
 return clockAnchor?.source==='server'&&!clockErr&&!!verifiedDay()&&
  Math.abs(Date.now()-clockAnchor.wall-(clockTick()-clockAnchor.tick))<3000;
}
function announceChoiceReview(){
 const client=peerApi,epoch=sessionEpoch,base=peerBase;
 if(!client?.notifyReview||!reviewClockReady()||!shopLive()||exportOffline()||!base?.draft?.scope||order||!peerViewing||
    peerLatest?.stage!=='draft'||peerLatest.localId!==base.localId||
    !Shared.conflicts(base.draft,draft,peerLatest.draft)?.length)return;
 const active=()=>client===peerApi&&epoch===sessionEpoch&&peerViewing&&cloudConflict&&peerBase===base&&!order&&reviewClockReady();
 if(reviewPosting?.client===client)return;
 const posting=reviewPosting={client};
 posting.task=client.notifyReview(base,draft,active).then(result=>{
  if(active()&&result&&result.revision>peerLatest?.revision)peerReceive(result);
 }).catch(()=>{}).finally(()=>{if(reviewPosting===posting)reviewPosting=null;});
}
function clearChoiceReview(){
 const client=peerApi,epoch=sessionEpoch;
 if(!client?.clearReview||cloudConflict||cloudPending||!peerViewing)return;
 client.clearReview(draft?.id,()=>client===peerApi&&epoch===sessionEpoch).catch(()=>{});
}
function finalizeBlock(){
 if(!order&&peerEnabled&&cloudConflict)return '本机有未处理的冲突，请核对后再确认整单。';
 if(shopLive()&&wakeGate())return '请先核对最新订单，再确认整单。';
 if(!order&&peerEnabled){const pause=peerReviewPause();if(pause)return pause;}
 if(peerApi?.amend&&exportOffline())return '当前离线，联网后可确认整单';
 if(!shopLive())return '';
 const day=verifiedDay();
 if(!day)return '正在核对韩国日期，请稍后确认整单';
 if(draft?.date!==day&&!verifiedDay(overnightGrace))return '正在核对韩国时间 03:00 的交界时间，请稍后确认整单';
 if(draft?.date>day)return readableDay(draft.date)+'才可定稿。可先盘货并保存草稿。';
 if(!eligibleShopDate(draft?.date,day))return readableDay(draft?.date)+'的盘货已超出定稿时段。请在「更多」新建本次盘货，原草稿会保留。'+(peerLatest&&peerLatest.localId===draft?.id?headTime(peerLatest):Time.saved(draft));
 return '';
}
async function firestoreClock(signal){
 const project=db?.app?.options?.projectId, account=user;
 if(!project||!account?.getIdToken)throw Error('no database clock');
 const root='projects/'+project+'/databases/(default)/documents';
 const name=root+'/members/'+account.uid;
 const token=await account.getIdToken();
 const response=await fetch('https://firestore.googleapis.com/v1/'+root+':batchGet',{
  method:'POST',cache:'no-store',signal,
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({documents:[name],mask:{fieldPaths:['active']}})
 });
 if(!response.ok)throw Error('database clock unavailable');
 const rows=await response.json(),row=Array.isArray(rows)&&rows.find(r=>r.found?.name===name);
 const ms=Date.parse(row?.readTime||'');
 if(!Number.isFinite(ms)||!row.found.fields?.active?.booleanValue)throw Error('invalid database clock');
 return ms;
}
async function phoneClock(){
 const ms=Date.now();
 if(!Number.isFinite(ms))throw Error('invalid phone clock');
 return {ms,slack:0};
}
// Only the handset fallback has this uncertainty band. A trusted sample
// replaces it in the background, even after the screen is already usable.
const phoneClockMargin=60000;
function installShopClock(c,ms,slack,source){
 if(c.epoch!==sessionEpoch||clockFlight!==c)return '';
 clockAnchor={epoch:c.epoch,ms,tick:clockTick(),slack,source,wall:Date.now()};clockErr=false;
 clearTimeout(clockTimer);
 const time=(ms+9*3600000)%86400000;
 const until=(time<overnightGrace?overnightGrace:86400000)-time;
 const remaining=until-slack;
 clockTimer=setTimeout(()=>{
  if(c.epoch===sessionEpoch&&shopLive()){updateSupplierNetworkNotes();syncShopClock(true);}
 },Math.min(source==='phone'?30000:3600000,remaining>0?remaining:until+1));
 updateSupplierNetworkNotes();
 if(source==='server'){orderThread.resume();noticeCleanupSignal('clock');if(cloudConflict)announceChoiceReview();}
 return verifiedDay();
}
async function syncShopClock(force=false){
 if(!shopLive())return '';
 if(!force&&verifiedDay()&&clockTick()-clockAnchor.tick<60000)return verifiedDay();
 if(clockFlight?.epoch===sessionEpoch)return clockFlight.task;
 const c={epoch:sessionEpoch};clockFlight=c;
 const begin=clockTick(),controller=typeof AbortController!=='undefined'?new AbortController():null;
 const nonce=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2);
 const site=(async()=>{
  const response=await fetch('./firebase-config.json?clock='+nonce,{method:'HEAD',cache:'no-store',credentials:'same-origin',signal:controller?.signal});
  const ms=Date.parse(response.headers.get('Date')||''),age=Number(response.headers.get('Age')||0);
  if(!response.ok||!Number.isFinite(ms)||!Number.isInteger(age)||age<0||age>5)throw Error('invalid site clock');
  return {ms:ms+age*1000,precision:1000};
 })();
 let timer;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('clock timeout')),5000);});
 function applySample(ms,precision){
  const elapsed=clockTick()-begin;
  if(elapsed<0||elapsed>5000)throw Error('slow clock');
  return installShopClock(c,ms,precision+elapsed,'server');
 }
 const database=firestoreClock(controller?.signal).then(ms=>applySample(ms,0));
 const pages=site.then(({ms,precision})=>{
  const day=applySample(ms,precision);
  // An HTTP Date header has whole-second precision. Let the database
  // refine a measurement spanning midnight or 03:00 before cancelling it.
  if(day&&verifiedDay(overnightGrace))return day;
  return Promise.race([database,timeout]).catch(()=>day);
 });
 const cloud=Promise.race([Promise.any([pages,database]),timeout]);
 c.network=cloud.catch(()=>'');
 const fallback=phoneClock().then(({ms})=>{
  if(c.epoch!==sessionEpoch||clockFlight!==c)return '';
  if(clockAnchor?.source==='server'&&clockAnchor.epoch===c.epoch){
   const elapsed=clockTick()-clockAnchor.tick;
   if(elapsed>=0&&elapsed<3600000&&Math.abs(Date.now()-clockAnchor.wall-elapsed)<2000)return verifiedDay();
  }
  return installShopClock(c,ms-phoneClockMargin,phoneClockMargin*2,'phone');
 });
 c.task=Promise.any([cloud,fallback]).catch(()=>{
  if(c.epoch===sessionEpoch&&clockFlight===c){
   clockAnchor=null;clockErr=true;clearTimeout(clockTimer);
   clockTimer=setTimeout(()=>{if(c.epoch===sessionEpoch&&shopLive()&&document.visibilityState!=='hidden')syncShopClock(true);},30000);
   updateSupplierNetworkNotes();
  }
  return '';
 });
 Promise.allSettled([cloud,fallback]).then(()=>{
  controller?.abort();clearTimeout(timer);if(clockFlight===c)clockFlight=null;
 });
 return c.task;
}

async function openingDay(){
 if(!shopLive())return today();
 const epoch=sessionEpoch;
 await syncShopClock();
 if(clockAnchor?.source!=='server'&&clockFlight?.network)await clockFlight.network;
 if(epoch!==sessionEpoch||!shopLive())throw Error('账号已切换，请重新打开新建盘货');
 const day=verifiedDay();
 if(!day)throw Error('正在核对韩国日期，请稍后重新打开新建盘货');
 return day;
}
function archivedOrder(){return !!(shopLive()&&api?.sealHistory&&order&&Orders.period.legacy(order.date));}
function historicalShopOrder(){return !!(shopLive()&&order&&(archivedOrder()||!peerViewing||!peerLatest||peerLatest.orderId!==order.id));}
function shopLive(){return PRODUCTION&&!sample&&peerEnabled&&shopEpoch===sessionEpoch;}
function entryOrderId(){return new URLSearchParams(location.search).get('order');}
function followCurrentEntry(){if(!entryOrderId())return;const url=new URL(location.href);url.searchParams.delete('order');historyReplace(url);}
// Reuse the existing shared head. No second watch or read per filter.
let traceRefresh=null,statsRefresh=null;
function subscribeStats(listener){
 statsRefresh=listener;
 return ()=>{if(statsRefresh===listener)statsRefresh=null;};
}
function subscribeTrace(listener){
 traceRefresh=listener;
 return ()=>{if(traceRefresh===listener)traceRefresh=null;};
}
// Optional, foreground-only reader. Its failures never propagate to the
// order, clock, phone subscription, delivery, or notification click paths.
let noticeCleaner=null;
function noticeIdentity(){
 if(!shopLive()||!user?.uid||!member?.active||!peerApi||!api||!peerLatest)return '';
 return sessionEpoch+'/'+user.uid+'/'+Entry.noticeCleanup.key(peerLatest);
}
function noticeVisible(element){
 if(!element?.isConnected)return false;
 const rect=element.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
 return rect.width>0&&rect.height>0&&element.contains(document.elementFromPoint(x,y));
}
function noticeState(){
 const identity=noticeIdentity();
 if(!identity||releaseLocked||isolatedDraft||exportOffline()||document.visibilityState!=='visible'||
    !document.hasFocus()||document.querySelector('#ccx-welcome,#ccx-start-help,#ccx-return-state')||
    wakeNeeded||wakeRead||wakeFailed?.client===peerApi||watchFailure?.client===peerApi||
    cachedHead===peerApi||clockAnchor?.source!=='server'||clockErr||cloudConflict)return null;
 const day=verifiedDay(),cutoff=verifiedDay(overnightGrace);
 if(!day||!cutoff)return null;
 const until=clockAnchor.ms+clockTick()-clockAnchor.tick+clockAnchor.slack;
 const access=window.ccxPhone?.noticeAccess?.(user.uid,until);
 if(!access)return null;
 const bar=app.querySelector('.bar[data-notice-order]');
 const shown=screen==='order'&&peerViewing&&order?.orderStage==='finalized'&&
   order.id===peerLatest.orderId&&order.mutationId===peerLatest.mutationId&&
   peerLatest.body===order.snapshot&&bar?.dataset.noticeOrder===order.mutationId&&
   !query&&!yellowOnly&&!noticeEditing()&&!dispatchBlock()&&!dirtyCount()&&
   !document.querySelector('dialog[open]')&&noticeVisible(bar.querySelector('.cats'))&&
   (!bar.querySelector('.changes-banner')||noticeVisible(bar.querySelector('.changes-banner')));
 return {...access,day,cutoff,until,sinceNow:until-2*clockAnchor.slack,scope:new URL('./',location.href).href,
   epoch:sessionEpoch,uid:user.uid,head:peerLatest,peer:peerApi,api,order,versions:history,
   shown:shown?identity:''};
}
function noticeCleanupSignal(kind){
 try{
  if(!PRODUCTION||!window.ccxPhone?.noticeAccess)return;
  // Bind early, independently of any screen, welcome overlay or current
  // order. No extra clock or subscription request is made by the cleaner.
  if((kind==='access'||kind==='clock')&&shopLive()&&user?.uid&&member?.active&&
     clockAnchor?.source==='server'&&verifiedDay()&&!clockErr){
   window.ccxPhone.noticeAccess(user.uid,clockAnchor.ms+clockTick()-clockAnchor.tick+clockAnchor.slack);
  }
  noticeCleaner??=Entry.noticeCleanup.create({identity:noticeIdentity,state:noticeState});
  noticeCleaner.signal(kind);
 }catch{}
}
// A focused quantity isn't by itself a local choice. Rebase only if the
// open cell actually changed during a successful three-way merge. Other
// products, including delayed save receipts, cannot re-arm a typed number.
function openDraftChoice(){
 if(!draft?.scope||order||!keypad||(editId?editField:field)!=='qty')return null;
 const id=editId||draft.catalog[pos]?.id;
 return id&&draft.items[id]?{id,doc:draft.id,value:Shared.choice(draft,id)}:null;
}
function inDraftScope(next,id){
 const row=next.catalog.find(p=>p.id===id);
 return !!row&&Core().inScope(next,row);
}
function requireDraftItem(id){
 if(!order&&draft?.scope&&!inDraftScope(draft,id))throw Error('这件商品已移出本单范围，请重新选择');
}
// Order search can open a product before its first keystroke moves pos.
// Validate the whole merge before releasing any editor or local backup.
function reconcileDraftScope(next){
 if(!next.scope)return;
 if(!Core().validate(next,source))throw Shared.failure('盘货范围与另一部手机的输入冲突，本机修改已保留');
 const active=editId||entered?.id||next.catalog[pos]?.id;
 for(const id of Object.keys(heldPrev)){
  if(!inDraftScope(next,id)||draft?.id!==next.id||Shared.choice(draft,id)!==Shared.choice(next,id))delete heldPrev[id];
 }
 if((keypad||textMode)&&!inDraftScope(next,active)){
  keypad=textMode=false;entered=editId=editRaw=null;clearKeySelection();
  toast('正在查看的商品已移出本单范围');
 }
 if(!next.catalog[pos]||!Core().inScope(next,next.catalog[pos])){
  pos=editId?next.catalog.findIndex(p=>p.id===editId):next.catalog.findIndex(p=>Core().inScope(next,p));
  field='qty';
 }
}
function rebaseOpenChoice(before,record){
 if(!before)return;
 const active=openDraftChoice();
 if(!active||active.doc!==before.doc||active.id!==before.id||active.value===before.value)return;
 const id=active.id;
 delete heldPrev[id];deletingQty=null;
 if(editId){
  editRaw=orderValue(id,'qty');
  armKeySelection('order',id,'qty',editRaw);
 }else captureEntered(true);
 if(textMode){
  const input=document.querySelector('input.plain');
  if(input){input.value=draft.items[id].quantity;input.select();}
 }
 const value=choiceLabel(draft,id);
 toast(choiceAuthor(record,id)+(draft.items[id].quantity?'已填 ':'更新为 ')+value);
}
let cellReview=null;
// A head identifies a single version. A tab tap or foreground check must
// never supersede a still valid read of that same version.
function currentDetail(record=peerLatest){
 const r=noticeDetailFlight;
 return r&&r.client===peerApi&&r.epoch===sessionEpoch&&r.request===orderOpenRequest&&
  record?.stage==='finalized'&&r.id===record.orderId&&r.revision===record.revision&&r.mutation===record.mutationId?r:null;
}
function matchingFinal(){
 return shopLive()&&peerViewing&&peerLatest?.stage==='finalized'&&peerLatest.localId===draft?.id;
}
function retireDetail(){
 const old=noticeDetailFlight;
 if(old){
  noticeDetailFlight=null;
  clearTimeout(old.timer);old.release();
 }
}
function readDetail(record,pinned){
 const prior=currentDetail(record);if(prior)return prior;
 retireDetail();
 const flight=noticeDetailFlight={client:peerApi,id:record.orderId,epoch:sessionEpoch,revision:record.revision,
  mutation:record.mutationId,tab:tryLeave.serial};
 // A new head, logout or timeout releases any notification waiter even
 // when the original transport never settles. Its payload is then inert.
 flight.task=new Promise(resolve=>{flight.release=resolve;});
 const finish=error=>{
  if(flight!==noticeDetailFlight)return;
  const active=currentDetail()===flight;
  retireDetail();
  if(active&&error){
   if(!shopLive())status=error.message;
   if(shopLive()&&peerViewing){
    failedDetail={id:record.orderId,mutation:record.mutationId,epoch:sessionEpoch};
    wakeFailed={client:peerApi,epoch:sessionEpoch};wakeNeeded=true;
    if(!returnPanel&&screen!=='more')beginReturnPanel(peerApi);
   }
   render();
  }
  updateReturnPanel();
  if(active&&!error&&updater){paintUpdate();updater.prepare();}
 };
 if(shopLive())flight.timer=setTimeout(()=>finish(Error('明细读取超时，请重新核对')),16000);
 openOrder(record.orderId,!pinned,order?.id===record.orderId,flight).then(()=>finish(),finish);
 return flight;
}
function peerReceive(record,force=false){
 if(record&&peerLatest&&record.revision<peerLatest.revision)return;
 if(noticeDetailFlight&&!currentDetail(record)){
  retireDetail();Promise.resolve().then(updateReturnPanel);
 }
 if(cellReview?.asking&&record&&record.revision>cellReview.revision)Entry.sheet.cancel();
 if(setup84?.adjust&&!matchesScopeHead(setup84,record)){
  const saving=setup84.saving;
  setup84=null;
  if(!saving&&screen==='more')toast('共同盘货已更新，已关闭原范围选择，请重新核对');
 }
 if(record?.stage==='finalized'&&order?.id===record.orderId&&record.mutationId!==order.mutationId)rememberReadingPlace();
 record=timedHead(record);peerLatest=record;showHeadTime(record);traceRefresh?.(record);statsRefresh?.(record);if(!record&&shopLive()){preparedExport=null;updateSupplierNetworkNotes();return;}if(!record||peerFlight||peerRestoreFlight||cloudConflict&&!peerBase)return;
 noticeCleanupSignal();
 const pinned=entryOrderId();
 if(pinned&&pinned!==record.orderId&&order?.id===pinned){
  peerViewing=false;
  if(!keypad&&!textMode)render();
  return;
 }
 if(!peerViewing){if(shopLive()&&order&&!keypad&&!textMode)render();return;}
 if(heldAmendment(record)){
  // The operator still needs the original names, units and before/after
  // values. Do not orphan that journal or attach it to a different draft.
  amendmentCell=null;preparedExport=null;
  render();return;
 }
 if(!force&&peerBase?.revision===record.revision&&peerBase.localId===record.localId)return;
 try{
  const focusedChoice=openDraftChoice();
  let next=record.draft;
  // Preserve the older stock/quantity editor's conservative unit checks.
  // Scoped quantities live in draft immediately, including partial numbers,
  // pending clears, explicit skips and holds. Shared.merge compares them.
  if(peerBase&&(keypad||textMode)&&record.stage==='draft'&&record.localId===peerBase.localId&&
      (!focusedChoice||!record.draft.scope||textMode&&editId&&editRaw!==orderValue(editId,editField))){
   const active=editId||draft?.catalog[pos]?.id,which=editId?editField:field;
   const keys=which==='stock'?['stock','stockUnit','stockStatus']:['quantity','unit','decision'];
   const cell=d=>JSON.stringify(keys.map(key=>d.items?.[active]?.[key]));
   if(active&&cell(peerBase.draft)!==cell(record.draft)&&cell(draft)!==cell(record.draft))throw Shared.failure('当前正在填写的格子收到不同的云端内容，本机输入已保留，请核对后继续');
  }
  // Same-order amendments already merge against their saved base, including our own receipt.
  if(peerBase && (record.stage!=='draft'||record.localId!==peerBase.localId) &&
      (unfinishedOrderInput()||orderDirty||amendmentCell&&record.localId!==peerBase.localId)){
   if(record.revision===peerBase.revision&&record.localId===peerBase.localId)return;
   throw Shared.failure('门店定稿已更新，本机输入已保留，请完成当前编辑后核对。');
  }
  if(peerBase&&peerDirty()){
   if(record.stage!=='draft'||record.localId!==peerBase.localId)throw Shared.failure('共同盘货已定稿或已开始新单，本机未上传内容已保留。请下载备份并核对当前盘货');
   next=Shared.merge(peerBase.draft,draft,record.draft);
  }
  if(draft?.id!==record.localId){yellowOnly=false;setup84=null;onlyMissing=false;}
  if(draft?.id!==record.localId||record.stage!=='draft'){
   // An accepted different document or finalized snapshot cannot inherit an
   // editor from the previous working draft.
   entered=null;editId=null;editRaw=null;keypad=false;textMode=false;
   clearKeySelection();heldPrev={};ack={};
  }
  reconcileDraftScope(next);
  draft=C.clone(next);peerBase=record;peerConflict='';cloudConflict=false;cloudReady=true;cloudAt=Time.millis(record.updatedAt)||Date.now();
  if(record.stage==='draft'){StockRepair.applyBlank(draft);rebaseOpenChoice(focusedChoice,record);loadReferences();}
  cloudPending=peerDirty();cloudPhase=cloudPending?'waiting':'saved';
  if(record.stage==='draft'){
   order=null;orderDirty=false;orderAutoBlocked=false;preparedExport=null;
  }else{
   keypad=false;textMode=false;editId=null;editRaw=null;
   // The finalized order is read through the existing verified export path.
   if(!pinned||pinned===record.orderId){
    readDetail(record,pinned);
   }
  }
  pos=Math.min(pos||0,draft.catalog.length-1);persistPeerHead(record);
  // Replacing rows removes the native input and its composition/caret state.
  // Merge immediately, but let leaving text mode render the updated list.
  if(textMode){paintBackupStatus();refreshDraftProgress();}
  else if(!keypad)render();else {paintRows();paintBackupStatus();refreshDraftProgress();}
  if(cloudPending&&!localSaveFailed)scheduleCloud();
  clearChoiceReview();
 }catch(e){peerConflict=e.message;cloudConflict=true;cloudPending=true;paintBackupStatus();toast(Entry.sheet.message(e));
  if(e.code==='shared/conflict')announceChoiceReview();
 }
}
function peerSubscribe(epoch){
 if(peerStop)peerStop();
 watchFailure=null;cachedHead=null;
 const client=peerApi,subscription=++subscriptionId;
 const active=()=>subscription===subscriptionId&&epoch===sessionEpoch&&peerApi===client;
 peerStop=client.watch(record=>{
  if(!active())return;
  const recovered=cachedHead===client;cachedHead=null;peerReceive(record);
  if(recovered)updateSupplierNetworkNotes();
 },e=>{if(!active())return;cloudPhase='failed';peerConflict=e.message;if(shopLive()){watchFailure={client,epoch};wakeNeeded=true;updateSupplierNetworkNotes();}paintBackupStatus();},()=>{
  if(active()&&shopLive()){cacheNotice++;cachedHead=client;updateSupplierNetworkNotes();}
 });
}
function noticeEditing(){
 const stats=document.querySelector('#ccx-order-stats')?.firstElementChild?.shadowRoot;
 const focused=stats?.activeElement||document.activeElement;
 return !!(keypad||textMode||editId||amendmentCell||amendLocked()||orderDirty||peerDirty()||
   cloudConflict||localSaveFailed||orderLocalFailed||orderFlight||peerFlight||orderStageWriting||busy||
   orderSearchOpen||setup84||preparedExport||stats?.querySelector('#shade .sheet')||
   (!focused?.readOnly&&focused?.matches?.('input,textarea,select,[contenteditable="true"]')));
}
// An OS tap can reach an already-visible window before the snapshot listener.
// Loading a historical revision does not prove that the order for export is fresh.
async function visitLatestNotice(tag,active){
 const epoch=sessionEpoch,client=peerApi;
 const [id,raw]=tag.split('/'),amended=raw.startsWith('amend-');
 const mutation=amended?raw.slice(6):raw;
 if(!shopLive()||!client?.read)return 'retry';
 const valid=()=>active()&&epoch===sessionEpoch&&client===peerApi&&shopLive();
 const preview=preparedExport?.kind==='supplier';
 if(preview)preparedExport=null;
 wakeNeeded=true;
 // A real editor must not lose its input. Block stale delivery until a
 // successful foreground verification, even if the user dismisses the hint.
 if(noticeEditing()||exportOffline()){
  // Deferring a notice to protect an editor or a pending submission is
  // not a network failure. Keep export locked without a false error layer.
  wakeFailed={client,epoch,deferred:!exportOffline()};
  updateSupplierNetworkNotes();
  return exportOffline()?'retry':'editing';
 }
 const read=recheckOnReturn(false,id);
 if(preview)render();
 await read;
 // A second tap or foreground event can have superseded the first read.
 while(valid()&&wakeRead?.client===client&&wakeRead.epoch===epoch&&wakeRead.task)await wakeRead.task;
 if(!valid()||exportOffline()||wakeNeeded||wakeFailed?.client===client||cachedHead===client||watchFailure?.client===client||!peerLatest)return 'retry';
 if(noticeEditing())return 'editing';
 if(peerLatest.orderId!==id)return 'other';
 if(!peerViewing||entryOrderId()){
  followCurrentEntry();peerViewing=true;peerBase=null;order=null;peerReceive(peerLatest,true);
 }
 if(peerLatest.stage==='draft')return 'draft';
 if(peerLatest.stage!=='finalized')return 'retry';
 // A later synchronous notification can arrive while the finalized detail is
 // still loading. Do not show the old quantities as the notification target.
 while(valid()&&peerLatest?.orderId===id&&currentDetail()){
  await noticeDetailFlight.task;
 }
 if(valid()&&peerLatest&&!wakeGate()&&!exportOffline()){
  if(peerLatest.orderId!==id)return 'other';
  if(peerLatest.stage==='draft')return 'draft';
 }
 if(!valid()||peerLatest?.orderId!==id||!peerViewing||order?.id!==id||order.orderStage!=='finalized'||
    order.mutationId!==peerLatest.mutationId||detailNeedsRetry()||wakeGate())return 'retry';
 if(noticeEditing())return 'editing';
 // Read-only panels cover the whole page on a phone. Close them only when
 // the verified order is ready and the operator has no unfinished input.
 for(const selector of ['#ccx-order-stats','.ccx-trace']){
  const panel=document.querySelector(selector);
  if(panel?.open)panel.close();
 }
 screen='order';yellowOnly=false;query='';moduleScroll.order=0;
 if(!categories84().some(([cat])=>cat===orderCat))orderCat=scopeOf()?.[0]||'kr';
 render();window.scrollTo?.(0,0);
 noticeCleanupSignal('enter');
 return order.mutationId!==mutation?'updated':amended?'amendment':'current';
}
function openNotifiedCurrent(tag){
 const [id,mutation]=tag.split('/');
 if(!shopLive()||!peerViewing||peerLatest?.orderId!==id||peerLatest.mutationId!==mutation||peerLatest.stage!=='finalized'||noticeEditing())return false;
 if(screen!=='order'){
  moduleScroll[screen]=window.scrollY;screen='order';render();
  requestAnimationFrame(()=>{if(screen==='order')window.scrollTo(0,moduleScroll.order||0);});
 }
 if(!wakeRead){wakeNeeded=true;recheckOnReturn();}
 return true;
}
async function readNotifiedRevision(tag){
 const [id,mutation]=tag.split('/'), epoch=sessionEpoch;
 const amended=mutation.startsWith('amend-'), revisionId=amended?mutation.slice(6):mutation;
 const data=await api.readRevision(id,revisionId);
 if(epoch!==sessionEpoch)throw Error('账号已切换');
 if(data.id!==id||data.mutationId!==revisionId||data.orderStage!=='finalized'||!completeSupplierDetail(data))throw Error('这次定稿记录不完整，请重新核对。');
 if(Time.millis(data.updatedAt)&&threadNow()>=Time.millis(data.updatedAt)+8*3600000)throw Error('这条订货群消息已过期');
 const products=JSON.parse(data.snapshot).catalog;
 if(amended){
  const previous=await api.previousRevision(id,data.revision);
  if(epoch!==sessionEpoch)throw Error('账号已切换');
  if(!Number.isSafeInteger(data.revision)||data.revision<2||previous?.orderStage!=='finalized'||
     previous.revision!==data.revision-1||(previous.id&&previous.id!==id)||!completeSupplierDetail(previous)||
     products.some(p=>!Object.hasOwn(previous.quantities,p.id)))throw Error('无法核对这次改单，请重新读取。');
  const names=new Map(products.map(p=>[p.id,[Flow.largeName(p),Entry.labels.small(p)].filter(Boolean).join(' · ')]));
  const lines=C.changes(products,previous.quantities,data.quantities,data.units,previous.units)
   .map(change=>{
    if(!change.before&&!change.after)return names.get(change.id)+'　单位 '+(change.beforeUnit||'未选')+' → '+(change.unit||'未选')+'（不订）';
    const before=change.before?C.textQuantity(change.before)+change.beforeUnit:'不订';
    const after=change.after?C.textQuantity(change.after)+change.unit:'不订';
    return names.get(change.id)+'　'+before+' → '+after;
   });
  // A notification points to one exact change. A different mutation alone
  // is not proof that our cached head is newer than this notice.
  const older=order?.id===id&&order.revision>data.revision||peerLatest?.orderId&&peerLatest.orderId!==id;
  const title=older?'历史改单':'改单记录';
  return [data.date+' · '+title+'（只读） · '+Time.update(data),
   '第 '+previous.revision+' 版 → 第 '+data.revision+' 版 · '+(data.updatedByName?data.updatedByName+'提交':'提交人未记录')+' · 共 '+lines.length+' 项','',...lines].join('\n');
 }
 const rows=products.filter(p=>data.quantities[p.id]>0).map(p=>C.displayName(p)+' '+C.textQuantity(data.quantities[p.id])+data.units[p.id]);
 const label=peerLatest?.orderId===id&&peerLatest?.mutationId===mutation?'定稿记录':'历史定稿记录';
 return [data.date+' · '+label+'（只读） · '+Time.update(data),[data.updatedByName,'第 '+data.revision+' 版'].filter(Boolean).join(' · '),'',...(rows.length?rows:['本单未订商品'])].join('\n');
}
async function openSharedSession(authEpoch){
      // Private cloud backups are read only on explicit request from History.
      if(authEpoch!==sessionEpoch)return;
      if(PRODUCTION){shopEpoch=authEpoch;followCurrentEntry();}
      peerApi=sharedCountStore(db,user.uid,member.name,Core(),source,MODE.test,approvalRequired?approveCount:null,reviewNow);
      await startSharedReader(authEpoch);
}
async function startSharedReader(authEpoch,retry=false){
      const requested=PRODUCTION?null:entryOrderId(),tab=tryLeave.serial;
      const [started]=await Promise.all([peerStart(retry),shopLive()?syncShopClock(true):Promise.resolve()]);
      if(authEpoch!==sessionEpoch||started===false)return;
      if(PRODUCTION&&tab===tryLeave.serial&&screen!=='more'&&new URLSearchParams(location.search).get('view')==='order'&&peerLatest?.stage==='finalized'&&!cloudConflict)screen='order';
      if(requested&&requested!==peerLatest?.orderId)await openOrder(requested);
      const resumeTab=updater?.takeView();
      if(resumeTab&&tab===tryLeave.serial&&!cloudConflict&&!window.ccxNoticeNavigation?.hasPending?.()&&
         (resumeTab==='more'||resumeTab==='count'||resumeTab==='order'&&peerLatest?.stage==='finalized')){
       screen=resumeTab;if(screen==='more')loadList();
      }
      render();
      if(authEpoch===sessionEpoch){
       // A foreground return during sign-in had no client to verify yet.
       if(shopLive()&&wakeNeeded&&!wakeRead&&document.visibilityState==='visible')recheckOnReturn();
       noticeCleanupSignal('enter');
      }
      if(PRODUCTION&&authEpoch===sessionEpoch)window.ccxNoticeNavigation?.ready({latest:visitLatestNotice,thread:openNoticeThread,editing:noticeEditing,openCurrent:openNotifiedCurrent,read:readNotifiedRevision});
}
// Bound the actual read, not just its animation. A delayed reply after a
// timeout cannot restore an old order, start a count, or override a later retry.
async function readWithLimit(promise,ms){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('读取超时，请重新核对')),ms);
 })]);}finally{clearTimeout(timer);}
}
async function peerStart(retry=false){
 const epoch=sessionEpoch,client=peerApi;peerViewing=true;
 const opening=firstRead={client,epoch};
 opening.panel=beginReturnPanel(client,true);
 if(shopLive())render();
 let record;
 try{
  const read=client.read();
  record=shopLive()?await readWithLimit(read,16000):await read;
  if(retry&&!record)throw Error('暂未读到当前共同单');
 }catch(error){
  if(firstRead!==opening||epoch!==sessionEpoch||client!==peerApi)return false;
  if(!shopLive()||!retry&&error.code==='unavailable'&&exportOffline()&&openLocalOnly(user)){
   firstRead=null;if(opening.panel===returnPanel)endReturnPanel();
   if(!shopLive())throw error;
   return false;
  }
  opening.failed=true;wakeFailed=opening;wakeNeeded=true;
  if(opening.panel&&opening.panel===returnPanel)opening.panel.opening=false;
  updateReturnPanel();render();return false;
 }
 if(firstRead!==opening||epoch!==sessionEpoch||client!==peerApi)return false;
 firstRead=null;
 if(opening.panel&&opening.panel===returnPanel){opening.panel.opening=false;Promise.resolve().then(updateReturnPanel);}
 peerSubscribe(epoch);
 if(record){
  if(shopLive()&&record.stage==='finalized'&&!window.ccxNoticeNavigation?.hasPending?.())threadLaunch=record.orderId;
  if(peerSavedBase?.localId===record.localId&&draft?.id===record.localId){peerBase=peerSavedBase;peerSavedBase=null;}
  else if(draft&&Backup.meaningful(draft)&&!(peerSavedBase?.localId===draft.id&&JSON.stringify(draft.catalog)===JSON.stringify(peerSavedBase.draft?.catalog)&&Shared.signature(draft)===Shared.signature(peerSavedBase.draft))){peerKeepLocal();if(draft.status==='draft'&&Shared.signature(draft)!==Shared.signature(record.draft)){peerLatest=record;cloudConflict=true;peerConflict='本机另有一份未提交盘货，继续时会保留副本并打开共同盘货';paintBackupStatus();return;}}
  peerReceive(record,true);
 }else{
  peerKeepLocal();
  const candidate=draft?.status==='draft'?C.clone(draft):Core().create(source,today(),uid());
  candidate.seen=candidate.seen||{};candidate.ackWrong=candidate.ackWrong||{};
  const started=await peerApi.start(candidate);if(epoch!==sessionEpoch)return;peerReceive(started);
 }

}
async function peerSave(){
 if(!peerApi||!peerViewing||!peerBase||peerBase.stage!=='draft'||cloudConflict||localSaveFailed||localConflict||localBlocked)return;
 if(peerFlight)return peerFlight;
 if(!peerDirty()){if(peerLatest&&peerLatest.revision>peerBase.revision){peerReceive(peerLatest,true);return;}cloudPending=false;cloudPhase='saved';paintBackupStatus();return;}
 const epoch=sessionEpoch,base=peerBase,sent=C.clone(draft);cloudPhase='saving';paintBackupStatus();
 const task=(async()=>{
  try{
   const latest=timedHead(await peerApi.save(base,sent));if(epoch!==sessionEpoch)return;
   if(latest.stage!=='draft'||latest.localId!==base.localId)throw Shared.failure('保存期间盘货已定稿或已更换，请保留本机内容并核对');
   const later=C.clone(draft),focusedChoice=openDraftChoice();
   if(!peerLatest||peerLatest.revision<=latest.revision){peerLatest=latest;showHeadTime(latest);traceRefresh?.(latest);}
   try{
    const merged=Shared.merge(sent,later,latest.draft);
    reconcileDraftScope(merged);
    draft=merged;
   }
   catch(e){
    // 'sent' was accepted. Use it as the merge ancestor for unsent
    // keystrokes so a second digit never conflicts with our own first one.
    if(e.code==='shared/conflict'&&sent.scope){
     peerBase={...base,draft:sent,body:JSON.stringify(sent)};
     saveLocalEnvelope();
    }
    throw e;
   }
   peerBase=latest;rebaseOpenChoice(focusedChoice,latest);
   cloudPending=peerDirty();cloudPhase=cloudPending?'waiting':'saved';cloudAt=Time.millis(latest.updatedAt)||Date.now();retryDelay=5000;persistPeerHead(latest);
   // A save response can merge newer values even when watch delivered first.
   // The equal-revision watch is then ignored, so refresh the visible draft here.
   // Keep a native text editor intact; leaving it already renders the merged draft.
   if(peerViewing&&!order&&Shared.signature(later)!==Shared.signature(draft)){
    if(textMode)refreshDraftProgress();else if(keypad){paintRows();refreshDraftProgress();}else render();
   }
  }catch(e){
   if(epoch!==sessionEpoch)return;
   if(e.code==='shared/conflict'){
    peerConflict=e.message;cloudConflict=true;cloudPending=true;
    // A rejected transaction may beat the subscription. Recover the
    // competing head once, never re-submit without the merge check.
    if(sent.scope&&peerApi.read&&!(peerLatest?.revision>base.revision)){
     try{
      const fresh=await peerApi.read();
      if(epoch===sessionEpoch&&fresh&&fresh.revision>base.revision)peerReceive(fresh);
     }catch{} // keep the local backup and manual retry available
    }
   }else if(e.code!=='local/save')retryCloud();
  }finally{
   if(epoch===sessionEpoch){
    peerFlight=null;paintBackupStatus();
    if(peerLatest&&peerLatest.revision>peerBase?.revision&&(!cloudConflict||sent.scope))peerReceive(peerLatest);
    // A failed request already owns the retry timer. Only edits still
    // pending after a successful save need the normal typing delay.
    if(cloudPending&&!cloudConflict&&!localSaveFailed&&cloudPhase==='waiting')scheduleCloud();
    clearChoiceReview();
   }
  }
 })();peerFlight=task;return task;
}
async function peerFinalize(){
 if(!peerApi||!peerBase||!peerViewing)throw Error('请先打开当前盘货');
 const blocked=finalizeBlock();if(blocked)throw Error(blocked);
 if(peerBase.stage!=='draft')throw Error('这份盘货已定稿');
 if(readPlain()===false||commitOrderEdit()===false)return;
 if(screen==='count'&&!order&&!finishTyping())return;
 const epoch=sessionEpoch,client=peerApi;
 const sessionChanged=()=>epoch!==sessionEpoch||client!==peerApi;
 const beforeSave=Shared.signature(draft);
 await peerSave();if(sessionChanged())return;
 if(peerFlight)await peerFlight;
 if(sessionChanged())return;
 if(peerApi?.amend&&Shared.signature(draft)!==beforeSave){render();throw Error('盘货内容已更新，请核对后再确认整单');}
 if(peerDirty()||cloudConflict||cloudPending)throw Error('请先完成云端保存并解决冲突，再定稿');
 if(!allSeen()){const gap=firstGap();screen='count';viewCat=Flow.catOf(draft.catalog[gap]);query='';openCount(gap,'stock');throw Error('还有没盘的或待定的商品');}
 const reviewed=C.clone(draft);Flow.parkTextStocks(reviewed,Core());
 for(const p of reviewed.catalog){if(!Core().inScope(reviewed,p))continue;const r=reviewed.items[p.id];Core().finish(reviewed,p.id,r.decision!=='order');}
 reviewed.status='reviewed';reviewed.reviewedAt=new Date().toISOString();
 C.submission(reviewed,Core(),source);
 if(!peerApi?.amend&&!await ask('确认整单','确认定稿','确认这份盘货已核对完成？定稿后即可复制、分享订货文字。'))return;
 if(shopLive()&&api?.references){
  loadReferences();
  const state=baseline;
  if(state?.ready)await state.ready;
  if(sessionChanged()||baseline!==state||Shared.signature(draft)!==beforeSave)throw Error('盘货内容已更新，请重新核对');
  const rows=risks();
  if(rows.length&&!await checkNumbers(rows,'核对后定稿'))return;
  if(state?.failed&&!await ask('历史参考暂不可用','已人工核对，继续定稿','本次无法自动比较历史数量，请手动核对订货数量。'))return;
  if(sessionChanged()||peerDirty()||cloudConflict||Shared.signature(draft)!==beforeSave||peerBase?.stage!=='draft')throw Error('盘货内容有变化，请重新核对');
 }
 const afterSave=finalizeBlock();if(afterSave)throw Error(afterSave);
 busy=true;
 const visual=cloudWait?.begin('b'),target=peerBase.orderId;
 try{
  let result;
  try{result=await client.finalize(peerBase,reviewed,shopCommitCheck(reviewed.date));}
  catch(error){
   if(sessionChanged())return;
   if(!shopLive()||!client.read)throw error;
   // An interrupted reply is not proof that the transaction failed. Read
   // the authoritative head before allowing another attempt. Never push
   // from this read, which may even refer to another operator's final.
   visual?.stop();wakeNeeded=true;
   if(!exportOffline())await recheckOnReturn();
   if(sessionChanged())return;
   if(!exportOffline()&&!wakeGate()&&peerLatest?.orderId===target&&peerLatest.stage==='finalized'){
    toast('云端已有定稿，请核对最新订单');return;
   }
   throw error;
  }
  if(sessionChanged())return;
  window.ccxPhone?.finalized?.(result.orderId,result.mutationId);
  peerReceive(result);screen='order';showSubmittedDetail();
  toast('已定稿 · '+readableDay(reviewed.date)+' · '+Time.show(timedHead(result)?.updatedAt||reviewed.reviewedAt,reviewed.date));
 }finally{visual?.stop();busy=false;render();}
}
async function peerOpenCurrent(){
 if(!peerApi)throw Error('共享盘货尚未连接，请稍后重试');
 if(amendLocked())throw Error('请先在订单页保存或放弃本机修改');
 const epoch=sessionEpoch;
 if(readPlain()===false||commitOrderEdit()===false)return;
 if(dirtyCount()||peerDirty()&&cloudConflict)throw Error('请先保存或下载当前修改备份');
 await peerSave();if(peerDirty()||cloudConflict)throw Error('请先保存当前盘货修改');
 const token=peerLocalToken(),client=peerApi,read=await readWithLimit(client.read(),16000);
 if(epoch!==sessionEpoch||client!==peerApi)return;
 if(amendLocked())throw Error('请先在订单页处理本机修改');
 if(token!==peerLocalToken())throw Error('读取期间内容发生变化，已保留当前输入，请重新打开');
 if(!read)throw Error('尚未读取当前共同单');
 // A watch can advance while the user is leaving history. Pick the newer head
 // before clearing the previous view, or peerReceive will reject the old read.
 const record=peerLatest?.revision>read.revision?peerLatest:read;
 followCurrentEntry();peerViewing=true;peerBase=null;order=null;peerReceive(record);screen=record.stage==='finalized'?'order':'count';query='';render();
 noticeCleanupSignal('enter');
}
async function peerUseRemote(){

 const epoch=sessionEpoch,token=peerLocalToken(),offered=peerLatest?.localId;peerKeepLocal();
 const record=await peerApi.read();if(!record)throw Error('未读到共同盘货，已保留本机副本');if(epoch!==sessionEpoch)return;if(token!==peerLocalToken())throw Error('读取期间本机输入发生变化，已保留当前输入，请重新核对');if(offered&&record.localId!==offered||peerLatest?.revision>record.revision){if(!peerLatest||record.revision>=peerLatest.revision)peerLatest=record;paintBackupStatus();throw Error('盘货已变化，本机副本已保留，请核对日期后重新打开');}
 // The side copy now owns the previous input. Close the old editor
 // before switching to the selected server version.
 entered=editId=editRaw=null;
 keypad=textMode=false;clearKeySelection();heldPrev={};
 followCurrentEntry();peerBase=null;peerSavedBase=null;cloudConflict=false;peerConflict='';peerViewing=true;peerReceive(record);
}
function orderKey(){return user?.uid&&order?KEY+':order-edit:'+user.uid+':'+order.id:null;}
function editorRecord(){return editId&&editRaw!==null&&unfinishedOrderInput()?{id:editId,field:editField,raw:String(editRaw)}:null;}
function orderLocalWrite(){
 const key=orderKey();if(!key||sample||!orderBase)return;
 try{
  if(key!==orderLocalKey||localStorage.getItem(key)!==orderLocalRaw)throw Error('另一页面的未保存修改不同，请先下载备份核对');
  const raw=dirtyCount()||editorRecord()?JSON.stringify(Auto.record(orderBase,order,editorRecord())):'';
  localStorage.setItem(key,raw);orderLocalRaw=raw;orderLocalFailed=false;
 }catch(e){orderLocalFailed=true;orderAutoBlocked=true;orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:'failed',message:'本机备份失败，尚未自动上传；请保留页面并下载当前订单备份。'};}
}
function orderEdited(){
 if(!order||sample||!api||!member)return;
 if(orderLocalFailed)return;
 const sig=Auto.values(order)+'|'+JSON.stringify(editorRecord());
 if(sig===orderObserved)return;
 orderObserved=sig;clearTimeout(orderTimer);orderLocalWrite();
 if(orderAutoBlocked||order.orderStage==='finalized')return;
 if(dirtyCount()||editorRecord()){
  orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:'waiting',message:'修改未保存 · 停止输入后自动保存'};
  orderTimer=setTimeout(()=>flushOrder(),1500);
 }
}
function unfinishedOrderInput(){
 if(!editId)return false;
 const raw=String(editRaw??'').trim(),value=String(orderValue(editId,editField)).trim();
 if(raw==='.'||/\.$/.test(raw))return true;
 if(raw===value)return false;
 // Quantities are canonicalized (1.0 -> 1); the visible valid input is still complete.
 return !(editField==='qty'&&Flow.isNumericQty(raw)&&C.quantity(raw)===(order?.quantities[editId]??-1));
}
async function flushOrder(){
 if(!order||sample||!api||!member||orderAutoBlocked||orderStageWriting||order.orderStage==='finalized')return;
 if(orderFlight)return orderFlight;
 if(unfinishedOrderInput()){orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:'waiting',message:'输入还没完成，尚未上传；完成数字后会自动保存'};return;}
 if(!dirtyCount())return;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:'failed',message:'当前断网 · 修改已留在本机，联网后自动重试'};render();return;}
 try{await saveOrder(true);orderRetry=5000;}
 catch(e){
  if(!order||orderAutoBlocked)return;
  if(['permission-denied','unauthenticated','invalid-argument'].includes(e.code)){orderAutoBlocked=true;return;}
  clearTimeout(orderTimer);orderTimer=setTimeout(()=>flushOrder(),orderRetry);orderRetry=Math.min(orderRetry*2,60000);
 }
}
function beginOrderSession(data){
 loadAmendment(data);reconcileAmendment(data);
 clearKeySelection();
 clearTimeout(orderTimer);orderBase=C.clone(data);orderAutoBlocked=false;orderLocalFailed=false;orderMutation=null;orderRetry=5000;
 orderLocalKey=orderKey();
 try{orderLocalRaw=orderLocalKey?localStorage.getItem(orderLocalKey):null;}catch(e){orderLocalFailed=true;orderAutoBlocked=true;orderSaveNotice={id:data.id,epoch:sessionEpoch,phase:'failed',message:'本机备份暂时无法读取，自动保存已暂停，请保留页面并下载备份。'};return;}
 orderObserved=Auto.values(order)+'|null';
 if(!orderLocalRaw)return;
 try{
  const r=Auto.validate(JSON.parse(orderLocalRaw),data,C),choice=Auto.choice(r,data);
  if(choice==='saved'){localStorage.setItem(orderLocalKey,'');orderLocalRaw='';return;}
  orderBase=r.base;order=r.base;rememberStocks();baseQty={...r.base.quantities};baseUnits={...r.base.units};
  order=r.working;const restored=C.inventorySnapshot(order);stocks=Object.fromEntries(restored.catalog.map(p=>[p.id,restored.stockText?.[p.id]??restored.items[p.id]?.stock??'']));
  if(r.editor){editId=r.editor.id;editField=r.editor.field;editRaw=r.editor.raw;keypad=true;}
  orderDirty=dirtyCount()>0;orderObserved='';
  if(choice==='conflict'){orderAutoBlocked=true;orderSaveNotice={id:order.id,epoch:sessionEpoch,phase:'conflict',message:'本机有未上传修改，但云端已更新或定稿。已暂停自动保存，请下载备份后查看云端新版。'};}
  else{orderEdited();toast('已找回上次未上传的修改');}
 }catch(e){orderAutoBlocked=true;orderLocalFailed=true;orderSaveNotice={id:data.id,epoch:sessionEpoch,phase:'failed',message:e.message||'本机待保存记录暂时无法读取，已保留'};}
}
async function useCloudOrder(){
 if(orderFlight||orderStageWriting)throw Error('正在保存，请稍后');
 if(!await ask('重新读取订单','备份并读取','先下载当前订单备份。接下来显示云端版本，本机修改仍留有恢复副本，不会覆盖云端。继续吗？'))return;
 const current=order,epoch=sessionEpoch,signature=Auto.values(order)+'|'+JSON.stringify(editorRecord());
 const data=await api.read(order.id);if(epoch!==sessionEpoch||order!==current)return;
 if(signature!==Auto.values(order)+'|'+JSON.stringify(editorRecord()))throw Error('读取期间你又修改了内容，已保留当前输入，请重新核对');
 if(orderLocalKey){
  // Preserve this tab's actual edits as well as any other tab's journal before switching.
  localStorage.setItem(orderLocalKey+':recovery:'+Date.now(),JSON.stringify(Auto.record(orderBase||current,current,editorRecord())));
  const existing=localStorage.getItem(orderLocalKey);
  if(existing&&existing!==orderLocalRaw)throw Error('另一页面也有修改，已保存当前恢复副本，请先核对另一页面');
  if(existing)localStorage.setItem(orderLocalKey+':recovery-journal:'+Date.now(),existing);
  localStorage.setItem(orderLocalKey,'');
 }
 if(peerEnabled)peerViewing=peerLatest?.orderId===data.id;
 acceptOrder(data);render();
 try{const versions=await api.history(data.id,data.orderStage==='finalized'?data.revision:undefined);if(epoch===sessionEpoch&&order?.id===data.id){history=versions;render();}}catch(e){toast('修改记录没读到');}
}

function helpHtml(label,text){return `<details class="action-help"><summary aria-label="${E(label)}的说明">ⓘ</summary><p>${E(text)}</p></details>`;}
function toolButton(label,act,help,attrs=""){return `<div class="latest-action"><button class="ghost" type="button" data-act="${act}" ${attrs}>${E(label)}</button>${help?helpHtml(label,help):""}</div>`;}
function toolSection(id,title,content){return `<details class="card" data-more-section="${id}" ${moreSections[id]?"open":""}><summary>${title}</summary>${content}</details>`;}

const testOrders=records=>Entry.orders(records,MODE.test);
function fixedEntryUrl(){const url=new URL(location.href);url.searchParams.delete('order');url.searchParams.delete('sample');return url.href;}
// A list is a snapshot in submission order. Reuse the matching live detail
// without reordering it or treating the shared draft counter as an order version.
function lookupRecord(row){
 if(!shopLive()||!row||row.id!==peerLatest?.orderId)return row;
 if(peerLatest.stage==='draft')return row.orderStage==='finalized'?null:row;
 if(row.mutationId&&row.mutationId===peerLatest.mutationId)return row;
 if(order?.id===row.id&&order.orderStage==='finalized'&&order.mutationId&&
    order.mutationId===peerLatest.mutationId&&order.revision>row.revision)return order;
 return null;
}
function lookupLabel(row){
 const current=lookupRecord(row);
 return current?Orders.listHtml(current):row.date+' · 订单已更新，点开核对';
}
function latestText(){
 if(!latestOrder&&latestMessage.includes('暂无'))return '暂无正式订单';
 if(!latestOrder&&latestMessage.startsWith('还没有提交的'))return '暂无订单';
 const current=lookupRecord(latestOrder);
 if(latestOrder&&!current)return '最近提交的订单 · '+latestOrder.date+' · 订单已更新，点开核对';
 return Orders.heading(current,order);
}
function entryHtml(){
 if(!peerEnabled||!user||!member||sample)return '';
 const head=peerLatest;
 const info=head?E(readableDay(head.date||head.draft?.date))+(head.stage==='draft'?' · 草稿':' · 已定稿')+' · '+headTimeHtml(head):'尚未读取';
 return `<div class="count-overview"><h2>当前共同盘货</h2><span class="muted">${info}</span></div>`;
}
function lookupHtml(){
 if(!api||sample)return '<p class="muted">'+(sample?'样例不查询云端订单。':'登录后可按日期查看已提交订单。')+'</p>';
 return member?legacyEntryHtml():'';
}
function legacyEntryHtml(){
 return `<div data-order-entry><strong data-latest-title>${E(latestText())}</strong><p class="muted" data-latest-note>${E(latestMessage)}</p><details><summary>最新订单、日期查找与固定入口</summary><div class="latest-action"><button class="ghost" data-act="latest-order">查看最新订单</button><details class="action-help"><summary aria-label="查看最新订单的说明">ⓘ</summary><p>打开最近提交的订单，并进入“订单”页面。若当前有未保存的修改，会先提醒保存。早于 2026 年 12 月 13 日的记录请按日期查找。</p></details></div><button class="ghost" data-act="fixed-link">复制固定入口</button><label>订单日期<input id="orderDate" type="date" value="${E(directoryDate)}"></label><div class="pair"><button class="ghost" data-act="find-date">查找</button><button class="ghost" data-act="all-orders">${shopLive()?'查看正式订单':'查看全部日期'}</button></div><div data-order-list>${directoryHtml()}</div></details></div>`;
}
function directoryHtml(){return `<p class="muted">${E(directoryMessage)}</p>`+directoryRecords.map(d=>`<button class="ghost" style="width:100%;margin-top:8px" data-act="open-cloud" data-id="${E(d.id)}">${E(lookupLabel(d))}</button>`).join('')+(directoryMore?'<button class="ghost" data-act="older-orders">加载更早订单</button>':'');}
function paintEntry(){document.querySelectorAll('[data-latest-title]').forEach(el=>{el.textContent=latestText();});document.querySelectorAll('[data-latest-note]').forEach(el=>{el.textContent=latestMessage;});}
function paintDirectory(){document.querySelectorAll('[data-order-list]').forEach(el=>{el.innerHTML=directoryHtml();});}
async function checkLatest(){
 if(!api||sample)return null;const request=++latestRequest,epoch=sessionEpoch,client=api;
 latestOrder=null;latestMessage='正在检查…';paintEntry();
 try{let cursor=null,found=null;do{const page=await client.listPage(cursor);if(request!==latestRequest||epoch!==sessionEpoch)return null;found=testOrders(page.records).find(r=>!shopLive()||Orders.period.official(r.date))||null;if(found||!page.hasMore)break;cursor=page.cursor;}while(cursor);
  if(request!==latestRequest||epoch!==sessionEpoch)return null;
  latestOrder=found;latestMessage=found?'按首次提交时间排列，后续改单不改变顺序。':shopLive()?'12 月 13 日起暂无新订单，旧单可按日期查阅。':`还没有提交的${MODE.test?'测试':''}订单。`;paintEntry();return found;
 }catch(e){if(request===latestRequest&&epoch===sessionEpoch){latestMessage='检查失败。'+Entry.sheet.message(e);paintEntry();}return null;}
}
async function findOrders(date='',append=false){
 if(!api||sample)return;const request=++directoryRequest,epoch=sessionEpoch,client=api;
 if(!append){directoryDate=date;directoryRecords=[];directoryCursor=null;directoryMore=false;}
 directoryMessage='正在读取…';paintDirectory();
 try{const result=date?{records:await client.onDate(date),cursor:null,hasMore:false}:await client.listPage(append?directoryCursor:null);
  if(request!==directoryRequest||epoch!==sessionEpoch)return;
  directoryRecords=[...new Map([...directoryRecords,...testOrders(result.records).filter(r=>date||!shopLive()||Orders.period.official(r.date))].map(d=>[d.id,d])).values()];directoryCursor=result.cursor;directoryMore=result.hasMore;
  directoryMessage=directoryRecords.length?`${date||(shopLive()?'正式订单':'全部日期')} · 已列出 ${directoryRecords.length} 份`:(directoryMore?'本页没有本入口的订单，可继续加载更早订单。':'这个日期范围没有已提交订单。');paintDirectory();
 }catch(e){if(request===directoryRequest&&epoch===sessionEpoch){directoryMessage='读取失败。'+Entry.sheet.message(e);paintDirectory();}}
}

function toast(text){const t=document.getElementById('toast');t.textContent=text;t.style.display='block';clearTimeout(toast._t);toast._t=setTimeout(()=>{t.style.display='none';},text==='已复制'?1250:2200);}
function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());}
function uid(){return 'count-'+(crypto.randomUUID?crypto.randomUUID():Date.now());}
function isOwner(){if(demoRole)return demoRole==='owner';if(member)return member.role==='owner';return true;}
function canCount(){return peerEnabled?(sample?!!demoRole:!!member&&['owner','editor'].includes(member.role)):isOwner();}
function aliasesOf(p){return aliasById.get(p.id)||[];}
let setup84=null,onlyMissing=false;
function scopeOf(){return order?currentProgressRecord()?.scope:draft?.scope;}
function defaults84(date){const day=new Date(date+'T12:00:00Z').getUTCDay();return day===0?CATS.map(c=>c[0]):[1,3,5].includes(day)?['kr']:[];}
function categories84(){const scope=scopeOf();return scope?CATS.filter(c=>scope.includes(c[0])):CATS;}
function searchScope(){
 if(!scopeOf())return '全部分类';
 return '本单范围 · '+categories84().map(c=>c[1]).join('、');
}
function openingBounds(today){
 // Calendar-day arithmetic (date-only UTC), independent of the handset zone.
 const shift=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const prior=shift(-1);
 return {min:verifiedDay(overnightGrace)===prior&&Orders.period.official(prior)?prior:today,max:shift(7)};
}
function openingDateBlock(date,day){
 if(!Orders.period.day(date))return '请填写有效的盘货日期';
 if(!shopLive())return '';
 if(verifiedDay()!==day)return '韩国日期已变化或暂时无法核对，请重新打开新建盘货';
 const {min,max}=openingBounds(day);
 if(date>max)return '最多提前 7 天开单，最晚可选 '+readableDay(max);
 if(!Orders.period.official(date)||date<min)return '此营业日已经结束，请核对盘货日期。原单未变。';
 return '';
}
function setupHtml84(){
 const f=setup84;if(!f)return '';
 const n=source.products.filter(p=>f.scope.includes(Flow.catOf(p))).length;
 const bounds=!f.adjust&&shopLive()&&f.today?openingBounds(f.today):null;
 const limits=bounds?' min="'+bounds.min+'" max="'+bounds.max+'"':'';
 const block=bounds?openingDateBlock(f.date,f.today):'';
 const hint=block||(bounds&&f.date>f.today?'提前开单后，原单立即不能复制或分享。新单到所选日期才能定稿。':'');
 return '<section class="card more-setup"><h2>'+ (f.adjust?'调整本单范围':'新建盘货')+'</h2>'+
  '<label>盘货日期<input id="scope-date" type="date" value="'+E(f.date)+'" '+(f.adjust?'disabled':limits)+'></label>'+
  (hint?'<p role="status">'+E(hint)+'</p>':'')+
  '<fieldset><legend>本次盘哪些货？</legend>'+CATS.map(([v,,name])=>'<label><input type="checkbox" data-scope-cat="'+v+'" '+(f.scope.includes(v)?'checked':'')+'> '+name+'</label>').join('')+'</fieldset>'+
  '<button data-act="scope-start" class="primary" '+(!n||block||!f.date?'disabled':'')+'>'+(f.adjust?'保存范围':'开始盘货')+' · '+n+' 项</button><button class="ghost" data-act="scope-cancel">取消</button></section>';
}
document.body.addEventListener('change',e=>{
 if(!setup84||busy)return;
 if(e.target.id==='scope-date'&&!setup84.adjust){
  interactionFeedback.play(e);setup84.date=e.target.value;
  if(!setup84.manual)setup84.scope=defaults84(setup84.date);
  render();
 }else if(e.target.dataset.scopeCat){
  interactionFeedback.play(e);setup84.manual=true;
  setup84.scope=CATS.filter(c=>c[0]===e.target.dataset.scopeCat?e.target.checked:setup84.scope.includes(c[0])).map(c=>c[0]);render();
 }
});
function matchesScopeHead(f,head){
 return !!head&&head.stage==='draft'&&head.localId===f.id&&head.revision===f.revision&&
  head.orderId===f.orderId&&head.draft?.date===f.date&&JSON.stringify(head.draft.scope)===f.original;
}
function requireScopeForm(f){
 if(setup84!==f||sessionEpoch!==f.epoch||!user||!canCount()||!peerViewing||!peerApi||order||
    draft?.status!=='draft'||draft.id!==f.id||draft.date!==f.date||JSON.stringify(draft.scope)!==f.original||
    !matchesScopeHead(f,peerBase)||!matchesScopeHead(f,peerLatest)){
  if(setup84===f){setup84=null;render();}
  throw Error('当前盘货已变化，请重新打开范围选择');
 }
 if(peerFlight||peerRestoreFlight||cloudConflict||localSaveFailed||localBlocked||localConflict||peerDirty()||exportOffline())
  throw Error('请先联网并等待盘货同步完成，再调整范围');
}
async function saveScopeForm(f){
 requireScopeForm(f);
 const scope=[...f.scope],key=JSON.stringify(scope);
 if(key===f.original){setup84=null;render();return;}
 const removed=draft.catalog.filter(p=>draft.scope.includes(Flow.catOf(p))&&!scope.includes(Flow.catOf(p))&&
  (draft.items[p.id].decision!=='pending'||draft.items[p.id].quantity||draft.deferred?.[p.id]));
 if(removed.length&&!await ask('调整本单范围','移出并清除','移出范围将清除 '+removed.length+' 项本单决定，包括 '+removed.slice(0,3).map(p=>p.name).join('、')+'。确定？',true))return;
 requireScopeForm(f);
 if(key!==JSON.stringify(f.scope))throw Error('所选范围已变化，请重新核对');
 // Keep the displayed draft and local backup untouched until Firestore commits.
 const candidate=C.clone(draft),client=peerApi,base=peerBase;
 for(const p of removed){
  Core().edit(candidate,p.id,'decision','pending');
  if(candidate.seen)delete candidate.seen[p.id];
  if(candidate.deferred)delete candidate.deferred[p.id];
 }
 candidate.scope=scope;candidate.contentVersion++;candidate.savedAt=Date.now();
 f.saving=true;
 try{
  const result=await client.save(base,candidate);
  if(f.epoch!==sessionEpoch||client!==peerApi)return;
  if(setup84===f)setup84=null;
  if(!result||result.stage!=='draft'||result.localId!==f.id||JSON.stringify(result.draft?.scope)!==key)
   throw Error('未能核对范围保存结果，请重新读取当前盘货');
  // The watch may have delivered our own write, or a newer order, first.
  if(!peerLatest||result.revision>=peerLatest.revision)peerReceive(result,true);
  render();
  if(peerLatest?.revision===result.revision&&!cloudConflict)toast('范围已保存');
 }catch(err){
  if(f.epoch!==sessionEpoch||client!==peerApi)return;
  if(err.code==='shared/conflict'){
   if(setup84===f)setup84=null;
   try{const latest=await client.read();if(f.epoch===sessionEpoch&&client===peerApi)peerReceive(latest,true);}catch{}
  }
  if(f.epoch===sessionEpoch){render();throw Error('范围保存未确认，请重新核对当前盘货');}
 }finally{f.saving=false;}
}
function backupList84(){try{return Object.keys(localStorage).filter(k=>k.startsWith(KEY+':before-shared:')).sort().reverse().map(k=>'<button data-act="scope-backup" data-key="'+E(k)+'">下载保留副本 · '+E(Time.show(Number(k.split(':').pop())))+'</button>').join('');}catch{return '';}}
function fullCatalog(rows=rawCatalog()){return rows.map(p=>p.id==='kr:59'?{...p,name:'고추장(1kg)'}:p);}
function inCatalog(p){const scope=scopeOf();return !scope||scope.includes(Flow.catOf(p));}
function catalog(){return fullCatalog().filter(inCatalog);}
function rawCatalog(){if(order)return JSON.parse(order.snapshot).catalog;if(draft)return draft.catalog;return source.products.map(p=>({id:p.id,name:p.name,alias:p.alias||'',cat:p.cat,category:p.category,hasStock:!!p.hasStock,unit:p.unit||'',referenceStock:p.stock,referenceOrder:p.order}));}
function searchMatches(text=query,local=false){
 // Parse names against the whole snapshot so an excluded product cannot
 // turn into several unrelated matches when its category is deselected.
 const key=local?draft.catalog:order?order.snapshot:(draft?draft.catalog:source.products);
 if(!searchIndex||searchCatalogKey!==key||searchAliasKey!==aliasById){
  searchIndex=S.createIndex(fullCatalog(local?draft.catalog:undefined),aliasesOf);searchCatalogKey=key;searchAliasKey=aliasById;searchQuery=null;
 }
 if(searchQuery!==text){searchResult=searchIndex.find(text);searchQuery=text;}
 return searchResult;
}
function matchesSearch(p){return inCatalog(p)&&(!query||searchMatches().has(p.id));}
function emptySearchMessage(){return query&&scopeOf()&&searchMatches().size?'匹配的商品不在本单范围。':'没有匹配的商品。';}
function product(id){return catalog().find(p=>p.id===id);}
function deferred(id){return !!(!order&&draft?.deferred?.[id]);}
function deferredBadge(id,showInCell=false){
 if(!deferred(id))return '';
 const hasValue=draft.scope&&draft.items[id]?.quantity;
 if(draft.scope&&showInCell&&!hasValue)return '';
 return '<span class="tag deferred-tag">待定'+(hasValue?' · 保留原值':'')+'</span>';
}
function checkedItem(d,id){return d?.scope?Shared.result.complete(d,id):Flow.progressSeen(d,id);}
function seen(id){return checkedItem(draft,id);}
function currentProgressRecord(){
 // An opened historical order can coexist with a different local draft. The
 // indicator belongs to the displayed record, never that unrelated draft.
 if(!order)return draft;
 if(progressSnapshotKey!==order.snapshot){progressSnapshot=JSON.parse(order.snapshot);progressSnapshotKey=order.snapshot;}
 return progressSnapshot;
}
function progressSeen(id,record=currentProgressRecord()){
 if(order&&record?.scope){
  const result=orderItemStatus(id);
  return result==='已订'||result==='不订';
 }
 return checkedItem(record,id);
}
function paintProgress(){
 // Native text editors keep their node, caret, composition and scroll while
 // local saves or peer updates repaint only these small status decorations.
 const dots=document.querySelectorAll('.dot[data-progress-id]');
 if(!dots.length)return;
 const record=currentProgressRecord();
 dots.forEach(dot=>{
  const done=progressSeen(dot.dataset.progressId,record);
  const label=done?'已盘':'未盘';
  dot.dataset.progress=done?'seen':'unseen';
  dot.setAttribute('aria-label',label);
  const speaker=dot.closest('.spoken-name');
  if(speaker)speaker.setAttribute('aria-label','播报'+speaker.textContent+'，'+label);
  dot.closest('.line')?.classList.toggle('seen',done);
 });
}
function markSeen(id,resolve=false){if(draft){if(draft.deferred?.[id]){if(!resolve)return;delete draft.deferred[id];}draft.seen=draft.seen||{};draft.seen[id]=true;}}
function seenIn(cat){return (draft?draft.catalog:[]).filter(p=>Flow.catOf(p)===cat&&seen(p.id)).length;}
function allSeen(){return !!draft&&draft.catalog.every(p=>!Core().inScope(draft,p)||seen(p.id));}
function firstGap(){if(draft?.scope){for(let k=1;k<=draft.catalog.length;k++){const i=(pos+k)%draft.catalog.length,p=draft.catalog[i];if(Core().inScope(draft,p)&&!seen(p.id))return i;}return -1;}return draft?draft.catalog.findIndex(p=>Core().inScope(draft,p)&&!seen(p.id)):-1;}

function persistLocal(){
 if(!draft||sample)return;
 if(screen==='order'&&!order&&editId){const i=draft.catalog.findIndex(p=>p.id===editId);if(i>=0){pos=i;field=editField==='stock'?'stock':'qty';}}
 draft.savedAt=Date.now();
 localSerial++;cloudPending=true;
 if(!cloudWriting&&!cloudConflict)cloudPhase='waiting';
 saveLocalEnvelope();
 scheduleCloud();
}
function saveLocalEnvelope(){
 if(sample)return;
 try{
  if(localBlocked)throw Error('原草稿读取失败，已停止覆盖');
  if(localStorage.getItem(KEY)!==lastLocalRaw){localConflict=true;throw Error('另一页面已修改本机草稿，已停止覆盖');}
  const raw=JSON.stringify({draft,pos,field,savedAt:draft?.savedAt,backupUid,cloudBase,cloudAt,peerBase});
  localStorage.setItem(KEY,raw);lastLocalRaw=raw;localSaveFailed=false;
 }catch(e){localSaveFailed=true;paintBackupStatus();throw Object.assign(Error(localConflict?'另一页面已修改草稿，请先下载当前内容':'本机保存失败，请保留页面、下载备份并重试'),{code:'local/save'});}
 paintBackupStatus();
}
function persistPeerHead(record){
 // A valid server merge still needs rendering when local storage is full.
 // Keep the local retry available without creating a false cloud conflict.
 try{saveLocalEnvelope();}
 catch(e){if(e.code!=='local/save')throw e;toast(Entry.sheet.message(e));return;}
 checkpoint(record);
}
function loadLocal(){
 try{
  const raw=localStorage.getItem(KEY);
  lastLocalRaw=raw;
  if(!raw)return;
  const data=JSON.parse(raw);
  if(!Core().validate(data.draft,source))throw Error('草稿格式不匹配');
  peerSavedBase=data.peerBase||null;draft=data.draft;if(draft.status==='reviewed')screen='order';draft.seen=draft.seen||{};draft.ackWrong=draft.ackWrong||{};
  // Shared drafts are corrected only after their server/base pair is loaded;
  // otherwise a label-only difference can look like an unrelated local draft.
  if(!peerEnabled)StockRepair.applyBlank(draft);
  pos=Math.max(0,Math.min(data.pos||0,draft.catalog.length-1));
  field=data.field==='qty'?'qty':'stock';
  if(draft.catalog[pos]&&!draft.catalog[pos].hasStock)field='qty';
  viewCat=Flow.catOf(draft.catalog[pos])||'kr';
  backupUid=data.backupUid||null;cloudBase=data.cloudBase;cloudAt=data.cloudAt||null;cloudPending=true;
 }catch(e){localBlocked=true;localSaveFailed=true;}
}
function scheduleCloud(){clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>flushCloud(),1500);}
function draftRecord(){return draft?{schema:'ccx-draft-1',date:draft.date,localId:draft.id,pos,field,body:JSON.stringify({draft,savedAt:draft.savedAt})}:null;}
function backupMessage(){
 if(localBlocked)return '原草稿读取失败，已保留原内容，请先下载备份';
 if(localConflict)return '另一页面修改了草稿，已暂停覆盖，请先下载当前备份';
 if(localSaveFailed)return '本机保存失败！请保留页面、下载备份并重试';
 if(peerEnabled&&peerConflict)return '本机内容已保留 · '+peerConflict;
 if(peerEnabled&&!user)return '请登录账号，打开当前共同盘货';
 if(peerEnabled&&!peerApi)return '正在连接当前共同盘货';
 if(cloudConflict)return '本机已保存 · 两份草稿不同，云端备份已暂停';
 if(configFailed)return '本机已保存 · 云端配置加载失败，暂未备份云端；可继续盘货或下载备份';
 if(!user||!canCount())return '本机已保存 · 登录大伟账号后备份云端';
 if(typeof navigator!=='undefined'&&navigator.onLine===false)return '本机已保存 · 当前离线，联网后重试';
 if(cloudPhase==='reading')return '本机已保存 · 正在核对云端草稿';
 if(cloudPhase==='saving')return '本机已保存 · 正在备份云端';
 if(cloudPhase==='failed')return '本机已保存 · 云端备份失败，将重试';
 if(cloudPending||!cloudReady)return '本机已保存 · 等待备份云端';
 if(peerEnabled&&(!draft||peerBase?.localId!==draft.id||peerLatest?.localId!==draft.id||
    peerLatest.revision!==peerBase.revision||peerDirty()))return '本机已保存 · 尚未确认同步';
 const at=peerEnabled&&peerLatest&&draft?.id===peerLatest.localId?peerLatest.updatedAt:cloudAt;
 return '本机已保存 · 云端已备份'+(at?' '+Time.show(at,draft?.date):'');
}
function countSummary86(d,record){if(!d)return '尚未读取';const rows=d.catalog.filter(p=>Core().inScope(d,p));return (record?recordDate(record):draftDate(d))+' · '+rows.length+' 种 · 已盘 '+rows.filter(p=>checkedItem(d,p.id)).length+' 种';}
async function privateHistory86(){
 if(!user||member?.role!=='owner'||!db||sample)throw Error('只有负责人可读取自己的私人草稿');
 const epoch=sessionEpoch,uid=user.uid;
 const snap=await getDocFromServer(doc(db,MODE.draftCollection,uid));
 if(epoch!==sessionEpoch||user?.uid!==uid||member?.role!=='owner')return;
 if(!snap.exists())throw Error('没有保留的私人草稿');
 const body=Backup.body(snap.data());if(!body?.draft||!Core().validate(body.draft,source))throw Error('私人草稿格式无法核对，原记录已保留');
 const url=URL.createObjectURL(new Blob([JSON.stringify({...body,pos:snap.data().pos,field:snap.data().field})],{type:'application/json'}));
 const a=document.createElement('a');a.download='私人旧草稿-'+body.draft.date+'.json';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function backupStatusHtml(){
 if(!sample&&!order&&peerEnabled&&cloudConflict&&canCount()){
  const review=cellReviewButton();
  if(review)return '<div class="backup-status" data-backup-status role="status">'+(keypad?'请在键盘旁核对冲突':review)+'</div>';
  return `<div class="backup-status" data-backup-status role="status">本机 · ${E(countSummary86(draft))}<br>云端 · ${E(countSummary86(peerLatest?.draft,peerLatest))}<br>切换前会保留本机副本。${peerBase?.localId===peerLatest?.localId&&peerLatest?.stage==='draft'?'<button data-act="resolve-cells">重新核对冲突</button>':''}<button data-act="peer-remote">打开${E(peerLatest?.date||peerLatest?.draft?.date||'云端')}的共同盘货${peerLatest?' · '+headTimeHtml(peerLatest):''}</button></div>`;
 }
 if(sample||order||!canCount())return '';
 const trouble=localSaveFailed||localBlocked||localConflict||cloudConflict||cloudPhase==='failed';
 return `<div class="backup-status" data-backup-status role="status"><span>${E(backupMessage())}</span>${trouble?'<button type="button" data-act="backup-retry">重试</button><button type="button" data-act="backup-export">下载本机备份</button>':''}${cloudConflict&&peerEnabled?'<button type="button" data-act="peer-remote">保留本机副本并读取云端</button>':cloudConflict?'<button type="button" data-act="backup-local">用本机这份备份</button><button type="button" data-act="backup-remote">读取云端草稿</button>':''}</div>`;
}
function paintBackupStatus(){
 document.querySelectorAll('[data-backup-status]').forEach(el=>{el.outerHTML=backupStatusHtml();});
 document.querySelectorAll('[data-cell-review]').forEach(el=>{el.innerHTML=keypadReview();});
 if(cloudConflict&&peerEnabled&&!order)refreshDraftProgress();
 paintProgress();
}
function backupRecovery(){
 const value=localBlocked?lastLocalRaw:JSON.stringify({draft,pos,field,savedAt:draft?.savedAt});
 const blob=new Blob([value||''],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='川川香-本机草稿备份-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function orderBackupNote(){
 if(order?.orderStage!=='finalized')return '包括当前订单尚未保存的修改。下载备份不会把修改上传云端。';
 const pending=amendmentEntries().length;
 const excluded=currentAmendment()?.unread?'本机修改暂时无法读取，不在此备份中。':
  pending?'不含本机待保存的 '+pending+' 项修改。':'不含本机待保存的修改。';
 return '仅备份已定稿的第 '+order.revision+' 版。'+excluded;
}
function downloadOrderBackup(){
 if(!order||sample)throw Error('请先打开云端订单');
 const value=Recovery.fromOrder(order,source);
 value.origin.unsaved=dirtyCount()>0||unfinishedOrderInput();
 value.pendingEditor=editorRecord(); // Preserve even a partial/invalid number without applying it.
 const blob=new Blob([JSON.stringify(value)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=`川川香-订单备份-${order.date}-v${order.revision}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 toast(order.orderStage==='finalized'?'已生成备份，请保存文件。'+orderBackupNote():'已生成备份，请保存文件。');
}
function legacyImportHtml(){
 try{const rows=Entry.legacyDrafts(localStorage,source);return `<div class="card"><h2>旧版记录</h2><p>旧入口和原记录继续保留。确认后将恢复为${peerEnabled?"全店新的共同盘货":"独立盘货"}，需重新检查。已经提交的订单可直接按日期查询。</p><a href="../">打开旧版入口</a>${rows.length?`<select id="legacyDraft" aria-label="旧版本机盘货">${rows.map(r=>`<option value="${E(r.key)}">${E(draftDate(r.draft))} · ${E(r.draft.id.slice(-8))}</option>`).join('')}</select><button class="ghost" data-act="legacy-import">载入所选旧版盘货</button>`:'<p>这个浏览器没有找到旧版本机记录。其他手机的记录请先在旧版导出备份，再到这里恢复。</p>'}</div>`;}catch(e){return '<p>旧版本机记录暂时读不到，请在旧版导出备份后恢复。</p>';}
}
async function importLegacy(){
 if(!PRODUCTION||!(peerEnabled?canCount():member?.role==='owner'))throw Error('请在正式入口登录授权账号后操作');
 const key=document.getElementById('legacyDraft')?.value;
 const selected=Entry.legacyDrafts(localStorage,source).find(r=>r.key===key);if(!selected)throw Error('旧记录已改变，请重新打开列表');
 await restoreBackupFile({size:selected.raw.length,text:async()=>selected.raw});
}
async function restoreBackupFile(file){
 if(!(peerEnabled?canCount():member?.role==='owner')||sample)throw Error('请登录授权账号后恢复备份');
 if(localBlocked||localConflict||cloudWriting||cloudReading||cloudConflict)throw Error('请先解决当前草稿的备份或冲突，再恢复文件');
 if(!file||file.size>2000000)throw Error('请选择小于2MB的JSON备份');
 const epoch=sessionEpoch,serial=localSerial,current=order,orderRaw=JSON.stringify(order),raw=lastLocalRaw;
 const restored=Recovery.restore(await file.text(),source,uid());
 if(epoch!==sessionEpoch||serial!==localSerial||order!==current||JSON.stringify(order)!==orderRaw||lastLocalRaw!==raw||cloudWriting||cloudReading||cloudConflict)throw Error('读取文件期间页面发生变化，请重新选择备份');
 if(peerEnabled&&peerLatest?.stage==='draft')throw Error('已有共同盘货，不能用备份覆盖。请先完成当前盘货。');
 const base=shopLive()?peerLatest:null;
 let check;
 if(shopLive()){
  if(!base||base.stage!=='finalized'||amendLocked()||orderDirty||orderFlight||orderStageWriting||peerFlight||peerRestoreFlight)
   throw Error('请先核对当前定稿并处理未保存的修改，再恢复备份');
  const day=await openingDay();
  if(epoch!==sessionEpoch||serial!==localSerial||peerLatest?.orderId!==base.orderId||peerLatest?.revision!==base.revision||
     order!==current||JSON.stringify(order)!==orderRaw||lastLocalRaw!==raw||cloudConflict||amendLocked())
   throw Error('核对日期期间内容已变化，请重新选择备份');
  const original=restored.date,expired=original<openingBounds(day).min||!Orders.period.official(original);
  const target=expired?day:original;
  check=shopCommitCheck(target,day);check(target);
  const note='备份日期 '+readableDay(original)+'。'+(expired?'该营业日已结束。':'')+'新盘货日期 '+readableDay(target)+'。'+
   (target>day?'到所选日期才能定稿。':'')+'\n所有成员将进入新的共同盘货。恢复后，当前单立即不能再复制、分享或修改。请确认已发给供货商。\n原单和备份保留，恢复的数量需要重新核对。';
  if(!await ask('恢复为全店新的共同盘货',expired?'按今天恢复':'保留副本并恢复',note,true))return;
  check(target);
  if(amendLocked()||cloudConflict||orderDirty||orderFlight||orderStageWriting||peerFlight||peerRestoreFlight)
   throw Error('当前盘货有未保存的修改，请先核对');
  if(expired){
   restored.date=target;
   restored.log.push({at:new Date().toISOString(),text:'经确认从 '+original+' 备份恢复为 '+target+' 的独立草稿'});
  }
 }else if(!await ask('从备份恢复','保留副本并恢复',peerEnabled?'将恢复为全店新的共同盘货，所有成员将进入新表。原单和备份保留，恢复的数量需要重新核对。':'将先保留当前本机草稿和订单副本，再恢复成独立盘货。原云端订单不变，恢复后需要重新检查并提交。继续吗？'))return;
 if(epoch!==sessionEpoch||serial!==localSerial||order!==current||JSON.stringify(order)!==orderRaw||lastLocalRaw!==raw||
    localBlocked||localConflict||cloudConflict||cloudWriting||cloudReading||peerFlight||peerRestoreFlight||
    peerEnabled&&peerLatest?.stage==='draft')throw Error('确认期间页面发生变化，请重新选择备份');
 // Verify both side copies before switching the live record. A quota
 // failure here must leave the original draft, editor and cloud head paired.
 const candidate=peerEnabled?C.clone(restored):null;
 const copy=(suffix,value)=>{
  const key=KEY+suffix+Date.now(),body=JSON.stringify(value);
  localStorage.setItem(key,body);
  if(localStorage.getItem(key)!==body)throw Error('本机副本保存失败，未切换盘货，请检查本机空间后重试');
 };
 copy(':recovery:',{draft,pos,field,order});
 if(candidate)copy(':restored:',{draft:candidate});
 const previous={draft,pos,field,peerBase,localSaveFailed};draft=restored;pos=0;field='stock';
 if(peerEnabled)peerBase=null;
 try{saveLocalEnvelope();}catch(e){
  ({draft,pos,field,peerBase,localSaveFailed}=previous);paintBackupStatus();throw e;
 }
 order=null;preparedExport=null;sample=false;editId=null;editRaw=null;keypad=false;textMode=false;query='';screen='count';viewCat='kr';
 const url=new URL(location.href);url.searchParams.delete('order');url.searchParams.delete('sample');historyReplace(url);
 if(peerEnabled){
  cloudReady=false;cloudPending=true;cloudPhase='saving';paintBackupStatus();
  const token=peerLocalToken(),flight={epoch};peerRestoreFlight=flight;
  try{
   const result=base?await peerApi.newBlank(candidate,base,check):await peerApi.start(candidate,peerLatest?.localId);if(epoch!==sessionEpoch)return;
   if(!peerLatest||result.revision>=peerLatest.revision)peerLatest=timedHead(result);
   if(token!==peerLocalToken())throw Error('恢复期间有新输入，已保留，请备份并核对当前盘货');
  }catch(e){
   if(epoch!==sessionEpoch)return;
   // The restored draft has no merge base against the old finalized head.
   // Keep it protected from subsequent watch callbacks until explicitly resolved.
   cloudConflict=true;cloudPending=true;peerConflict=e.message;peerBase=null;peerKeepLocal();saveLocalEnvelope();paintBackupStatus();throw e;
  }finally{if(peerRestoreFlight===flight)peerRestoreFlight=null;}
  peerViewing=true;peerBase=null;order=null;peerReceive(peerLatest);render();
  if(localSaveFailed)throw Error('云端已创建共同盘货，但本机保存失败。请保留页面并重试保存，不要重复恢复备份');
  if(cloudConflict||draft?.id!==peerLatest?.localId)throw Error('本机未能打开当前共同盘货，请核对同步提示，不要重复恢复备份');
  toast(peerLatest.localId===candidate.id?'备份已恢复为新的共同盘货':'已打开云端现有的共同盘货，导入的备份副本仍保留');
  return;
 }
 persistLocal();render();toast('已恢复独立盘货，请逐项检查后提交；原云端订单未改');
}
// Keep edits outside the confirmed order. Autosave, history and supplier text
// must never observe a partially entered amendment.
let amendment = null;
let amendmentCell = null;
let amendReplace = false;
// Keep the operator's spelling (e.g. 1.0) until the cell closes, even when
// its numeric value matches the confirmed quantity and the diff is empty.
let amendInput = null;
function liveAmendInput(a,id){return a && amendmentCell===id && amendInput?.owner===a && amendInput.id===id ? amendInput : null;}
function amendmentPad(){
 if(!amendmentCell||!canAmend())return '';
 return '<div class="pad amend-pad"><div class="padbar"><button type="button" data-act="amend-zero" data-id="'+E(amendmentCell)+'">本次不订</button><button type="button" class="fold" data-act="amend-close">收起</button></div>'+endNote('pad')+keysHtml().replaceAll('data-act="key"','data-act="amend-key"')+'</div>';
}
function sharedPadHtml(){return amendmentPad()||(keypad&&editId&&!textMode?orderPad():'');}
function currentAmendment(){
 return amendment && order && user?.uid===amendment.uid && order.id===amendment.id ? amendment : null;
}
function canAmend(){
 return !archivedOrder() && !amendmentBlock() && !heldAmendment() && !sample && !!user && canCount() && typeof peerApi?.amend==='function' && !currentAmendment()?.unread && peerViewing &&
  order?.orderStage==='finalized' && peerLatest?.orderId===order.id && peerLatest.stage==='finalized' && !supplierOrderSuperseded();
}
function loadAmendment(data){
 if(!user||sample||!peerEnabled||data.orderStage!=='finalized'){amendment=null;amendmentCell=null;return;}
 if(amendment?.uid===user.uid&&amendment.id===data.id)return;
 amendmentCell=null;
 const key=KEY+':confirmed-edits:'+user.uid+':'+data.id;
 amendment={uid:user.uid,id:data.id,key,changes:{},saving:false,error:'',expanded:false,requestId:null,unread:false};
 try{
  if(typeof sessionStorage==='undefined')return;
  const raw=sessionStorage.getItem(key);
  if(raw){
   const entry=JSON.parse(raw);
   const saved=entry?.schema===2?entry.changes:entry;
   if(!saved||typeof saved!=='object'||Array.isArray(saved))throw Error('无效的本机修改');
   if(entry?.schema===2){
    if(entry.requestId!=null&&(typeof entry.requestId!=='string'||!(/^[a-zA-Z0-9-]{10,80}$/).test(entry.requestId)))throw Error('保存编号无效');
    amendment.requestId=entry.requestId||null;
   }
   for(const [id,c] of Object.entries(saved)){
    if(!Object.hasOwn(data.quantities,id)||!c?.base||!Number.isSafeInteger(c.base.amount)||typeof c.base.unit!=='string'||typeof c.raw!=='string'||typeof c.unit!=='string')throw Error('无效的本机修改');
   }
   amendment.changes=saved;
  }
 }catch{amendment.unread=true;amendment.error='本机修改未能读取，请重新读取后核对';}
}
function reconcileAmendment(data){
 const a=currentAmendment();
 if(!a||a.saving)return;
 // A clean editor follows the confirmed quantity and unit together. Even
 // "1.0" typed over "1" can be in progress before it creates a numeric diff.
 const editing=liveAmendInput(a,amendmentCell);
 if(editing&&!a.changes[editing.id]){
  const now=confirmedAmount(editing.id);
  if(now.amount!==editing.base.amount||now.unit!==editing.base.unit){
   if(editing.touched&&editing.raw){
    a.changes[editing.id]={base:editing.base,raw:editing.raw,unit:editing.base.unit};
    rememberAmendment(a);
   }else{
    editing.raw=C.textQuantity(now.amount);editing.base=now;amendReplace=!!editing.raw;
   }
  }
 }
 for(const [id,c] of Object.entries(a.changes)){
  if(data.quantities[id]===amendAmount(c.raw)&&data.units[id]===c.unit){
   if(editing?.id===id)editing.base=confirmedAmount(id);
   delete a.changes[id];rememberAmendment(a);
  }
 }
}
function rememberAmendment(a){
 try{
  if(Object.keys(a.changes).length)sessionStorage.setItem(a.key,JSON.stringify({schema:2,changes:a.changes,requestId:a.requestId}));
  else sessionStorage.removeItem(a.key);
  return true;
 }catch{a.error='本机修改暂时无法备份，请保留本页后重试';return false;}
}
function amendAmount(raw){
 if(/^0+(?:\.0{1,3})?$/.test(raw))return 0;
 if(!raw)return null;
 try{return C.quantity(raw);}catch{return null;}
}
function confirmedAmount(id){return {amount:order.quantities[id]||0,unit:order.units[id]||''};}
function amendmentEntries(){return Object.entries(currentAmendment()?.changes||{});}
function amendLocked(){const a=currentAmendment();return !!a&&(a.unread||a.saving||Object.keys(a.changes).length>0);}
function heldAmendment(head=peerLatest){
 if(!shopLive()||!amendLocked()||!head)return false;
 if(head.orderId!==order.id||head.stage!=='finalized')return true;
 const d=head.draft;
 return !!d?.scope&&amendmentEntries().some(([id])=>{
  const p=d.catalog.find(row=>row.id===id);
  return !p||!Core().inScope(d,p);
 });
}
function amendConflict(id,c){
 const now=confirmedAmount(id);
 return (now.amount!==c.base.amount||now.unit!==c.base.unit) && (now.amount!==amendAmount(c.raw)||now.unit!==c.unit);
}
function setAmendment(id,raw,unit){
 const a=currentAmendment();
 if(!a||!canAmend()||a.saving||!product(id))return;
 const editing=liveAmendInput(a,id);if(editing){editing.raw=raw;editing.touched=true;}
 if(a.changes[id]?.raw===raw&&a.changes[id]?.unit===unit)return;
 a.requestId=null;
 const base=a.changes[id]?.base||editing?.base||confirmedAmount(id);
 const value=amendAmount(raw),now=confirmedAmount(id);
 if((value===now.amount||raw===''&&now.amount===0)&&unit===now.unit){
  delete a.changes[id];if(editing)editing.base=now;
 }
 else a.changes[id]={base,raw,unit};
 a.error='';rememberAmendment(a);refreshAmendmentControls();
}
function amountLabel(amount,unit){return amount===null?'待填写':amount===0?'本次不订':String(amount/1000)+unit;}
const supplierChangeReminder='如已发单，请记得通知供货商本次变更。';
function amendmentSummary(){
 const a=currentAmendment(),entries=amendmentEntries();
 if(a?.unread)return '<section class="amend-review"><strong role="status">'+E(a.error)+'</strong><div class="pair"><button data-act="amend-read">重新读取本机修改</button><button class="ghost" data-act="amend-drop-unread">放弃无法读取的本机修改</button></div></section>';
 if(!a||!entries.length&&!a.saving)return '';
 const conflicts=entries.filter(([id,c])=>amendConflict(id,c));
 const invalidIds=new Set(entries.filter(([id,c])=>{
  const amount=amendAmount(c.raw);
  return amount===null||amount>0&&!Shared.result.validUnit(id,c.unit);
 }).map(([id])=>id));
 const invalid=invalidIds.size>0;
 const checkReceipt=!!a.requestId&&conflicts.length>0;
 const disabled=a.saving||exportOffline()||invalid||(conflicts.length&&!checkReceipt)||!canAmend();
 const count=entries.length,byId=new Map(catalog().map(p=>[p.id,p]));
 const classes=new Set(entries.map(([id])=>Flow.catOf(byId.get(id))).filter(Boolean));
 const scope='本机待保存 '+count+' 项'+(classes.size>1?' · 涉及 '+classes.size+' 类':'');
 const attention=new Set(risks().map(r=>r.id));
 const prioritized=entries.slice().sort(([x],[y])=>Number(invalidIds.has(y))-Number(invalidIds.has(x)));
 const lines=prioritized.map(([id,c],index)=>{
  const conflict=amendConflict(id,c),now=confirmedAmount(id);
  if(index>=2&&!a.expanded&&!conflict)return '';
  const p=byId.get(id),name=E(p?Flow.largeName(p):id);
  const label=(amount,unit)=>E(amountLabel(amount,unit)+(amount===0&&(c.unit!==c.base.unit||now.unit!==c.base.unit)?'（单位 '+(unit||'未选')+'）':''));
  const amount=amendAmount(c.raw);
  const before=label(c.base.amount,c.base.unit),mine=invalidIds.has(id)&&amount!==null?E(c.raw+' · 请选择单位'):label(amount,c.unit);
  if(!conflict)return '<div class="amend-line">'+name+'　'+before+' → <b>'+mine+'</b></div>';
  return '<div class="amend-line amend-conflict"><b>'+name+'</b> · 原定稿 '+before+
   '<div>云端最新 '+label(now.amount,now.unit)+'　<b>本机拟改 '+mine+'</b></div>'+
   '<div class="pair"><button type="button" class="ghost" data-act="amend-theirs" data-id="'+E(id)+'">采用云端</button><button type="button" class="ghost" data-act="amend-mine" data-id="'+E(id)+'">保留本机</button></div></div>';
 }).join('');
 const notice=!canAmend()?(amendmentBlock()||'这份订单已不是当前定稿')+'。本机修改已保留，未确认保存':a.saving?'正在保存…':checkReceipt?'云端记录已更新，请先核对上一次保存结果':conflicts.length?'请核对同一商品的两份修改':exportOffline()?'当前离线，修改尚未保存':a.error||(invalid?'请填写有效数量并选择订货单位':'');
 return '<section class="amend-review"><strong role="status">'+E(scope)+(notice?'<br>'+E(notice):'')+'</strong>'+(attention.size?'<p class="qty-risk">保存前请核对 '+attention.size+' 样数量或单位</p>':'')+lines+
  (count>2?'<button class="ghost" data-act="amend-expand">'+(a.expanded?'收起':'查看全部 '+count+' 项')+'</button>':'')+
  '<div class="amend-line">'+supplierChangeReminder+'</div>'+
  '<div class="pair"><button class="primary" data-act="amend-save" '+(disabled?'disabled':'')+'>'+(a.saving?'正在保存…':checkReceipt?'核对上次保存结果':(a.error?'重试保存':'保存全部')+' '+count+' 项')+'</button><button class="ghost" data-act="amend-discard" '+(a.saving?'disabled':'')+'>放弃全部 '+count+' 项</button></div></section>';
}
// A finalized zero is a decision. An unfinished local edit or absent record is not.
function finalQuantityDisplay(p){
 const c=canAmend()?currentAmendment()?.changes[p.id]:null;
 const amount=c?amendAmount(c.raw):order.quantities?.[p.id],unit=c?c.unit:order.units?.[p.id];
 if(amount===0)return {label:'不订',muted:true};
 if(orderItemStatus(p.id)!=='已订')return {label:c?'待填写':'待核对',muted:true};
 return {label:(c?c.raw:C.textQuantity(amount))+unit,muted:false};
}
function finalQuantityHtml(display){return display.muted?'<span class="final-quantity-status">'+E(display.label)+'</span>':E(display.label);}
function amendmentEditor(p){
 const a=currentAmendment(),c=a?.changes[p.id],now=confirmedAmount(p.id);
 const value=liveAmendInput(a,p.id)?.raw??(c?c.raw:C.textQuantity(now.amount)),unit=c?c.unit:now.unit;
 const disabled=a?.saving?'disabled':'';
 const marker='<small class="amend-pending" data-amend-pending="'+E(p.id)+'" '+(c?'':'hidden')+'>'+(a?.saving?'保存中':'本机待保存')+'</small>';
 if(amendmentCell!==p.id){
  const display=finalQuantityDisplay(p);
  return '<button type="button" class="num" data-act="amend-open" data-id="'+E(p.id)+'" aria-label="'+E(p.name+' 订货数量，'+display.label+(c?'，本机待保存':''))+'" '+disabled+'>'+finalQuantityHtml(display)+'</button>'+(c?marker:'');
 }
 const choices=C.units.choices[p.id];
 const picker=choices?'<select data-amend-unit="'+E(p.id)+'" aria-label="订货单位" '+disabled+'><option value="">请选择</option>'+choices.map(([u,label])=>'<option value="'+E(u)+'" '+(u===unit?'selected':'')+'>'+E(u+(label?' · '+label:''))+'</option>').join('')+'</select>':E(unit);
 return '<div class="amend-editor"><input class="'+(amendReplace?'replace-value':'append-value')+'" inputmode="none" autocomplete="off" type="text" maxlength="16" data-amend-qty="'+E(p.id)+'" aria-label="'+E(p.name+' 修改订货数量')+'" value="'+E(value)+'" '+disabled+'>'+'<i class="caret amend-caret" aria-hidden="true"></i>'+picker+'</div>'+marker;
}
function refreshAmendmentControls(){
 const a=currentAmendment();if(!a)return;
 document.body.classList.toggle('amending-order',amendLocked());
 for(const dock of document.querySelectorAll('[data-amend-summary]'))dock.innerHTML=amendmentSummary();
 for(const marker of document.querySelectorAll('[data-amend-pending]'))marker.hidden=!a.changes[marker.dataset.amendPending];
 for(const b of document.querySelectorAll('[data-act="copy"],[data-act="share"],[data-act="preview"],[data-act="export-copy"],[data-act="export-share"]')){
  b.disabled=!!dispatchBlock()||!!wakeGate()||amendLocked()||supplierOrderSuperseded();
 }
 const stage=document.querySelector('.count-stage');if(stage)stage.textContent=currentStageText();
 const saved=document.querySelector('.backup-status');
 if(saved&&order)saved.textContent=amendLocked()?'本机正在修改已确认的订单':(orderSaveMessage()||'已读取云端订单');
 const reopen=document.querySelector('.amend-dock [data-act="reopen"]');if(reopen)reopen.hidden=amendLocked();
 const catBar=document.querySelector('.bar .cats');if(catBar&&screen==='order'&&!orderSearchOpen)catBar.outerHTML=orderCats();
 if(scopeOf()&&order){if(catBar&&screen==='count')syncCatButtons();paintProgress();}
 const notice=document.querySelector('.order-export-note');if(notice)notice.textContent=finalizedSupplierNote();
 const preview=document.querySelector('[data-supplier-preview-network]');
 if(preview){
  const area=preview.closest?.('[role="region"]')?.querySelector('textarea');
  if(area){area.hidden=area.disabled=amendLocked()||!!wakeGate()||!!dispatchBlock();}
 }
 if(preview)preview.textContent=amendLocked()?'　保存修改后可复制或分享。':supplierPreviewNetworkNote();
}
async function leaveAccount(action){
 const epoch=sessionEpoch;
 if(peerEnabled&&peerViewing){
  await peerSave();
  if(epoch!==sessionEpoch)return;
  if(peerDirty()||peerFlight||cloudConflict)throw Error('请先保存共同盘货修改并解决冲突，再退出登录');
 }
 if(orderFlight||orderStageWriting||dirtyCount()||unfinishedOrderInput())throw Error('请先完成输入并保存修改，再退出登录');
 const a=currentAmendment();
 if(amendLocked()){
  if(a.saving)throw Error('正在保存修改，请稍候');
  if(action==='logout'||!a.exitRequested){
   a.exitRequested=true;render();return;
  }
  if(action==='logout-save'){
   await saveAmendments();
   if(epoch!==sessionEpoch)return;
   if(amendLocked()){screen='order';render();throw Error('修改尚未保存，请核对后再退出');}
  }else if(action==='logout-discard'){
   if(!await ask('退出登录','放弃修改并退出','放弃'+localAmendmentDescription(a)+'并退出登录？',true))return;
   sessionStorage.removeItem(a.key);
   amendment=null;amendmentCell=null;
  }else return;
 }
 await window.ccxPhone?.detach();
 if(epoch!==sessionEpoch)return;
 await signOut(auth);
}

function localAmendmentDescription(a){
 return a.unread?'本机暂时无法读取的修改':'本机待保存的全部 '+Object.keys(a.changes).length+' 项修改';
}
function logoutControls(){
 const a=currentAmendment();
 if(!a?.exitRequested||!amendLocked())return '<button class="ghost" type="button" data-act="logout">退出登录</button>';
 return '<p role="status">退出前请处理'+localAmendmentDescription(a)+'。</p><div class="pair"><button data-act="logout-save" '+(a.saving||a.unread?'disabled':'')+'>保存后退出</button><button data-act="logout-discard" '+(a.saving?'disabled':'')+'>放弃修改并退出</button></div><button class="ghost" data-act="logout-cancel">继续使用</button>';
}
async function saveAmendments(){
 const a=currentAmendment(),entries=amendmentEntries();
 if(amendmentBlock()){render();return;}
 if(!a||!canAmend()||a.saving||!entries.length)return;
 if(exportOffline())throw Error('当前离线，修改尚未保存');
 const changes=entries.map(([id,c])=>{
  const amount=amendAmount(c.raw);
  if(amount===null||amount>0&&!Shared.result.validUnit(id,c.unit)||(!a.requestId&&amendConflict(id,c)))throw Error('请核对修改数量和单位');
  return {id,base:c.base,quantity:C.textQuantity(amount),unit:c.unit};
 });
 const epoch=sessionEpoch;
 const rows=risks();
 if(rows.length&&!a.requestId&&!await checkNumbers(rows,'核对后保存'))return;
 if(epoch!==sessionEpoch||currentAmendment()!==a||a.saving||exportOffline())return;
 if(!canAmend()){render();return;}
 const requestId=a.requestId=a.requestId||crypto.randomUUID();
 if(!rememberAmendment(a)){render();return;}
 a.saving=true;a.error='';render();
 const visual=cloudWait?.begin('b',{label:'正在提交改单'});
 try{
  const record=await peerApi.amend(a.id,changes,requestId,shopCommitCheck(order.date));
  if(epoch===sessionEpoch && record.mutationId===requestId)window.ccxPhone?.finalized?.(a.id,requestId);
  if(epoch!==sessionEpoch||currentAmendment()!==a)return;
  // A watch can already have delivered an even newer head. Never install an
  // older acknowledgement or enable copy before its matching order is loaded.
  a.changes={};a.requestId=null;a.expanded=false;amendmentCell=null;rememberAmendment(a);
  peerReceive(record);showSubmittedDetail();
  toast('修改已保存');
 }catch(e){
  if(epoch!==sessionEpoch||currentAmendment()!==a)return;
  a.error=e.code==='shared/conflict'?'云端已更新，请核对后保存':'尚未收到确认，重试时先核对上次保存结果';
  if(e.code==='shared/conflict'){
   a.requestId=null;rememberAmendment(a);
   visual?.stop();
   const check=cloudWait?.begin('a',{plain:true,label:'云端已更新，正在核对当前订单'});
   try{const fresh=await readWithLimit(peerApi.read(),12000);if(epoch===sessionEpoch&&currentAmendment()===a)peerReceive(fresh,true);}
   catch{if(epoch===sessionEpoch&&currentAmendment()===a)a.error='核对失败，本机修改已保留，请联网后重新核对';}
   finally{check?.stop();}
  }
 }finally{visual?.stop();a.saving=false;if(epoch===sessionEpoch&&currentAmendment()===a)render();}
}

function exportPanel(){
 const p=preparedExport;if(!p||!order||p.id!==order.id||p.revision!==order.revision||p.epoch!==sessionEpoch)return '';
 if(p.kind==='supplier'&&(dispatchBlock()||wakeGate()||supplierOrderSuperseded()||p.cat!==orderCat||p.signature!==exportSignature()))return '';
 const note=p.kind==='link'?'这是订单链接，可以发送给另一位已授权成员。':'这是当前已确认的定稿订单文字。';
 const category=p.kind==='supplier'?` · ${E(Flow.NAMES[p.cat])}`:'';
 return `<div class="card" role="region" aria-label="订货文字预览"><strong>${E(recordDate(order))}${category} · 第 ${p.revision} 版 · ${p.kind==='link'?'已提交，链接已准备好':'已定稿'}</strong><p>${note}复制、分享不会自动发送给供货商。${p.kind==='supplier'?`<span data-supplier-preview-network>${supplierPreviewNetworkNote()}</span>`:''}</p><textarea readonly ${p.kind==='supplier'&&amendLocked()?'hidden disabled':''} aria-label="待发送订货文字" style="width:100%;min-height:160px;box-sizing:border-box">${E(p.text)}</textarea><div class="pair"><button class="primary" data-act="export-copy" ${p.kind==='supplier'&&amendLocked()?'disabled':''}>复制这份文字</button><button class="ghost" data-act="export-share" ${p.kind==='supplier'&&amendLocked()?'disabled':''}>分享这份文字</button></div><button class="ghost" data-act="export-close">收起</button></div>`;
}
function exportSignature(){
 return JSON.stringify([order?.id,order?.revision,order?.orderStage,order?.quantities,order?.units,order?.stockEdits,order?.stockUnits,order?.snapshot]);
}
// Finalizing a shared count writes the same mutation ID to the shared head and order
// in one transaction. Their revision counters advance independently.
function supplierOrderSuperseded(){
 if(sample||!peerEnabled||!peerLatest||!order)return false;
 if(peerLatest.orderId!==order.id)return peerViewing;
 return peerLatest.stage!=='finalized'||Boolean(peerLatest.mutationId&&peerLatest.mutationId!==order.mutationId);
}
let wakeNeeded=false,wakeRead=null,wakeFailed=null,watchFailure=null,cachedHead=null,cacheNotice=0,subscriptionId=0;
// One foreground check, independent of autosaves and subscription renders.
// Keep the status outside #app: painting it must never replace an active input.
let returnPanel=null,focusAway=false;
function showSubmittedDetail(){
 if(!shopLive()||!currentDetail()||returnPanel)return;
 const p=beginReturnPanel(peerApi);
 if(p)p.handoff=true;
}
function retryCurrent(){
 if(exportOffline()){toast('请联网后重试');return;}
 if(wakeRead||firstRead&&!firstRead.failed)return;
 wakeNeeded=true;return recheckOnReturn();
}
window.addEventListener('ccx-notice-open',()=>{
 if(returnPanel?.opening){returnPanel.notice=true;updateReturnPanel();}
});
function endReturnPanel(){
 const p=returnPanel;returnPanel=null;
 if(!p)return;
 clearTimeout(p.delay);p.visual?.stop();orderThread.painted();
}
function updateReturnPanel(){
 const p=returnPanel;
 if(!p)return;
 if(!shopLive()||p.client!==peerApi||p.epoch!==sessionEpoch||document.visibilityState==='hidden'||isolatedDraft){
  endReturnPanel();return;
 }
 const waiting=p.opening||wakeRead?.client===p.client;
 const problem=wakeFailed?.client===p.client&&!wakeFailed.deferred||exportOffline();
 const detail=peerViewing&&currentDetail()&&
   (order?.id!==peerLatest.orderId||order?.mutationId!==peerLatest.mutationId||detailNeedsRetry());
 if(!waiting&&!detail&&!problem){endReturnPanel();return;}
 if(!p.ready&&!problem)return;
 const options={
  ready:true,kind:p.notice?'c':'a',plain:!p.notice&&(p.handoff||keypad||textMode||!!amendmentCell),problem,
  label:problem?(exportOffline()?'当前离线，订单可能有更新':'核对失败，订单可能有更新'):
   p.notice?'正在核对订单更新':detail?'已定稿，正在读取明细':'正在核对最新订单',
  retry:()=>{
   if(returnPanel!==p||!shopLive()||p.client!==peerApi||p.epoch!==sessionEpoch)return;
   void retryCurrent();
  }
 };
 if(p.visual)p.visual.update(options);
 else p.visual=cloudWait.begin(options.kind,options);
 p.problem=!!problem;
}
function beginReturnPanel(client,opening=false,notice=false){
 if(!shopLive()||!document.createElement||document.visibilityState==='hidden')return;
 const continuing=returnPanel?.client===client&&returnPanel.epoch===sessionEpoch&&!returnPanel.problem;
 const inherited=opening&&entryVisual;
 const ready=!!inherited||continuing&&!!returnPanel.ready;
 notice=notice||!!(continuing&&returnPanel.notice)||!!(opening&&window.ccxNoticeNavigation?.hasPending?.());
 // A cold opening is a normal read once its curtain is gone. Only an
 // actual submitted-detail handoff carries the compact presentation.
 const handoff=!!(continuing&&returnPanel.handoff);
 endReturnPanel();
 const p=returnPanel={client,epoch:sessionEpoch,ready,opening,notice,handoff:handoff&&!inherited};
 if(inherited){p.visual=inherited;entryVisual=null;}
 p.delay=setTimeout(()=>{if(returnPanel===p){p.ready=true;updateReturnPanel();}},ready?0:300);
 return p;
}
function foregroundFocus(){
 const resume=focusAway;focusAway=false;
 // WebKit may report just blur/focus without a visibility transition. A bare
 // focus or a live snapshot is never sufficient evidence of reading a card.
 if(resume&&document.visibilityState==='visible'&&shopLive()&&!releaseLocked&&
    peerViewing&&!entryOrderId()&&!wakeRead&&!noticeEditing()&&!exportOffline()){
  wakeNeeded=true;recheckOnReturn();
 }
 noticeCleanupSignal();
}
function wakeGate(){
 if(!peerEnabled||sample||!peerViewing||entryOrderId()||!peerApi||exportOffline())return '';
 if(shopLive()&&wakeNeeded&&!wakeRead&&wakeFailed?.client!==peerApi&&watchFailure?.client!==peerApi)return '正在核对门店当前共同单，请稍后操作。';
 if(cachedHead===peerApi)return '暂时只读到本机缓存，正在核对门店当前单。';
 if(wakeRead?.client===peerApi&&wakeRead.epoch===sessionEpoch)return '正在核对门店当前共同单，核对后即可复制或分享。';
 if(wakeFailed?.client===peerApi&&wakeFailed.epoch===sessionEpoch&&wakeFailed.deferred&&!watchFailure)return '收到订单通知，请先核对最新订单再复制或分享。';
 if((wakeFailed?.client===peerApi&&wakeFailed.epoch===sessionEpoch)||(watchFailure?.client===peerApi&&watchFailure.epoch===sessionEpoch))return '未能核对当前共同单，请重试后再复制或分享。';
 return '';
}
function recheckOnReturn(trailing=false,noticeId=null){
 if(!wakeNeeded||isolatedDraft||!peerEnabled||sample||!user||!peerApi?.read||exportOffline()||(!shopLive()&&(!peerViewing||entryOrderId())))return;
 if(firstRead?.client===peerApi&&firstRead.epoch===sessionEpoch){
  if(!firstRead.failed){
   if(!returnPanel)firstRead.panel=beginReturnPanel(peerApi,true);
   return;
  }
  wakeFailed=null;wakeNeeded=false;
  return startSharedReader(sessionEpoch,true);
 }
 if(!noticeId&&!trailing&&shopLive()&&!noticeEditing()){
  const resumed=window.ccxNoticeNavigation?.resume?.();
  if(resumed)return resumed;
 }
 const supersedes=!!wakeRead&&wakeRead.client===peerApi&&wakeRead.epoch===sessionEpoch;
 // An explicit new return invalidates the earlier result. Queue one fresh read
 // when the first settles; a further return may replace that queued read.
 if(supersedes&&!wakeRead.trailing){
  wakeRead.outdated=true;
  if(noticeId)wakeRead.noticeId=noticeId;
  if(!returnPanel)beginReturnPanel(peerApi,false,!!wakeRead.noticeId);
  else {if(noticeId)returnPanel.notice=true;updateReturnPanel();}
  return wakeRead.task;
 }
 const req={client:peerApi,epoch:sessionEpoch,cacheNotice,trailing,noticeId,archive:!peerViewing?order?.id:null};wakeNeeded=false;wakeFailed=null;wakeRead=req;
 beginReturnPanel(req.client,false,!!noticeId);
 updateSupplierNetworkNotes();
 req.task=(async()=>{
  let timer;
  try{
   const [head]=await Promise.all([Promise.race([req.client.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('读取超时')),12000);})]),shopLive()?syncShopClock(true):Promise.resolve()]);
   if(req.epoch!==sessionEpoch||req.client!==peerApi||req!==wakeRead||req.outdated||document.visibilityState==='hidden')return;
   if(!head)throw Error('未读到当前共同单');
   // If a live update won the race with this foreground read, verify once
   // more. Only an explicit return may do this, never a subscription alone.
   if(shopLive()&&peerViewing&&!noticeId&&peerLatest&&head.revision<peerLatest.revision){
    if(req.trailing)throw Error('尚未读到最新版本');
    req.outdated=true;return;
   }
   if(cachedHead===req.client&&cacheNotice===req.cacheNotice)cachedHead=null;
   if(watchFailure?.client===req.client&&watchFailure.epoch===req.epoch&&cacheNotice===req.cacheNotice)peerSubscribe(req.epoch);
   if(shopLive()&&req.archive&&order?.id===req.archive&&!peerViewing&&!dirtyCount()&&!amendLocked()&&
      (!noticeId||head.orderId===noticeId&&!noticeEditing())&&(!peerLatest||head.revision>=peerLatest.revision)){
    followCurrentEntry();peerViewing=true;peerBase=null;order=null;preparedExport=null;
   }
   if(peerViewing&&!entryOrderId())peerReceive(head,head.stage==='finalized'&&(!order||order.id!==head.orderId||order.mutationId!==head.mutationId||detailNeedsRetry()));
   // A reader can be looking at history while another phone starts a new
   // order. Remember the server head even if this notification must leave
   // the historical selection intact. Never promote the cached former head.
   else if(shopLive()&&noticeId)peerReceive(head);
   if(shopLive()&&!noticeId&&peerViewing&&!entryOrderId()&&Entry.noticeCleanup.key(peerLatest)===Entry.noticeCleanup.key(head))noticeCleanupSignal('enter');
  }catch{
   if(req.epoch===sessionEpoch&&req.client===peerApi&&req===wakeRead){wakeFailed=req;wakeNeeded=true;}
  }finally{
   clearTimeout(timer);
   if(wakeRead===req){
     wakeRead=null;
     if(req.epoch===sessionEpoch&&req.client===peerApi){
      if(req.outdated){wakeNeeded=true;recheckOnReturn(true,req.noticeId);}
      updateSupplierNetworkNotes();updateReturnPanel();paintUpdate();
     }
    }
  }
 })();return req.task;
}
// Validate a final against its own catalog, including older catalog revisions.
let catalogTextForDispatch=null,catalogIdsForDispatch=null;
function completeSupplierDetail(data){
 try{
  if(!catalogIdsForDispatch||catalogTextForDispatch!==data.snapshot){
   const ids=JSON.parse(data.snapshot).catalog.map(p=>p.id);
   if(!ids.length||ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)return false;
   catalogIdsForDispatch=ids;catalogTextForDispatch=data.snapshot;
  }
  const ids=catalogIdsForDispatch,qty=data.quantities,units=data.units;
  if(!qty||!units||Object.keys(qty).length!==ids.length||Object.keys(units).length!==ids.length)return false;
  return ids.every(id=>Object.hasOwn(qty,id)&&Object.hasOwn(units,id)&&Number.isSafeInteger(qty[id])&&qty[id]>=0&&qty[id]<=1000000000&&(!qty[id]||Shared.result.validUnit(id,units[id])));
 }catch{return false;}
}
let failedDetail=null;
function detailNeedsRetry(){
 if(!order||order.orderStage!=='finalized')return false;
 return !!(failedDetail&&failedDetail.epoch===sessionEpoch&&failedDetail.id===order.id&&failedDetail.mutation===peerLatest?.mutationId)||!completeSupplierDetail(order);
}
function dispatchBlock(){
 if(!shopLive())return '';
 if(archivedOrder())return '旧单只供查阅，不能复制或分享。';
 if(exportOffline())return '当前离线，无法核对门店最新单。联网后才能复制或分享。';
 if(!peerLatest||!peerViewing||!order||peerLatest.orderId!==order.id)return '此单不能发送。请打开门店当前共同单。';
 if(peerLatest.stage!=='finalized'||order.orderStage!=='finalized')return '当前共同单还未定稿，不能复制或分享。';
 if(!peerLatest.mutationId||peerLatest.mutationId!==order.mutationId||peerLatest.date!==order.date)return '正在核对当前定稿的版本，载入后才能复制或分享。';
 if(detailNeedsRetry())return '这份定稿的商品、数量或单位不完整，不能复制或分享。请重新读取并核对。';
 const day=verifiedDay();if(!day)return clockErr?'无法核实韩国今天的日期。只能查看，请联网重试。':'正在核对韩国日期，暂不能复制或分享。';
 if(order.date!==day&&!verifiedDay(overnightGrace))return '正在核对韩国时间 03:00 的交界时间，请稍后复制或分享。';
 if(!eligibleShopDate(order.date,day)){
  const now=Time.show(clockAnchor.ms+(clockTick()-clockAnchor.tick),day);
  return '韩国今天是'+readableDay(day)+' '+now+'，这张订单是'+readableDay(order.date)+'（'+Time.update(order)+'）。不是当天定稿单，仅在次日 03:00 前且仍为当前单时可发送。';
 }
 return '';
}
function finalizedSupplierNote(cat=orderCat){
 if(wakeGate())return wakeGate();
 if(dispatchBlock())return dispatchBlock();
 if(currentAmendment()?.unread)return currentAmendment().error;
 if(currentAmendment()?.saving)return '正在保存…';
 if(amendLocked()&&amendmentEntries().some(([id,c])=>amendConflict(id,c)))return '同一商品有不同修改，请核对后保存。';
 if(amendLocked())return exportOffline()?'当前离线 · 修改尚未保存，保存后可复制。':'保存修改后可复制或分享。';
 if(supplierOrderSuperseded())return '当前盘货已更新，请等新版载入后再复制；读取失败时可重新打开当前共同盘货。';
 const offline=exportOffline();
 if(yellowOnly&&bossChanges().length){
  const total=orderedCount(cat);
  return (offline?'离线 · 本机定稿。':'')+'仅显示'+(visibleChanges()?.multiple?'未确认变动':'本版变动')+'。'+(total?'复制、分享和查看文字包含本类全部 '+total+' 样已订商品。':'本类没有已订商品，复制与分享会写明「这次不订」。')+'网站不会自动发送。';
 }
 // Live orders already returned through dispatchBlock. This is the
 // independent, locally confirmed order view only.
 return offline?'当前离线 · 使用本机已确认的定稿订单。':'已定稿 · 点击即可复制或打开分享菜单；网站不会自动发送。';
}
function supplierPreviewNetworkNote(){
 if(wakeGate())return wakeGate();
 if(dispatchBlock())return dispatchBlock();
 return exportOffline()?'当前离线，以下为本机已确认的定稿版本。':'';
}
let paintedAmendBlock='';
function updateSupplierNetworkNotes(){
 const block=amendmentBlock();
 if(block!==paintedAmendBlock&&order?.orderStage==='finalized'&&screen!=='more'){
  // Freeze any unfinished change in its existing journal, never apply it.
  amendmentCell=null;
  render();
 }
 if(canAmend()||amendLocked())refreshAmendmentControls();
 if(!order&&screen==='order'&&peerApi?.amend){const confirmBtn=document.querySelector('[data-act="confirm"]');const block=finalizeBlock();if(confirmBtn)confirmBtn.disabled=busy||!!block;const note=document.querySelector('[data-confirm-network]');if(note){note.hidden=!block;note.textContent=block;}}
 if(sample||order?.orderStage!=='finalized')return;
 const retry=document.querySelector('[data-act="wake-retry"]');if(retry)retry.hidden=!((wakeFailed||watchFailure||cachedHead)&&wakeGate()||shopLive()&&(clockErr||detailNeedsRetry()));
 for(const btn of document.querySelectorAll('[data-act="copy"],[data-act="share"],[data-act="preview"],[data-act="export-copy"],[data-act="export-share"]'))btn.disabled=!!dispatchBlock()||!!wakeGate()||amendLocked()||supplierOrderSuperseded();
 const note=document.querySelector('.order-export-note');
 if(note)note.textContent=finalizedSupplierNote();
 const preview=document.querySelector('[data-supplier-preview-network]');
 if(preview){
  preview.textContent=amendLocked()?'保存修改后可复制或分享。':supplierPreviewNetworkNote();
  const field=preview.closest?.('[role="region"]')?.querySelector('textarea');
  if(field)field.hidden=field.disabled=!!dispatchBlock()||!!wakeGate()||amendLocked()||supplierOrderSuperseded();
 }
}
function requireConfirmedSupplierOrder(){
 if(!sample&&!order)throw Error('请先完成盘货并定稿后，再复制或分享订货文字');
 if(sample)return;
 if(wakeGate())throw Error(wakeGate());
 if(dispatchBlock())throw Error(dispatchBlock());
 if(amendLocked())throw Error(finalizedSupplierNote());
 if(orderFlight||orderStageWriting||orderAutoBlocked||orderLocalFailed||dirtyCount())throw Error('请先完成保存并解决冲突，再复制或分享');
 if(order.orderStage!=='finalized')throw Error('请先定稿后，再复制或分享给供货商');
 if(supplierOrderSuperseded())throw Error(finalizedSupplierNote());
 if(!orderBase||orderBase.id!==order.id||exportSignature()!==JSON.stringify([orderBase.id,orderBase.revision,orderBase.orderStage,orderBase.quantities,orderBase.units,orderBase.stockEdits,orderBase.stockUnits,orderBase.snapshot]))throw Error('本机没有已确认的定稿版本，请重新打开云端订单');
}
async function deliverPrepared(sharing){
 const p=preparedExport;
 if(!p||!order||p.id!==order.id||p.revision!==order.revision||p.epoch!==sessionEpoch)throw Error('订单已经切换，请重新查看订货文字');
 if(p.kind!=='link'){
  try{requireConfirmedSupplierOrder();if(p.cat!==orderCat||p.signature!==exportSignature())throw Error('分类或订货文字已经变化，请重新预览');}
  catch(e){preparedExport=null;render();throw e;}
 }
 if(p.kind==='supplier')return deliverSupplier(p.cat,sharing,p.text);
 if(sharing)await shareOrCopy(p.text);
 else await copyOnly(p.text);
}
function retryCloud(){
 cloudPending=true;cloudPhase='failed';paintBackupStatus();
 clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>flushCloud(),retryDelay);retryDelay=Math.min(retryDelay*2,60000);
}
async function flushCloud(){
 if(peerEnabled){clearTimeout(cloudTimer);return peerSave();}
 clearTimeout(cloudTimer);
 if(sample||!draft||!user||member?.role!=='owner'||!db||localSaveFailed||localConflict||localBlocked||cloudConflict)return;
 if(typeof navigator!=='undefined'&&navigator.onLine===false){cloudPending=true;paintBackupStatus();return;}
 if(cloudWriting||cloudReading)return;
 if(!cloudReady){await pullDraft();return;}
 const record=draftRecord(),nextToken=Backup.token(record),expected=cloudBase,epoch=sessionEpoch;
 if(nextToken===cloudBase){cloudPending=false;cloudPhase='saved';paintBackupStatus();return;}
 const ref=doc(db,MODE.draftCollection,user.uid);
 cloudWriting=true;cloudPhase='saving';paintBackupStatus();
 try{
  await runTransaction(db,tx=>Backup.compareAndSave(tx,ref,expected,{...record,updatedAt:serverTimestamp()}));
  if(epoch!==sessionEpoch)return;
  cloudBase=nextToken;cloudAt=Date.now();retryDelay=5000;
  cloudPending=Backup.token(draftRecord())!==nextToken;cloudPhase=cloudPending?'waiting':'saved';
  saveLocalEnvelope();
 }catch(e){
  if(epoch!==sessionEpoch)return;
  if(e.code==='draft/conflict'){cloudConflict=true;cloudReady=false;cloudPending=true;}
  else retryCloud();
 }finally{cloudWriting=false;paintBackupStatus();if(epoch!==sessionEpoch||cloudPending&&cloudPhase==='waiting')scheduleCloud();}
}
async function pullDraft(forceRemote=false,preferLocal=false){
 if(!user||member?.role!=='owner'||!db||sample||cloudReading||cloudWriting||localBlocked||localConflict)return;
 const epoch=sessionEpoch,serial=localSerial;
 cloudReading=true;cloudPhase='reading';paintBackupStatus();
 try{
  const snap=await getDocFromServer(doc(db,MODE.draftCollection,user.uid));
  if(epoch!==sessionEpoch)return;
  const record=snap.exists()?snap.data():null,remote=Backup.body(record);
  if(record&&(!remote?.draft||!Core().validate(remote.draft,source)))throw Error('云端草稿格式不匹配');
  let choice=Backup.choose(draftRecord(),record,cloudBase);
  if(forceRemote&&record)choice='remote';
  if(preferLocal&&serial===localSerial){if(record)localStorage.setItem(KEY+':recovery-cloud:'+Date.now(),JSON.stringify(record));choice='local';}
  if(choice==='remote'&&serial!==localSerial)choice='conflict';
  if(choice==='conflict'){cloudConflict=true;cloudReady=false;cloudPending=true;return;}
  if(choice==='remote'){
   // Preserve the old local copy before any replacement; quota failure aborts recovery.
   if(localStorage.getItem(KEY)!==lastLocalRaw){localConflict=true;throw Error('另一页面已修改草稿');}
   if(draft)localStorage.setItem(KEY+':recovery:'+Date.now(),JSON.stringify({draft,pos,field}));
   const nextDraft=remote.draft,nextPos=Math.max(0,Math.min(record.pos||0,nextDraft.catalog.length-1));
   const nextField=nextDraft.catalog[nextPos]?.hasStock&&record.field==='stock'?'stock':'qty';
   const raw=JSON.stringify({draft:nextDraft,pos:nextPos,field:nextField,savedAt:nextDraft.savedAt,backupUid:user.uid,cloudBase:Backup.token(record),cloudAt:null});
   localStorage.setItem(KEY,raw);lastLocalRaw=raw;
   draft=nextDraft;draft.seen=draft.seen||{};draft.ackWrong=draft.ackWrong||{};pos=nextPos;field=nextField;viewCat=Flow.catOf(draft.catalog[pos])||'kr';cloudAt=null;
   editId=null;entered=null;keypad=false;textMode=false;query='';
   toast('已从云端恢复上次盘到的地方');
   render();
  }
  cloudBase=Backup.token(record);backupUid=user.uid;cloudReady=true;cloudConflict=false;
  if(record?.updatedAt?.toMillis)cloudAt=record.updatedAt.toMillis();
  cloudPending=Backup.token(draftRecord())!==cloudBase;cloudPhase=cloudPending?'waiting':'saved';
  if(draft)saveLocalEnvelope();
 }catch(e){if(epoch===sessionEpoch)retryCloud();}
 finally{cloudReading=false;paintBackupStatus();if(epoch!==sessionEpoch||cloudReady&&cloudPending&&!cloudConflict)scheduleCloud();}
}
function ensureDraft(){
 if(peerEnabled&&(!peerApi||!peerBase))return;
 if(draft||!canCount()||localBlocked)return;
 draft=Core().create(source,today(),uid());
 draft.seen={};draft.ackWrong={};draft.savedAt=Date.now();
 pos=0;field='stock';persistLocal();
}
function guardTest(id){C.assertCloudOrderId(id,MODE.test);}

function globalOrder(){return order;}
// Both tabs represent the explicitly opened order, regardless of the local draft ID.
function sharedCount(){return !!order;}
function orderEditing(){return screen==='order'||(screen==='count'&&sharedCount());}
function stockUnitOf(p){if(screen==='count'&&!sharedCount())return draft?.items[p.id]?.stockUnit||'';return order?(order.stockUnits?.[p.id]??JSON.parse(order.snapshot).items[p.id]?.stockUnit??''):(draft?.items[p.id]?.stockUnit||'');}
function countLinkedOrder(){return !!(draft?.status==='reviewed'&&order&&!sample&&order.id===C.cloudOrderId(draft.id,MODE.test));}
function countUnit(p){return sharedCount()?(order.units[p.id]||''):(draft.items[p.id].unit||(C.units.choices[p.id]?'':p.unit)||'');}
function countNotice(){
 if(draft?.status!=='reviewed')return '';
 const linked=countLinkedOrder();
 const text=linked?`${draftDate(draft)} · 订货数量与当前订单一致${dirtyCount()?'（有修改未保存）':''}；库存与订货均以当前订单为准。`:`${draftDate(draft)} · 原盘货记录；尚未打开对应订单，以下不是最新订货数量。`;
 return `<p class="backup-status" role="status">${E(text)}</p>`;
}
function stockShown(p){
 if(screen==='count'&&!sharedCount()&&draft){const value=draft.items[p.id]?.stock;return String(value??'').trim()?String(value):String(draft.stockText?.[p.id]??'');}
 if(order)return String(stocks[p.id]??'');
 if(!draft)return '';
 const cur=draft.items[p.id]?.stock??'';
 if(String(cur).trim())return cur;
 return draft.stockText?.[p.id]||'';
}
function cellRaw(p,which){
 if(which==='stock')return p.hasStock?stockShown(p):'';
 return draft.items[p.id].quantity||'';
}
function cellText(p,which){
 if(which==='stock')return p.hasStock?stockShown(p):'';
 if(sharedCount())return order.quantities[p.id]>0?C.textQuantity(order.quantities[p.id]):'';
 return draft.scope&&draft.items[p.id].decision==='skip'?'不订':draft.items[p.id].quantity||'';
}
// Labels are presentation only. Never put a status, unit, or saved value in
// an active editor when the numeric input is empty.
function draftCellStatus(p,which,on){
 if(on||order||!draft?.scope||which!=='qty'||draft.items[p.id]?.quantity)return '';
 return Shared.result.current(draft,p.id);
}
function draftStatusHtml(status){
 return status==='待定'?'<span class="tag deferred-tag">待定</span>':finalQuantityHtml({muted:true,label:status});
}
function cellLabel(p,which){
 const v=cellText(p,which);
 if(which==='stock')return p.hasStock?(v?`库存 ${v}`:'库存，还没填'):'这项不用填库存';
 return v?`订货 ${v}`:'订货，还没填';
}
function reviveStock(p){
 if(!draft?.stockText?.[p.id])return;
 if(String(draft.items[p.id].stock||'').trim())return;
 try{Core().edit(draft,p.id,'stock',draft.stockText[p.id]);delete draft.stockText[p.id];}catch(e){}
}
function clearKeySelection(){keySelection=null;}
function keySelectionScope(){return `${sessionEpoch}:${order?.id||draft?.id||''}`;}
function armKeySelection(where,id,which,value){
 keySelection=/^\d+(?:\.\d{1,3})?$/.test(String(value??''))?{where,id,which,scope:keySelectionScope()}:null;
}
function keySelected(where,id,which){
 return !!keySelection&&keypad&&!textMode&&keySelection.where===where&&keySelection.id===id&&keySelection.which===which&&keySelection.scope===keySelectionScope();
}
function keypadValueHtml(value,on,where,id,which){
 const selected=on&&keySelected(where,id,which);
 const number=selected?`<span class="key-selection">${E(value)}</span>`:E(value);
 const caret=on&&!textMode&&!selected?'<i class="caret" aria-hidden="true"></i>':'';
 return `<b>${number}${caret}</b>`;
}
function leaveCountCell(){
 if(!entered||!draft){clearKeySelection();return true;}
 if(!finishTyping())return false;
 clearKeySelection();
 entered=null;
 return true;
}
function captureEntered(select=false){
 const p=draft.catalog[pos],r=draft.items[p.id];
 entered={id:p.id};
 if(select)armKeySelection('count',p.id,field,field==='stock'?r.stock:r.quantity);else clearKeySelection();
}
function openCount(i,which){
 requirePeerDraft();
 if(!draft)return;
 if(draft.status==='reviewed'){toast('已经提交。要改数量，去订单');screen='order';keypad=false;textMode=false;render();return;}
 blurFind();
 const prev=pos,p=draft.catalog[i];
 if(!p)return;
 if(draft.scope&&!Core().inScope(draft,p))return;
 const nextField=draft.scope?'qty':which==='stock'&&!p.hasStock?'qty':which||(p.hasStock?'stock':'qty');
 const same=keypad&&pos===i&&field===nextField&&entered?.id===p.id;
 if(!same&&leaveCountCell()===false)return;
 pos=i;
 viewCat=Flow.catOf(p)||viewCat;
 field=nextField;
 if(field==='stock')reviveStock(p);
 moduleEnd=false;keypad=true;textMode=false;screen='count';if(!same)captureEntered(true);persistLocal();
 if(prev!==pos)flushCloud();
 render();scrollActive();
 return p.id;
}
function typeKey(key){
 if(peerEnabled&&!sample&&(!peerBase||peerBase.stage!=='draft'||cloudConflict||!peerViewing))return;
 if(!draft||draft.status==='reviewed')return;
 const p=draft.catalog[pos],r=draft.items[p.id];
 if(field==='stock'&&!p.hasStock){field='qty';captureEntered(true);render();return;}
 const cur=field==='stock'?r.stock:r.quantity;
 // A valid key tap earns feedback even when nothing needs to be saved.
 if(key==='del'&&!cur)return true;
 if(draft.scope&&field==='qty'&&key!=='del'&&key!=='0'&&!Shared.result.validUnit(p.id,r.unit)){toast('请先选择这项的订货单位');return;}
 if(Entry.input.guardZero(key,field,cur,keySelected('count',p.id,field))){toast(draft.scope?'已保留原数量。不订请删空后点「下一项」，输入小数请先点小数点。':'已保留原数量。取消请先删除，输入小数请先点小数点。');return;}
 let next=cur;
 if(key!=='del'&&keySelected('count',p.id,field))next=key==='.'?'0.':key;
 else if(!Flow.numericFragment(cur)&&key!=='del')next=key==='.'?'0.':key;
 else if(key==='del')next=cur.slice(0,-1);
 else if(key==='.'){if(cur.includes('.'))return;next=cur===''?'0.':cur+'.';}
 else next=cur+key;
 if(next.length>12)return;
 const parts=next.split('.');if(parts[1]&&parts[1].length>3)return;
 try{Core().edit(draft,p.id,field==='stock'?'stock':'quantity',next);}catch(e){toast(Entry.sheet.message(e));return;}
 if(field==='qty'){delete heldPrev[p.id];if(entered&&cur&&!next)entered.erased=true;}
 if(field==='stock'&&key!=='del')StockRepair.adoptEntered(draft,p.id,next);
 clearKeySelection();
 if(draft.scope ? seen(p.id) : next&&!next.endsWith('.'))markSeen(p.id);
 try{persistLocal();}finally{render();scrollActive();}
 return true;
}
function writeCell(value,explicit=false){
 try{requirePeerDraft();}catch(e){toast(Entry.sheet.message(e));return;}
 if(!draft||draft.status==='reviewed')return;
 clearKeySelection();
 const p=draft.catalog[pos];
 const next=String(value??'').slice(0,40);
 const cur=field==='stock'?draft.items[p.id].stock:draft.items[p.id].quantity;
 if(cur===next){
  // A real native-input event may re-enter the same numeric stock with its
  // corrected unit. Merely opening/closing text mode is not such an entry.
  if(explicit&&field==='stock'&&StockRepair.adoptEntered(draft,p.id,next))persistLocal();
  return;
 }
 if(field==='stock'&&!p.hasStock){toast('这项不用填库存');return;}
 try{Core().edit(draft,p.id,field==='stock'?'stock':'quantity',next);}catch(e){toast(Entry.sheet.message(e));return;}
 if(field==='qty'){delete heldPrev[p.id];if(entered&&cur&&!next)entered.erased=true;}
 if(field==='stock')StockRepair.adoptEntered(draft,p.id,next);
 if(next.trim())markSeen(p.id);
 persistLocal();
}
function finishTyping(){
 const p=draft.catalog[pos],r=draft.items[p.id];
 const cur=field==='stock'?r.stock:r.quantity;
 if(cur==='.'||/^\d+\.$/.test(cur)){toast('数量还没写完');return false;}
 if(field==='qty'&&/^\d+(?:\.\d{1,3})?$/.test(cur)&&Number(cur)===0){Core().edit(draft,p.id,'quantity','');persistLocal();toast(Entry.input.zeroMessage(scopeOf()));}
 return true;
}
function globalReview(){return !!draft&&!order&&onlyMissing;}
function matchesReview(p,i,editing){
 return !globalReview()||editing&&i===pos||!seen(p.id);
}
function toggleReview(){
 if(order||!draft||draft.status!=='draft')return;
 if(keypad&&!closePad())return;
 const wasCount=screen==='count',wasOn=wasCount&&onlyMissing;
 if(!wasCount){tryLeave('count');if(screen!=='count')return;}
 query='';searchScroll=null;searchCat=null;moduleEnd=false;
 onlyMissing=!wasOn;
 render();window.scrollTo(0,0);
}
function countNavigationCells(){
 if(!draft||draft.status!=='draft')return [];
 return draft.catalog.flatMap((p,i)=>(globalReview()||query||Flow.catOf(p)===viewCat)&&matchesSearch(p)&&Core().inScope(draft,p)&&matchesReview(p,i,true)?(draft.scope?['qty']:Flow.countFields(p)).map(which=>({id:p.id,i,which})):[]);
}
function scopedForwardReady(id,value){
 if(!draft?.scope||draft.status!=='draft'||order||orderStageWriting||(peerEnabled&&!canCount())||!keypad)return false;
 const product=draft.catalog.find(p=>p.id===id);
 if(!product||!Core().inScope(draft,product))return false;
 requirePeerDraft();
 if(peerEnabled&&!sample&&(peerBase?.localId!==draft.id||peerBase.stage!=='draft'))return false;
 const raw=String(value??'').trim();
 if(raw!==String(draft.items[id].quantity??'').trim()){toast('数量有变化，请重新核对后再继续');return false;}
 if(!raw||/^0+(?:\.0{1,3})?$/.test(raw))return true;
 if(!Flow.isNumericQty(raw)||String(value)!==raw){toast(/\.$/.test(raw)?'数量还没写完':'请核对订货数量，或点待定');return false;}
 if(!Shared.result.validUnit(id,draft.items[id].unit)){toast('请先选择订货单位，或点待定');return false;}
 return true;
}
function confirmDraftQuantity(id,erased=false){
 const r=draft.items[id];
 if(draft.scope&&!r.quantity.trim()&&r.decision!=='skip'){Shared.trace.hint(draft,id,user?.uid,erased?'erased':'next');Core().edit(draft,id,'decision','skip');}
 markSeen(id,true);
}
function nextCell(direction=1){
 if(!draft||draft.status!=='draft')return;
 const scopedNext=!!draft.scope&&direction>0;
 if(scopedNext){
  if(screen!=='count'||field!=='qty'||!scopedForwardReady(draft.catalog[pos].id,draft.items[draft.catalog[pos].id].quantity))return;
 }
 if(!finishTyping()){textMode=false;keypad=true;render();scrollActive();return;}
 const cells=countNavigationCells(),at=cells.findIndex(c=>c.i===pos&&c.which===field),target=cells[at+direction];
 if(at<0)return;
 const id=draft.catalog[pos].id,erased=!!entered?.erased;
 if(leaveCountCell()===false)return;
 if(direction>0&&field==='qty')confirmDraftQuantity(id,erased);
 if(!target){
  moduleEnd=direction>0&&!query&&!globalReview();
  if(scopedNext){keypad=false;textMode=false;}
  persistLocal();render();scrollActive();if(direction>0)toast(scopedNext?'已到本列表最后一项':'已到本列表最后一格');return;
 }
 const previous=pos;
 pos=target.i;field=target.which;moduleEnd=false;
 captureEntered(true);persistLocal();if(previous!==pos)flushCloud();render();scrollActive();
 return target.id;
}
function showCat(cat){
 if((!draft&&!sharedCount())||!cat)return;
 if(readPlain()===false)return;
 if(sharedCount()){if(commitOrderEdit()===false)return;}else if(leaveCountCell()===false)return;
 keypad=false;textMode=false;
 if(!query){searchScroll=null;searchCat=null;}
 onlyMissing=false;
 if(cat===viewCat){moduleEnd=false;render();return;}
 if(!query) catScroll[viewCat]=window.scrollY;
 viewCat=cat;moduleEnd=false;
 render();
 const y=query?0:(catScroll[cat]||0);
 requestAnimationFrame(()=>window.scrollTo(0,y));
}

function unitPicker(p,which){
 const order=screen==='count'&&!sharedCount()?null:globalOrder();
 if(which==='stock'&&Core().stockDefaults[p.id]&&stockUnitOf(p)===Core().stockDefaults[p.id])return '';
 const options=C.units.choices[p.id];if(!options)return '';
 const stock=which==='stock',value=stock?(stockUnitOf(p)):(order?order.units[p.id]:draft?.items[p.id]?.unit);
 const locked=historicalShopOrder()||order?.orderStage==='finalized'||(stock?!canEditStock(p):!order&&!canCount());
 const label=stock?'库存单位':'订货单位';
 return `<label class="unit-picker">${label}<select data-unit="${E(p.id)}" data-field="${which}" aria-label="${E(p.name+' '+label)}" ${locked?'disabled':''}><option value="">请选择</option>${options.map(([u,n])=>`<option value="${E(u)}" ${value===u?'selected':''}>${E(u+' · '+n)}</option>`).join('')}</select></label>`;
}
function selectUnit(id,which,value,approved=false){
 requirePeerDraft();
 if(orderStageWriting)throw Error('正在确认订单状态，请稍后修改');
 const order=screen==='count'&&!sharedCount()?null:globalOrder();
 const p=product(id),stock=which==='stock';
 if(!p||!C.units.choices[id]||!C.units.valid(id,value))throw Error('请选择模板规定的单位');
 if(order?.orderStage==='finalized'||(stock?!canEditStock(p):!order&&!canCount()))throw Error('这项目前只能查看');
 if(order&&!sample&&!member)throw Error('请先登录');
 if((stock?stockShown(p):qtyOf(id))&&!value)throw Error('已有数量，请选择单位；不订请清空订货数量');
 // The gray row may remain available for manual entry, never convert a
 // removed quantity into another unit (even if the picker switches back).
 if(!stock)deletingQty=null;
 if(!stock&&heldPrev[id]&&heldPrev[id].unit!==value)heldPrev[id]={draftId:heldPrev[id].draftId};
 // Do not convert quantities or change inventory when choosing an order unit.
 if(order){if(stock){if(!approved)return afterChoice(ask('修改库存单位','修改单位','确认修改这项实际库存的单位？订货数量不会改变。'),()=>selectUnit(id,which,value,true),render);order.stockUnits={...order.stockUnits,[id]:value};}else order.units[id]=value;orderDirty=true;}
 else{Core().edit(draft,id,stock?'stockUnit':'unit',value);persistLocal();}
 preparedExport=null;render();
}
document.body.addEventListener('change',e=>{
 const id=e.target.dataset?.amendUnit;
 if(id){interactionFeedback.play(e);setAmendment(id,liveAmendInput(currentAmendment(),id)?.raw??currentAmendment()?.changes[id]?.raw??C.textQuantity(order.quantities[id]),e.target.value);return;}
 if(!e.target.dataset?.unit||releaseLocked)return;
 try{if(busy)throw Error('正在保存，请稍后再选择');interactionFeedback.play(e);selectUnit(e.target.dataset.unit,e.target.dataset.field,e.target.value);}
 catch(err){toast(Entry.sheet.message(err));render();}
});

function qtyOf(id){
 const c=currentAmendment()?.changes[id];if(c&&canAmend())return c.raw;
 if(order)return C.textQuantity(order.quantities[id]||0);
 const r=draft?.items[id];
 return r&&r.decision==='order'?r.quantity:'';
}
function requirePeerDraft(){if(historicalShopOrder())throw Error('历史订单只供查阅。请打开门店当前共同单。');if(peerEnabled&&!sample&&!order&&(!peerApi||!peerBase||!peerViewing||cloudConflict))throw Error('请先连接当前共同盘货并核对同步状态');}
function applyQty(id,text,erasedQuantity){
 requirePeerDraft();
 requireDraftItem(id);
 if(orderStageWriting)throw Error('正在确认订单状态，请稍后修改');
 if(!order&&draft?.status==='reviewed')throw Error('请先打开这次盘货对应的云端订单，再修改数量');
 if(order?.orderStage==='finalized')throw Error('订单已定稿，请先解除定稿');
 const prev=qtyOf(id);
 if(!String(text||'').trim()){if(prev){heldPrev[id]={quantity:erasedQuantity||prev,unit:order?order.units[id]:draft.items[id].unit,draftId:order?.id||draft.id};if(!order&&draft?.scope)Shared.trace.hint(draft,id,user?.uid,'erased');}}
 else delete heldPrev[id];
 if(order){
  if(!String(text||'').trim())order.quantities[id]=0;
  else{
   if(!Flow.isNumericQty(String(text).trim()))throw Error('云端订货只能存数字。文字写在盘货的库存格，或把这里改成数字。');
   if(!String(order.units[id]||'').trim())throw Error('这项单位还是空的，不能订');
   order.quantities[id]=C.quantity(String(text).trim());
  }
  if(!sample)orderDirty=true;
 }else if(draft){
  if(!String(text||'').trim())Core().edit(draft,id,'quantity','');
  else{const p=product(id);if(!String(draft.items[id].unit||'').trim())throw Error('请先选择这项的订货单位');Core().edit(draft,id,'quantity',text);}
  markSeen(id);persistLocal();
 }
}
function canEditStock(p){if(historicalShopOrder()||scopeOf())return false;if(screen==='count'&&!sharedCount())return !!p?.hasStock&&canCount()&&draft?.status==='draft';return !!p?.hasStock&&(order?(order.orderStage!=='finalized'&&(sample||['owner','editor'].includes(member?.role))):(canCount()&&draft?.status==='draft'));}
function orderValue(id,which){return which==='stock'?stockShown(product(id)):qtyOf(id);}
function applyOrderValue(id,which,value,options={}){
 requirePeerDraft();
 if(orderStageWriting)throw Error('正在确认订单状态，请稍后修改');
 if(which!=='stock'){applyQty(id,value);return;}
 const p=product(id);
 if(!canEditStock(p))throw Error('这格库存只能查看');
 if(order){const text=String(value).trim();if(text!==''&&!/^\d+(?:\.\d{1,3})?$/.test(text))throw Error('库存须留空或填写数字；留空不是0');if(text!==''&&!stockUnitOf(p))throw Error('请先选择库存单位');stocks[id]=text;order.stockEdits={...order.stockEdits,[id]:text};orderDirty=true;return;}
 reviveStock(p);
 Core().edit(draft,id,'stock',value);
 if(draft.stockText)delete draft.stockText[id];
 if(options.entered)StockRepair.adoptEntered(draft,id,value);
 if(value.trim())markSeen(id);
 persistLocal();
}
function openOrderKey(id,which='qty',approved=false){
 if(historicalShopOrder())throw Error('历史订单只供查阅。请打开门店当前共同单。');
 requireDraftItem(id);
 if(!order&&draft?.status==='reviewed'){toast('请先打开这次盘货对应的云端订单');screen='order';keypad=false;textMode=false;render();return;}
 if(order?.orderStage==='finalized'){toast('订单已定稿，只能查看');return;}
 if(which==='stock'&&!canEditStock(product(id))){toast('这格库存只能查看');return;}
 if(textMode&&readPlain()===false)return;
 // A repeated tap must not select the number again or discard an unfinished decimal.
 if(keypad&&editId===id&&editField===which){blurFind();textMode=false;render();scrollActive();return id;}
 if(editId&&commitOrderEdit()===false)return;
 if(order&&which==='stock'&&screen!=='count'){toast('请到盘货页修改库存');return;}
 if(order&&which==='stock'&&!approved)return afterChoice(ask('修改实际库存','继续修改','确认修改这项实际库存？订货数量不会改变。'),()=>openOrderKey(id,which,true));
 blurFind();
 deletingQty=null;editId=id;editField=which;editRaw=orderValue(id,which);keypad=true;textMode=false;armKeySelection('order',id,which,editRaw);if(!sharedCount()||screen!=='count')screen='order';render();scrollActive();
 return id;
}
function commitOrderEdit(){
 if(!editId)return;
 if(localSaveFailed)persistLocal();
 if(editRaw==='.'||/^\d+\.$/.test(editRaw||'')||order&&unfinishedOrderInput()){toast('数量还没写完');return false;}
 if(!order&&editField==='qty'&&/^\d+(?:\.\d{1,3})?$/.test(editRaw||'')&&Number(editRaw)===0){applyQty(editId,'');editRaw='';toast(Entry.input.zeroMessage(scopeOf()));}
 clearKeySelection();editId=null;editRaw=null;return true;
}
function typeOrderKey(key){
 if(key==='del'&&!editRaw)return true; // Feedback only, keep the original value restorable.
 const next=Entry.input.nextKey(editRaw,key,keySelected('order',editId,editField),Flow.numericFragment);
 if(next===null)return;
 const previousVersion=draft?.contentVersion;
 if(Entry.input.guardZero(key,editField,editRaw,keySelected('order',editId,editField))){toast(scopeOf()?'已保留原数量。不订请删空后点「下一项」，输入小数请先点小数点。':'已保留原数量。取消请点「本次不订」，输入小数请先点小数点。');return;}
 const zero=next==='0'&&editField==='qty';
 const zeroFraction=editField==='qty'&&/^0+\.0+$/.test(next);
 // Consecutive backspaces on 12 or 1.5 remove that quantity, not just
 // the last remaining 1. Never carry this across cells or unit changes.
 if(key==='del'&&editField==='qty'){
  const unit=order?order.units[editId]:draft.items[editId].unit,scope=keySelectionScope();
  if(!deletingQty||deletingQty.id!==editId||deletingQty.unit!==unit||deletingQty.scope!==scope||deletingQty.pending!==editRaw)
   deletingQty={id:editId,unit,scope,quantity:editRaw};
  deletingQty.pending=next;
 }else deletingQty=null;
 try{
  if(zero||next===''&&editField==='qty')applyQty(editId,'',deletingQty?.quantity);
  else if(!order||next===''||(next!=='.'&&!/^\d+\.$/.test(next)&&!zeroFraction))applyOrderValue(editId,editField,next,{entered:key!=='del'});
 }catch(error){
  // A local-backup failure can happen after the draft value was changed.
  // Keep the editor on that actual value so the next digit continues it.
  if(!order&&draft?.contentVersion!==previousVersion){editRaw=zero?'':next;clearKeySelection();render();scrollActive();}
  throw error;
 }
 if(zero){clearKeySelection();editRaw='';toast(Entry.input.zeroMessage(scopeOf()));render();return true;}
 editRaw=next;clearKeySelection();
 render();scrollActive();return true;
}
function cancelLine(id){
 applyQty(id,'');
 clearKeySelection();
 editId=id;editField='qty';editRaw='';keypad=true;textMode=false;render();
}
function restorableQty(id){
 const held=heldPrev[id],unit=order?order.units[id]:draft?.items[id]?.unit;
 if(!held||held.draftId!==(order?.id||draft?.id)||!unit||held.unit!==unit||qtyOf(id)||deferred(id))return '';
 return held.quantity&&Flow.isNumericQty(held.quantity)?held.quantity:'';
}
function restoreLine(id){
 if(editId&&commitOrderEdit()===false)return;
 const quantity=restorableQty(id);
 if(!quantity)return openOrderKey(id);
 applyQty(id,quantity);keypad=textMode=false;render();
}
const Review=Entry.review;
let baseline=null;
function loadReferences(){
 if(!shopLive()||!member||!api?.references||!draft||draft.status!=='draft'||!Orders.period.official(draft.date))return;
 const id=draft.id,day=draft.date,epoch=sessionEpoch;
 if(baseline?.id===id&&baseline.day===day&&baseline.epoch===epoch&&!baseline.failed)return;
 const state=baseline={id,day,epoch,refs:new Map()};
 let timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),6000);});
 state.ready=Promise.race([api.references(day),deadline]).then(records=>{
  if(state!==baseline||sessionEpoch!==epoch)return;
  state.refs=Review.index(records,day);
 }).catch(()=>{state.failed=true;}).then(()=>{
  clearTimeout(timer);
  if(state===baseline&&draft?.id===id&&!order&&!keypad&&!textMode&&!busy&&['order','count'].includes(screen))render();
 });
}
function risks(){
 if(!user||!member||sample)return [];
 if(order?.orderStage==='finalized')return canAmend()?amendmentEntries().map(([id,c])=>Review.changeRisk(id,c)).filter(Boolean):[];
 if(order&&(order.orderStage!=='pending'||historicalShopOrder()))return [];
 const current=currentProgressRecord();
 if(!current||baseline?.epoch!==sessionEpoch||baseline.id!==current.id||baseline.day!==current.date)return [];
 if(order&&(order.date!==current.date||order.id!==current.id))return [];
 const goods=catalog();
 // Pending legacy orders keep the latest inputs separately from their initial snapshot.
 const record=order?{...current,items:Object.fromEntries(goods.map(({id})=>[id,{decision:'order',quantity:qtyOf(id),unit:order.units?.[id]}]))}:current;
 return goods.map(p=>Review.draftRisk(baseline.refs,record,p)).filter(Boolean);
}
const riskName=id=>Flow.largeName(product(id));
function warnings(){return risks().map(r=>product(r.id)).filter(Boolean);}
function reviewPanel(cat){
 const rows=risks().filter(r=>!cat||Flow.catOf(product(r.id))===cat);
 return Review.panel(rows,riskName,E,order?.orderStage!=='finalized');
}
async function checkNumbers(rows,action){
 const before=JSON.stringify(amendmentEntries());
 const ok=await ask('请核对数量',action,Review.summary(rows,riskName)+'\n数量或单位有较大变化，请确认。');
 return ok&&before===JSON.stringify(amendmentEntries());
}
// Read independent group messages from saved revisions. A receipt can never
// finalize an order, clear a supplier discrepancy or change an order snapshot.
let threadLaunch='',threadReading=null,threadRestore=null;
function threadNow(){
 const c=clockAnchor;
 return c?.epoch===sessionEpoch&&c.source==='server'&&!clockErr
  ?c.ms+Math.max(clockTick()-c.tick,Number.isFinite(c.wall)?Date.now()-c.wall:0):Date.now();
}
function threadEligible(){
 return !!(peerEnabled&&!sample&&user?.uid&&member&&member.active!==false&&!releaseLocked&&!isolatedDraft&&order?.orderStage==='finalized');
}
const orderThread=Entry.thread.create({win:window,doc:document,now:threadNow,warning:toast,
 valid:c=>threadEligible()&&sessionEpoch===c.epoch&&user.uid===c.uid&&c.api===api&&order.id===c.id,
 canRead:()=>screen==='order'&&!orderSearchOpen&&!query&&!keypad&&!textMode&&!amendmentCell&&!amendLocked()&&
    !supplierOrderSuperseded()&&!wakeRead&&!returnPanel&&!preparedExport&&!criticalTransfers&&!cloudConflict&&!busy,
 go:(cat,id)=>{
  if(amendLocked()||amendmentCell||supplierOrderSuperseded()){toast('请先核对当前修改');return;}
  showOrderCat(cat);
  requestAnimationFrame(()=>{
   const target=[...document.querySelectorAll('#rows .order')].find(el=>el.dataset.id===id);
   if(!target){toast('该商品已不在本单范围内');return;}
   const top=document.querySelector('.bar')?.getBoundingClientRect().bottom||0;
   window.scrollTo(0,Math.max(0,window.scrollY+target.getBoundingClientRect().top-top-12));
   target.classList.add('thread-located');setTimeout(()=>target.classList.remove('thread-located'),2700);
  });
 }
});
function syncThread(){
 if(!threadEligible()){orderThread.reset();return null;}
 if(supplierOrderSuperseded())return null;
 const archive=historicalShopOrder();
 return orderThread.sync({get storage(){return localStorage;},key:KEY+':'+user.uid+':'+order.id,uid:user.uid,id:order.id,
  epoch:sessionEpoch,order,versions:history,api,archive,launch:!archive&&threadLaunch===order.id,cats:new Set(categories84().map(r=>r[0]))});
}
async function openNoticeThread(tag,result,active){
 const [id,raw]=tag.split('/'),mid=raw.replace(/^amend-/,''),epoch=sessionEpoch,client=api;
 const safe=()=>active()&&epoch===sessionEpoch&&api===client&&shopLive()&&!noticeEditing();
 if(!safe())return false;
 let row=order?.id===id&&history.find(r=>r.mutationId===mid);
 if(!row)row=await client.readRevision(id,mid);
 if(!safe()||!row||row.id&&row.id!==id||row.mutationId!==mid||row.orderStage!=='finalized'||row.updatedBy===user.uid)return false;
 if(!Time.millis(row.updatedAt)||threadNow()>=Time.millis(row.updatedAt)+8*3600000)return 'expired';
 if(result==='draft')return false;
 if(result==='other'){
  // A notification for a finished order is allowed to open only its own
  // read-only view. Never displace an active or unsaved count.
  if(peerLatest?.stage==='draft'||dirtyCount())return false;
  const old=await client.read(id);
  if(!safe()||old.id!==id||old.orderStage!=='finalized'||!completeSupplierDetail(old))return false;
  await openOrder(id);
 }
 if(threadReading?.id===id)await threadReading.task;
 if(!safe()||order?.id!==id||supplierOrderSuperseded())return false;
 const m=syncThread()?.byId.get(mid);
 if(!m)return false;
 return threadNow()>=m.at+8*3600000?'expired':orderThread.open('thread',mid);
}
function rememberReadingPlace(){
 if(!document.elementFromPoint||screen!=='order'||!order||orderSearchOpen||amendmentCell||keypad||!window.scrollY)return;
 const top=document.querySelector('.bar')?.getBoundingClientRect().bottom||0;
 const node=[...document.querySelectorAll('#rows .order')].find(el=>el.getBoundingClientRect().bottom>top+4);
 if(node)threadRestore={id:order.id,cat:orderCat,product:node.dataset.id,y:node.getBoundingClientRect().top-top};
}
function restoreReadingPlace(){
 const p=threadRestore;threadRestore=null;
 if(!p||p.id!==order?.id||p.cat!==orderCat||screen!=='order'||amendmentCell||orderSearchOpen)return;
 const row=[...document.querySelectorAll('#rows .order')].find(el=>el.dataset.id===p.product);
 if(row)window.scrollTo(0,Math.max(0,window.scrollY+row.getBoundingClientRect().top-(document.querySelector('.bar')?.getBoundingClientRect().bottom||0)-p.y));
}
function bossChanges(){
 if(!yellowOn||!order)return [];
 if(peerEnabled&&!sample)return syncThread()?orderThread.listChanges():[];
 const [last,prev]=history;
 return prev&&last&&isOwner()?C.changes(catalog(),prev.quantities,last.quantities,last.units,prev.units):[];
}
function visibleChanges(){const changes=bossChanges();return changes.length?{changes,multiple:changes.some(c=>c.multiple)}:null;}
function changeNote(c){
 const prefix=c.multiple?'期间':'本版';
 if(c.restored)return '期间有变动，现已恢复原数量及单位';
 if(!c.before&&!c.after)return `${prefix}单位 ${c.beforeUnit||'未选'} → ${c.unit||'未选'}`;
 if(!c.before&&c.after)return prefix+'新增订货';
 if(c.before&&!c.after)return prefix+'取消订货';
 return `${prefix}变动 · ${C.textQuantity(c.before)}${c.beforeUnit||''} → ${C.textQuantity(c.after)}${c.unit||''}`;
}
function stockLine(p){if(scopeOf())return '';
 if(!p.hasStock)return '';
 const text=order?String(stocks[p.id]??''):stockShown(p);
 const unit=stockUnitOf(p);
 return String(text).trim()?`库存 ${text}${unit||''}`:'库存没填';
}
function detailLine(p,note){
 const parts=[];
 const small=Entry.labels.small(p);
 if(small)parts.push(small);
 const stock=stockLine(p);
 if(stock)parts.push(stock);
 if(note)parts.push(note);
 return parts.join(' · ');
}
function confirmedOrderRow(p){
 if(!order)return Shared.result.current(draft,p.id)==='已订';
 return orderItemStatus(p.id)==='已订';
}
function orderItemStatus(id){
 const change=canAmend()?currentAmendment()?.changes[id]:null;
 const amount=change?amendAmount(change.raw):order.quantities?.[id];
 if(!Number.isSafeInteger(amount))return '未盘';
 const row={decision:amount===0?'skip':'order',quantity:C.textQuantity(amount),unit:change?change.unit:order.units?.[id]};
 return Shared.result.classify(id,row);
}
function orderedCount(cat){return catalog().filter(p=>Flow.catOf(p)===cat&&confirmedOrderRow(p)).length;}
function shareUrl(){
 if(shopLive())return fixedEntryUrl();
 const url=new URL(location.href);url.hash='';url.search='';
 if(sample){url.searchParams.set('sample','order');}
 else if(order){url.searchParams.set('order',order.id);guardTest(order.id);}
 return url.href;
}
async function shareOrCopy(text,recheck){
 criticalTransfers++;
 try{
 if(navigator.share){try{await navigator.share({text});return 'share';}catch(e){if(e?.name==='AbortError')return;}}
 recheck?.();return await copyOnly(text,recheck);
 }finally{criticalTransfers--;}
}
function confirmedProductEdits(products){
 return Entry.edits.confirmedProductEdits(order,history,products);
}
function productEditHtml(p,entries){
 return Entry.edits.productEditHtml(p,entries,order?.date);
}
function rowsOf(cat,edits=new Map()){
 const changes=new Map(bossChanges().map(c=>[c.id,c]));
 const list=catalog().filter(p=>Flow.catOf(p)===cat);
 const active=[],gray=[];
 for(const p of list){
  const qty=qtyOf(p.id);const changed=changes.get(p.id);
  const typing=editId===p.id||canAmend()&&(amendmentCell===p.id||!!currentAmendment()?.changes[p.id]);
  if(yellowOnly&&changes.size&&!changed&&!typing)continue;
  if(Flow.showsOnOrder(qty)||typing||deferred(p.id))active.push(p);
  else if(edits.has(p.id)||heldPrev[p.id]||(changed&&!changed.after))gray.push(p);
 }
 return {active,gray,changes};
}

function keysHtml(){
 const row=a=>a.map(k=>`<button type="button" data-act="key" data-key="${k}">${k==='del'?'删':k}</button>`).join('');
 return `<div class="keys">${row(['1','2','3'])}${row(['4','5','6'])}${row(['7','8','9'])}${row(['.','0','del'])}</div>`;
}
function canDefer(){return !order&&draft?.status==='draft'&&canCount();}
function deferActive(onAccepted){
 requirePeerDraft();
 if(!canDefer()||orderStageWriting)throw Error('只有当前未定稿盘货可以标为待定');
 const inCount=screen==='count',id=inCount?draft.catalog[pos]?.id:editId;
 if(!id||!draft.items[id])return;
 requireDraftItem(id);
 // Values are already saved on input. Preserve even an unfinished decimal.
 const cells=inCount?countNavigationCells():orderNavigationCells();
 const at=cells.findIndex(c=>c.id===id),target=at<0?null:cells.slice(at+1).find(c=>c.id!==id);
 draft.deferred=draft.deferred||{};draft.deferred[id]=true;
 draft.seen=draft.seen||{};draft.seen[id]=false;draft.items[id].processed=false;
 draft.contentVersion++;entered=null;editId=null;editRaw=null;textMode=false;
 persistLocal();
 let selected;
 if(target)selected=inCount?openCount(target.i,target.which):openOrderKey(target.id,target.which);
 else{keypad=false;moduleEnd=false;render();}
 toast(draft.scope?'已标为待定，可在「未完成」中查看':target?'已标为待定，稍后从「下一个未完成项」找回':'已标为待定，已到本列表最后一个商品');
 onAccepted?.(selected);return selected;
}
function padBar(){return `<div class="padbar"><button type="button" data-act="mode" data-mode="text">文字</button><button type="button" data-act="defer" ${canDefer()?'':'disabled'}>待定</button><button class="fold" type="button" data-act="close">收起</button></div>`;}
function textBar(){return textMode?`<div class="textbar">${reviewSlot()}<button type="button" data-act="mode" data-mode="num">123</button><span>点完成保存并到下一格</span><button class="fold" type="button" data-act="close">收起</button></div>`:'';}
function endNote(where){
 if(!moduleEnd||!draft)return '';
 if(where==='pad'&&(!keypad||textMode))return '';
 if(where==='list'&&keypad&&!textMode)return '';
 const cat=Flow.catOf(draft.catalog[pos])||viewCat;
 return `<button class="endgo" type="button" data-act="endgo">${E(draft.scope?(categories84()[draft.scope.indexOf(cat)+1]?'去'+categories84()[draft.scope.indexOf(cat)+1][2]:'看本次订单'):Flow.endLabel(cat))}</button>`;
}
function navigationButtons(shared,scoped=false){
 const cells=shared?orderNavigationCells():countNavigationCells();
 const at=cells.findIndex(c=>shared?c.id===editId&&c.which===editField:c.i===pos&&c.which===field);
 const label=scoped?'项':'格';
 return `<div class="cell-navigation"><button class="go" type="button" data-act="${shared?'order-prev':'prev'}" ${at<=0?'disabled':''}>上一${label}</button><button class="go" type="button" data-act="${shared?'order-next':'next'}">下一${label}</button></div>`;
}
// A scoped draft has one quantity per product on both screens. Older
// stock/quantity sheets retain their text editor and per-cell navigation.
function draftPad(shared){
 const scoped=!!(shared?scopeOf():draft?.scope);
 const bar=scoped?`<div class="padbar"><button type="button" data-act="defer" ${canDefer()?'':'disabled'}>待定</button><button type="button" class="fold" data-act="close">收起</button></div>`:padBar();
 const cancel=shared&&!scoped&&editField==='qty'?'<div class="step"><button type="button" data-act="zero">本次不订</button></div>':'';
 return `<div class="pad">${reviewSlot()}${bar}${shared?cancel:endNote('pad')}${keysHtml()}${navigationButtons(shared,scoped)}</div>`;
}
function countPad(){return draftPad(false);}
function orderPad(){return draftPad(true);}
function scrollActive(){
 const row=document.querySelector('.line.on, .order.on');if(!row)return;
 const anchor=document.querySelector('.bar')||document.querySelector('.textbar')||document.querySelector('.banner');
 const topLimit=anchor.getBoundingClientRect().bottom+6;
 if(textMode){
  const vv=window.visualViewport;
  const visibleBottom=(vv?vv.offsetTop+vv.height:innerHeight)-12;
  const r=row.getBoundingClientRect();
  if(r.top>topLimit+2)window.scrollBy(0,r.top-topLimit);
  const r2=row.getBoundingClientRect();
  if(r2.bottom>visibleBottom)window.scrollBy(0,r2.bottom-visibleBottom);
  const r3=row.getBoundingClientRect();
  if(r3.top<topLimit)window.scrollBy(0,r3.top-topLimit);
  return;
 }
 const pad=document.querySelector('.pad');
 const bottomLimit=pad?pad.getBoundingClientRect().top-8:innerHeight-70;
 const r=row.getBoundingClientRect();
 if(r.bottom>bottomLimit)window.scrollBy(0,r.bottom-bottomLimit);
 const r2=row.getBoundingClientRect();
 if(r2.top<topLimit)window.scrollBy(0,r2.top-topLimit);
}

// Native search keyboard uses the visual viewport; never replace/focus the input
// here, so Chinese/Korean composition and the caret survive result updates.
function scrollSearch(alignResults=false){
 requestAnimationFrame(()=>{
  const find=document.getElementById('find');
  if(!find||document.activeElement!==find)return;
  const search=document.querySelector('.search');if(!search)return;
  const vv=window.visualViewport;
  const visibleTop=vv?vv.offsetTop:0;
  const visibleBottom=visibleTop+(vv?vv.height:innerHeight);
  const anchor=document.querySelector('.bar')||document.querySelector('.banner');
  // Replacing a long order with a short result list must not inherit its old
  // scroll offset. Align the results, not the sticky input or document top:
  // a supplier preview may sit above the bar. Keep the input/caret untouched.
  if(alignResults){
   const rows=document.getElementById('rows');
   if(rows){
    const rect=anchor?.getBoundingClientRect();
    const stickyTop=anchor&&typeof window.getComputedStyle==='function'?parseFloat(window.getComputedStyle(anchor).top):NaN;
    // A short result list can temporarily push its sticky bar above the
    // viewport (the parent content box has shrunk). Its current bottom is
    // therefore not a reliable target. Use the declared sticky top + height.
    const anchorBottom=rect?(Number.isFinite(stickyTop)?stickyTop+(rect.height??rect.bottom-rect.top):rect.bottom):visibleTop;
    const top=Math.max(visibleTop,anchorBottom)+8;
    const delta=rows.getBoundingClientRect().top-top;
    if(Math.abs(delta)>2)window.scrollBy(0,delta);
    return;
   }
  }
  // The sticky search already follows the viewport; scrolling it toward its own parent bottom would jump.
  if(anchor?.contains?.(search))return;
  const anchorBottom=anchor?anchor.getBoundingClientRect().bottom:visibleTop;
  const target=Math.max(visibleTop,Math.min(anchorBottom,visibleBottom-160))+8;
  const delta=search.getBoundingClientRect().top-target;
  if(Math.abs(delta)>2)window.scrollBy(0,delta);
 });
}

function blurFind(){
 const find=document.getElementById('find');
 if(find&&document.activeElement===find)find.blur();
}
function skipAct(){skipActUntil=Date.now()+450;}
function actSkipped(){return Date.now()<skipActUntil;}
function searchBar(placeholder){
 return `<div class="search${query?' hasq':''}"><div class="findwrap"><input class="find" id="find" placeholder="${placeholder}" value="${E(query)}" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off"><button class="clear" type="button" data-act="clear-find" aria-label="清空" tabindex="-1">✕</button></div><button class="cancel" type="button" data-act="cancel-find">${screen==='order'?'返回订单':'取消'}</button></div>`;
}
function orderSearchIdentity(){return `${sessionEpoch}:${order?.id||peerBase?.orderId||draft?.id||''}`;}
function resetOrderSearch(){orderSearchOpen=false;searchContext=null;searchComposing=false;}
function orderSearchEntry(){
 return '<button class="order-search-entry" type="button" data-act="open-order-search" aria-label="搜索本单商品"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><span>搜索本单商品 · 可连续输入多个</span></button>';
}
function openOrderSearch(){
 if(screen!=='order'||orderSearchOpen)return;
 if(textMode&&readPlain()===false)return;
 if(commitOrderEdit()===false)return;
 rememberSearchOrigin();amendmentCell=null;
 keypad=false;textMode=false;query='';orderSearchOpen=true;searchContext=orderSearchIdentity();
 blurFind();render();window.scrollTo(0,0);
 // Stay in the initiating gesture so the phone can open its native keyboard.
 const find=document.getElementById('find');wantFind=true;find?.focus({preventScroll:true});
}
function recordOrderSearch(){
 if(!orderSearchOpen||!query.trim())return;
 searchActivity.record(query,catalog().filter(matchesSearch).map(p=>p.id));
}
function submitOrderSearch(term){
 if(!orderSearchOpen||searchComposing)return;
 if(textMode&&readPlain()===false)return;
 if(commitOrderEdit()===false)return;
 keypad=false;textMode=false;
 if(typeof term==='string')query=term;
 recordOrderSearch();blurFind();render();
 requestAnimationFrame(()=>window.scrollTo(0,0));
 return true;
}
function searchHotCard(p,index,orderedOnly){
 const stock=stockShown(p),stockUnit=stockUnitOf(p);
 const qty=qtyOf(p.id),unit=order?(currentAmendment()?.changes[p.id]?.unit??order.units[p.id]):(draft?.items[p.id]?.unit||p.unit||'');
 const inventory=!p.hasStock?'库存：无需盘库':String(stock).trim()?`库存：${stock}${stockUnit||''}`:'库存：未填写';
 const outcome=!order&&draft?Shared.result.current(draft,p.id):null;
 const quantity=order?.orderStage==='finalized'?'订货：'+finalQuantityDisplay(p).label:
  outcome==='待定'?(qty?(draft.scope?'待定 · 保留原值 ':'待定 · 订货：')+qty+(unit||''):'订货：待定'):
  confirmedOrderRow(p)?`订货：${qty}${unit||''}`:
  outcome==='未盘'&&qty?'订货：待核对':
  !order&&!seen(p.id)&&outcome!=='不订'?(draft?.scope?'订货：未盘':'订货：未填写'):'订货：不订';
 const cat=CATS.find(c=>c[0]===Flow.catOf(p));
 return `<button type="button" class="search-hot-card" data-act="hot-find" data-id="${E(p.id)}">${orderedOnly?'':'<span class="hot-rank'+(index<3?' leading':'')+'">'+(index+1)+'</span>'}<span class="hot-product">${Flow.progressNameHtml(p,progressSeen(p.id),E)}<small class="hot-supplier">${E(cat?.[2]||'')}${Entry.labels.small(p)?' · '+E(Entry.labels.small(p)):''}</small><span class="hot-stock">${E(inventory)}</span><span class="hot-quantity">${E(quantity)}</span></span></button>`;
}
function orderSearchHome(){
 const products=catalog(),byId=new Map(products.map(p=>[p.id,p]));
 const ranked=searchActivity.ranked(products.map(p=>p.id),8);
 const ordered=products.filter(confirmedOrderRow);
 const orderedOnly=!ranked.length&&ordered.length>0;
 const picks=orderedOnly?[...ordered.filter(p=>Flow.catOf(p)===orderCat),...ordered.filter(p=>Flow.catOf(p)!==orderCat)].slice(0,8):ranked.map(x=>byId.get(x.id));
 const saved=searchActivity.history();
 const note=orderedOnly?'暂无商品热搜记录 · 本单已订 '+ordered.length+' 样，显示 '+picks.length+' 样':
  ranked.length?'本机近30天 · 最近常搜的商品更靠前':'暂无商品热搜记录，搜过的商品会出现在这里。';
 const storage=searchActivity.status().persistent?'搜索记录仅保存在这部设备。':'当前无法保存搜索记录，关闭页面后可能丢失。';
 return `<section class="search-hot" aria-labelledby="hot-title"><div class="search-section-title"><h2 id="hot-title">${orderedOnly?'本单已订':'川川香热搜榜'}</h2><span class="search-local-badge">${orderedOnly?'当前分类优先':'本机热搜'}</span></div><p class="search-section-note">${note}</p>${picks.length?`<div class="search-hot-grid">${picks.map((p,i)=>searchHotCard(p,i,orderedOnly)).join('')}</div>`:''}</section><section class="search-history" aria-labelledby="history-title"><div class="search-section-title"><h2 id="history-title">搜索历史</h2>${saved.length?'<button class="clear-history" type="button" data-act="clear-history" aria-label="清空搜索历史"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/></svg><span>清空</span></button>':''}</div>${saved.length?`<div class="search-history-chips">${saved.map(x=>`<button class="history-chip" type="button" data-act="history-find" data-query="${E(x.query)}">${E(x.query)}</button>`).join('')}</div>`:'<p class="search-section-note">还没有搜索历史。</p>'}<p class="search-privacy-note">${storage}</p></section>`;
}
function orderSearchRows(){
 if(!query)return orderSearchHome();
 const n=catalog().filter(matchesSearch).length;
 return `<p class="search-result-note" role="status">搜到 ${n} 种商品 · ${E(searchScope())}</p>${searchHits()}`;
}
function orderSearchHtml(){
 return `<section id="order-search-page" class="order-search-page" aria-label="订单搜索"><div class="bar search-hub-bar"><div class="search search-hub-header${query?' hasq':''}"><button class="search-back" type="button" data-act="cancel-find" aria-label="返回订单"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><div class="findwrap"><input class="find" id="find" aria-label="搜索商品" placeholder="大葱腐竹虾丸，可一起搜" value="${E(query)}" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off"><button class="clear" type="button" data-act="clear-find" aria-label="清空" tabindex="-1">✕</button></div><button class="search-submit" type="button" data-act="submit-search">搜索</button></div><div id="search-order-status">${pinnedStatusHtml()}</div><div id="search-edit-tools">${textBar()}</div></div><div id="rows">${orderSearchRows()}</div><div id="search-pad">${sharedPadHtml()}</div></section>`;
}
function repaintOrderSearch(){
 // Keep #find connected through peer/autosave renders, including active IME
 // composition. Refocusing a replacement would lose the keyboard/caret.
 const rows=document.getElementById('rows');if(rows)rows.innerHTML=orderSearchRows();
 const sync=document.getElementById('search-order-status');if(sync)sync.innerHTML=pinnedStatusHtml();
 const edit=document.getElementById('search-edit-tools');if(edit)edit.innerHTML=textBar();
 const pad=document.getElementById('search-pad');if(pad)pad.innerHTML=sharedPadHtml();
 const find=document.getElementById('find');
 if(find&&!searchComposing&&find.value!==query)find.value=query;
 document.querySelector('.search')?.classList.toggle('hasq',!!query);
}
function rememberSearchOrigin(){
 if(searchCat==null)searchCat=screen==='order'?orderCat:viewCat;
 if(searchScroll==null)searchScroll=window.scrollY;
}
function refreshDraftProgress(){
 if(!draft||order||draft.status!=='draft')return;
 if(screen==='count'){
  syncCatButtons();
  const gap=document.querySelector('.gap-actions');if(gap)gap.innerHTML=countGapButtons();
 }else if(screen==='order'){
  const dock=document.querySelector('[data-draft-progress]');if(dock)dock.innerHTML=draftDockContent();
  const cats=document.querySelector('.bar .cats');if(cats)cats.outerHTML=orderCats();
 }
}
function syncCatButtons(){
 const box=document.querySelector('.bar .cats');
 if(box&&screen==='count')box.innerHTML=catButtonsHtml();
}
function paintRows(alignResults=false){
 document.body.classList.toggle('count-search',screen==='count'&&!!query);
 const box=document.getElementById('rows');
 if(box)box.innerHTML=screen==='count'?countRows():(orderSearchOpen?orderSearchRows():(query?searchHits():orderPane()));
 if(screen==='count')syncCatButtons();
 const wrap=document.querySelector('.search');
 if(wrap)wrap.classList.toggle('hasq',!!query);
 scrollSearch(alignResults);
}
function clearFind(){
 if(textMode&&readPlain()===false)return;
 if(orderEditing()&&commitOrderEdit()===false)return;
 if(screen==='count'&&!sharedCount()&&leaveCountCell()===false)return;
 keypad=false;textMode=false;
 // Deliberately clearing an unfinished composition must discard that text;
 // its blur/compositionend event must not put the old query back.
 if(orderSearchOpen&&searchComposing){searchComposing=false;blurFind();}
 query='';
 render();
 const find=document.getElementById('find');
 wantFind=true;
 if(find)find.focus({preventScroll:true});
 scrollSearch(true);
}
function cancelFind(){
 const y=searchScroll;
 const cat=searchCat;
 if(textMode&&readPlain()===false)return;
 if(orderEditing()&&commitOrderEdit()===false)return;
 if(screen==='count'&&!sharedCount()&&leaveCountCell()===false)return;
 recordOrderSearch();resetOrderSearch();
 searchScroll=null;searchCat=null;wantFind=false;
 keypad=false;textMode=false;editId=null;editRaw=null;
 if(cat){if(screen==='order')orderCat=cat;else viewCat=cat;}
 blurFind();
 query='';
 render();
 if(y!=null)requestAnimationFrame(()=>window.scrollTo(0,y));
}
function openFromRow(b){
 if(b.dataset.act==='open'){
  const id=b.dataset.id;
  const i=id&&draft?Flow.indexById(draft.catalog,id):Number(b.dataset.i);
  if(!(i>=0))return;
  return openCount(i,b.dataset.field);
 }
 const id=b.dataset.id;
 if(b.dataset.search==='true'){recordOrderSearch();return openOrderKey(id,b.dataset.field||'qty');}
 const p=product(id);if(p)orderCat=Flow.catOf(p);
 query='';searchScroll=null;searchCat=null;
 if(draft&&!order&&!Flow.showsOnOrder(qtyOf(id)))draft.added={...draft.added,[id]:true};
 return openOrderKey(id);
}
function spokenNameHtml(p,showProgress=false){
 const done=showProgress&&progressSeen(p.id);
 const name=Entry.labels.name(p,E,showProgress,done);
 if(canAmend())return '<button class="spoken-name" type="button" data-act="amend-name" data-id="'+E(p.id)+'" aria-label="修改'+E(Flow.largeName(p))+'的订货数量">'+name+'</button>';
 const label='播报'+Flow.largeName(p)+(showProgress?'，'+(done?'已盘':'未盘'):'');
 return productSpeech.settings().enabled?`<button class="spoken-name" type="button" data-act="speak-product" data-id="${E(p.id)}" aria-label="${E(label)}">${name}</button>`:name;
}
function performProductAction(action,event){
 interactionFeedback.stopKeypad?.();
 // Every explicit way of selecting a product returns its accepted destination.
 // Failed validation and list boundaries return nothing, so they cannot announce
 // a product that was never selected. Background/programmatic movement is silent.
 productSpeech.stopHold?.();
 const target=action();
 // Announce an accepted destination only. Stock changes require a decision
 // first. Normal navigation, copying and sharing stay in the original gesture.
 function announce(id){
  const p=id&&product(id);
  if(p){
   if(keypad||amendmentCell)interactionFeedback.prepareKeypad?.(event);
   productSpeech.speak(Flow.largeName(p),event);
  }
  interactionFeedback.play(event);
  return id;
 }
 return target?.then?target.then(id=>id?announce(id):undefined):announce(target);
}
function activateProduct(b,event){
 const navigate=productNavigationAction(b);
 return performProductAction(navigate||(()=>b.dataset.act==='speak-product'?b.dataset.id:openFromRow(b)),event);
}
function productNavigationAction(b){
 switch(b.dataset.act){
  case 'review-gap':return ()=>{
   onlyMissing=false;screen='count';query='';const i=firstGap();if(i<0){render();return;}
   viewCat=Flow.catOf(draft.catalog[i]);return openCount(i,'stock');
  };
  case 'amend-open':case 'amend-name':return ()=>{
   const a=currentAmendment(),id=b.dataset.id;if(!a||a.saving||!canAmend())return;
   blurFind();amendReplace=/^\d+(?:\.\d{1,3})?$/.test(qtyOf(id));amendmentCell=id;
   amendInput={owner:a,id,raw:qtyOf(id),base:a.changes[id]?.base||confirmedAmount(id)};render();return id;
  };
  case 'next':return ()=>nextCell();
  case 'prev':return ()=>nextCell(-1);
  case 'order-next':return ()=>advanceOrder();
  case 'order-prev':return ()=>advanceOrder(-1);
  case 'defer':return ()=>deferActive();
  case 'next-gap':return ()=>{
   if(allSeen()){if(draft?.scope)orderCat=draft.scope[0];tryLeave('order');return;}
   const i=firstGap();if(i<0)return;
   query='';const cat=Flow.catOf(draft.catalog[i]);
   if(cat!==viewCat){catScroll[viewCat]=window.scrollY;viewCat=cat;}
   moduleEnd=false;return openCount(i,'stock');
  };
  case 'warn':return ()=>{
   const p=product(b.dataset.id);
   if(!p||!risks().some(r=>r.id===p.id)||order?.orderStage==='finalized')return;
   query='';
   if(screen==='count'&&!order)return openCount(draft.catalog.findIndex(row=>row.id===p.id),'qty');
   orderCat=Flow.catOf(p);
   return openOrderKey(p.id);
  };
  case 'hot-find':return ()=>{
   const p=product(b.dataset.id);
   if(p&&submitOrderSearch(Flow.largeName(p))===true)return p.id;
  };
  default:return null;
 }
}
function productTapTarget(target){return target.closest('[data-act="open"],[data-act="edit"]')||target.closest('[data-act="speak-product"]')||target.closest('[data-act="hot-find"]');}
function render(){
 if(!threadEligible())orderThread.reset();
 else if(!supplierOrderSuperseded())syncThread();
 // Until the first auth observation and the live member lookup complete,
 // a missing member is inconclusive. No tab may expose a login substitute.
 if(entryPhase==='waiting'||entryPhase==='retry'||entryPhase==='denied')return;
 if(screen!=='more'||isolatedDraft)resetMoreSettings();
 const windowChanged=paintedAmendBlock!==amendmentBlock();paintedAmendBlock=amendmentBlock();
 if(isolatedDraft){app.innerHTML=localOnlyHtml();return;}
 const scope=scopeOf();document.body.classList.toggle("qty-only",!!scope);if(scope){if(!scope.includes(viewCat))viewCat=scope[0];if(!scope.includes(orderCat))orderCat=scope[0];}
 const findFocused=document.activeElement?.id==='find';
 const active=document.activeElement,focusedAmend=active?.dataset?.amendQty;
 const caret=focusedAmend?[active.selectionStart,active.selectionEnd]:null;
 if(orderSearchOpen&&(screen!=='order'||searchContext!==orderSearchIdentity())){
  resetOrderSearch();query='';searchScroll=null;searchCat=null;
 }
 orderEdited();
 document.body.classList.toggle('amending-order',amendLocked());
 document.body.classList.toggle('key-open',keypad&&!textMode||!!amendmentCell&&canAmend());
 document.body.classList.toggle('text-mode',!!textMode);
 document.body.classList.toggle('count-search',screen==='count'&&!!query);
 document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===screen));
 const outdated=screen!=='more'&&order?.orderStage==='finalized'&&supplierOrderSuperseded();
 const liveFinal=matchingFinal()&&(!order||outdated);
 const loadingCard=screen!=='more'&&liveFinal&&!heldAmendment()&&!cloudConflict;
 const html=screen!=='more'&&firstRead?.client===peerApi&&shopLive()
  ? returnPanel&&!firstRead.failed?'':'<div class="card"><h2>门店当前单</h2><p>'+(firstRead.failed?'暂未核实当前订单，本机记录仍保留。':'正在核对最新订单')+'</p>'+
   (firstRead.failed&&!returnPanel?'<button class="primary" type="button" data-act="wake-retry">重新核对</button>':'')+'</div>'
  : loadingCard?finalDetailCard()
  : screen!=='more'&&heldAmendment()
  ? '<div class="card"><h2>订单已变化，本机修改未提交</h2><p>请先记下要核对的内容。放弃后可打开当前盘货，这些数量不会自动转入新单。</p>'+amendmentSummary()+'</div>'
  : outdated
  ? '<div class="card"><h2>当前盘货已更新</h2><p>新版载入后即可查看数量。若等待后仍未显示，请重新读取。</p><button type="button" class="primary" data-act="peer-current">重新读取当前盘货</button></div>'
  : screen==='count'?countHtml():screen==='order'?orderHtml():moreHtml();
 const inSearch=orderSearchOpen&&html.startsWith('<section id="order-search-page"');
 document.body.classList.toggle('order-search',inSearch);
 if(inSearch&&!windowChanged&&document.getElementById('order-search-page')){repaintOrderSearch();if(canAmend())refreshAmendmentControls();}
 else app.innerHTML=html;
 if(orderSearchOpen&&!inSearch&&!outdated){resetOrderSearch();query='';searchScroll=null;searchCat=null;}
 if(textMode){
  const input=document.querySelector('input.plain');
  if(input){input.focus({preventScroll:true});const n=input.value.length;try{input.setSelectionRange(n,n);}catch(e){}}
 }
 if(focusedAmend&&amendmentCell===focusedAmend){
  const input=document.querySelector('[data-amend-qty]');
  if(input?.dataset.amendQty===focusedAmend&&!input.disabled){input.focus({preventScroll:true});input.setSelectionRange(...caret);}
 }
 if(findFocused)document.getElementById('find')?.focus({preventScroll:true});
 if(keypad||textMode)scrollActive();
 if(screen==='order'&&order?.orderStage==='finalized'){noticeCleanupSignal();orderThread.painted();}
 if(returnPanel)updateReturnPanel();
 paintUpdate();
 updater?.prepare();
}
function orderStageLabel(){return order?.orderStage!=='finalized'?'未定稿':amendLocked()?'已确认 · 修改尚未保存':shopLive()?'已定稿':'已定稿 · 可复制或分享';}
function currentStageText(){
 const shown=shopLive()&&peerLatest&&(order?order.id===peerLatest.orderId&&order.mutationId===peerLatest.mutationId:draft?.id===peerLatest.localId);
 if(order)return sample?'样例 · 不会写入云端':`${shown?'':E(recordDate(order))+' · '}${orderStageLabel()} · 第 ${order.revision} 版 · ${order.updatedByName?E(order.updatedByName)+'提交':'提交人未记录'}`;
 return draft?`${shown?'':E(draftDate(draft))+' · '}${draft.status==='reviewed'?'已复核 · 尚未打开对应云端订单':(peerEnabled?(peerApi&&peerViewing&&peerBase?.localId===draft.id&&cloudReady&&!cloudConflict&&!localSaveFailed&&!localConflict&&!peerConflict&&cloudPhase!=='failed'&&!(typeof navigator!=='undefined'&&navigator.onLine===false)?'共同盘货中':'本机盘货 · 尚未确认同步'):'盘货中 · 提交后老板娘才能查看')}`:'';
}
function pinnedStatusHtml(head=currentStageText()){
 const saved=order&&!sample?`<div class="backup-status" role="status">${E((amendLocked()?'本机正在修改已确认的订单':'')||orderSaveMessage()||(dirtyCount()?'有修改，等待保存到云端':'已读取云端订单'))}</div>`:backupStatusHtml();
 const older=order&&(shopLive()||entryOrderId()===order.id)&&peerLatest?.orderId&&peerLatest.orderId!==order.id;
 const activeDate=shopLive()&&peerLatest&&!older?
  '<strong class="shop-order-date"><span>'+(archivedOrder()?'旧单存档':'当前共同单')+' · '+E(readableDay(peerLatest.date||peerLatest.draft?.date))+'</span>'+
  '<span>'+(peerLatest.stage==='finalized'?'已定稿':'盘货中')+' · '+headTimeHtml(peerLatest)+'</span></strong>':'';
 const historyNote=archivedOrder()&&!older?'<div class="archive-hint">旧单只供查阅。请在“更多”里新建空白盘货。</div>':older?'<div class="alert" role="status">正在看历史订单 '+E(recordDate(order))+' · 当前共同单 '+E(peerLatest.date||peerLatest.draft?.date||'')+' · '+headTimeHtml(peerLatest)+' <button type="button" class="ghost" data-act="peer-current">打开当前盘货</button></div>':'';
 return `${activeDate}${historyNote}${saved}<p class="muted count-stage">${scopeOf()?E(categories84().map(c=>c[2]).join("、"))+" · ":""}${head}</p>`;
}
function countColumns(){if(scopeOf())return '<div class="count-columns"><span>商品</span><span>订货</span></div>';return `<div class="count-columns"><span>商品</span><span>库存</span><span>订货</span></div>`;}
function peerLoginHtml(){return `<div class="card"><h1>登录后共同盘货</h1><p>每人用自己的账号盘货，盘完确认整单。</p><p>${E(status)}</p><button class="primary" type="button" data-act="tab" data-tab="more">去登录</button></div>`;}
function heldCount(){return catalog().filter(p=>deferred(p.id)).length;}
function countGapButtons(){
 const remaining=catalog().filter(p=>!seen(p.id)).length;
 return `<button class="gap ${allSeen()?'primary':''}" type="button" data-act="next-gap">${allSeen()?'看订单':'下一个未完成项'}</button><button class="gap" type="button" aria-pressed="${onlyMissing}" data-act="scope-filter">${onlyMissing?'显示全部':'未完成 · '+remaining}</button>`;
}
function countHtml(){
 if(peerEnabled&&!sample&&!canCount())return peerLoginHtml();
 if(sharedCount())return `<div class="bar">${pinnedStatusHtml()}${textBar()}<div class="cats">${catButtonsHtml()}</div>${searchBar('可连搜多种：大葱腐竹虾丸')}${countColumns()}</div><div id="rows">${countRows()}</div>${sharedPadHtml()}${dockHtml()}`;
 if(!canCount())return `<div class="card"><h1>请先打开订单</h1><p>打开已提交订单后，定稿前可修改库存和订货数量。</p><button class="primary" type="button" data-act="goto-order">去订单</button></div>`;
 try{ensureDraft();}catch(e){toast(Entry.sheet.message(e));}
 if(!draft)return `<div class="card">${backupStatusHtml()}<p>原内容仍保留。请下载备份后再处理，不要清除网站数据。</p></div>`;
 return `<div class="bar">${pinnedStatusHtml()}${countNotice()}<div class="cats">${catButtonsHtml()}</div>${textBar()}<div class="gap-actions">${countGapButtons()}</div>${globalReview()?'':searchBar('可连搜多种：大葱腐竹虾丸')}${countColumns()}</div><div id="rows">${countRows()}</div>${keypad&&!textMode?countPad():''}`;
}
function catButtonsHtml(){
 const products=catalog();
 const counts=query?Flow.searchHitCounts(products,matchesSearch):null;
 return categories84().map(([cat,short])=>{
  const n=counts&&cat!==viewCat?(counts[cat]||0):0;
  const group=products.filter(p=>Flow.catOf(p)===cat);
  const done=!sharedCount()?seenIn(cat):scopeOf()?group.filter(p=>progressSeen(p.id)).length:group.length;
  return `<button type="button" data-act="jumpcat" data-cat="${cat}" class="${viewCat===cat?'on':''}">${short} ${done}/${group.length}${n?`<small class="found">搜到${n}</small>`:''}</button>`;
 }).join('');
}
function countCell(p,i,which){
 const on=keypad&&pos===i&&field===which;
 const state=draftCellStatus(p,which,on);
 const unit=which==='stock'?stockUnitOf(p):countUnit(p);
 const suffix=state?'':`<span class="cell-unit">${E(unit||'单位未定')}</span>`;
 const aria=state?'订货 '+state:cellLabel(p,which);
 if(draft?.status==='reviewed'){
  const value=state?draftStatusHtml(state):'<b>'+E(cellText(p,which))+'</b>';
  return `<div class="cell unit-cell" aria-label="${E(aria+'，只读')}" aria-disabled="true">${value}${suffix}</div>`;
 }
 const inner=state?draftStatusHtml(state):on&&textMode?`<input class="plain" value="${E(cellRaw(p,which))}" enterkeyhint="done" maxlength="40" autocomplete="off" autocapitalize="off">`:keypadValueHtml(cellRaw(p,which),on,'count',p.id,which);
 const cell=`<div class="cell unit-cell ${on?'on':''}" data-act="open" data-id="${E(p.id)}" data-i="${i}" data-field="${which}" role="button" aria-label="${E(aria)}">${inner}${suffix}</div>`;
 return C.units.choices[p.id]?`<div class="search-cell">${cell}${unitPicker(p,which)}</div>`:cell;
}
function countRows(){
 const summary=query?`<p class="search-result-note" role="status">搜到 ${catalog().filter(matchesSearch).length} 种商品 · ${E(searchScope())}</p>`:'';
 if(sharedCount())return summary+searchHits(true);
 let html='',n=0;
 const shown=Flow.visibleCountIndexes(draft.catalog,query||globalReview()?null:viewCat,matchesSearch,keypad?pos:-1);
 for(const i of shown){
  const p=draft.catalog[i];if(!Core().inScope(draft,p)||!matchesReview(p,i,keypad))continue;
  n++;
  const on=keypad&&pos===i;
  const hint=p.name==='고수'?'<p class="warn">香菜：再看一次冰箱。</p>':String(p.name).startsWith('감자수제비')?'<p class="warn">土豆面片按大包记，1大包＝2小包。</p>':'';
  const fields=draft.scope?['qty']:Flow.countFields(p);
  html+=`<div class="line ${fields.includes('stock')?'':'nostock'} ${Flow.stripe(n-1)} ${on?'on':''} ${seen(p.id)?'seen':''}" data-row="${i}"><button class="who" type="button" data-act="open" data-id="${E(p.id)}" data-i="${i}">${Entry.labels.title(p,E,seen(p.id))}${deferredBadge(p.id,!on)}${globalReview()?'<small>'+E(Flow.NAMES[Flow.catOf(p)])+'</small>':''}</button>${fields.includes('stock')?countCell(p,i,'stock'):''}${countCell(p,i,'qty')}</div>${hint}`;
 }
 if(!n) html='<p class="muted">'+(globalReview()?'本次盘货已全部完成。':emptySearchMessage())+'</p>';
 return (!keypad&&!globalReview()&&!query?reviewPanel(viewCat):'')+(globalReview()?'<p class="muted" role="status">'+E(searchScope())+' · 未完成清单'+(heldCount()?' · 待定 '+heldCount()+' 项':'')+'</p>':summary)+html+(globalReview()?'':endNote('list'));
}
function orderHtml(){
 const content=orderContentHtml();
 return (orderSearchOpen&&content.startsWith('<section id="order-search-page"')?'':exportPanel())+content;
}
function orderContentHtml(){
 if(peerEnabled&&!sample&&!canCount())return peerLoginHtml();
 const link=new URLSearchParams(location.search).get('order');
 // Reopening a shared finalized order turns it back into a draft. Keep that
 // authenticated draft visible on this same URL; it is not a logout.
 const linkedSharedDraft=peerEnabled&&member&&peerViewing&&peerBase?.stage==='draft'&&peerBase.orderId===link&&draft?.id===peerBase.localId;
 if(link&&!order&&!sample&&!linkedSharedDraft){
  if(member)return `<div class="card"><h1>这份订单尚未打开</h1><p>${E(status)}</p><p>你仍处于登录状态。请从“更多 → 查订单”重新打开这份订单。</p><button class="primary" type="button" data-act="tab" data-tab="more">查订单</button></div>`;
  return `<div class="card"><h1>登录后看这份订单</h1><p>${E(status)}</p><button class="primary" type="button" data-act="tab" data-tab="more">去登录</button></div>`;
 }
 if(!peerEnabled&&member?.role==='editor'&&!order&&!sample)return '<div class="card"><h1>还没有打开已提交订单</h1><p>请到“更多 → 查订单”查看最新订单，或按日期查找。</p></div>';
 if(!order&&!draft)return `<div class="card"><h1>还没有打开订单</h1><p>${canCount()?'先在盘货里过一遍。':'请用大伟发来的链接打开。'}</p></div>`;
 if(!order&&draft)return draftOrderHtml();
 const head=currentStageText();
 return orderShell(head,dockHtml());
}
function draftDockContent(save=''){
  const missing=catalog().filter(p=>!seen(p.id)),held=missing.filter(p=>deferred(p.id)).length;
  const resultCounts=categories84().map(([cat,short])=>[short,orderedCount(cat)]);
  const totals=resultCounts.map(([short,n])=>short+(n?' '+n:'不订'));
  const count=resultCounts.reduce((sum,[,n])=>sum+n,0);
  const note=missing.length?'已盘 '+(catalog().length-missing.length)+'/'+catalog().length+' · '+(missing.length-held)+' 项未盘'+(held?' · '+held+' 项待定':''):'本次订 '+count+' 种 · '+totals.join(' · ');
  const blocked=finalizeBlock();
  return '<p>'+E(note)+'</p>'+save+(missing.length?'<button class="primary" data-act="review-gap">去核对剩余 '+missing.length+' 项</button>':'<span data-confirm-network '+(blocked?'':'hidden')+'>'+E(blocked)+'</span><button class="primary" data-act="confirm" '+(busy||blocked?'disabled':'')+'>确认整单</button>');
}
function finalDetailCard(){
 const pending=currentDetail()||wakeRead?.client===peerApi;
 const retry=!pending&&(!returnPanel||returnPanel.client!==peerApi);
 // No submit or manual open action is valid once the shared head is final.
 return '<div class="card" data-final-detail><h2>'+E(peerLatest.date)+' · 已定稿</h2>'+
  (pending?'':'<p>商品明细暂未读到，无需再次提交。</p>')+
  (retry?'<button class="primary" type="button" data-act="wake-retry">重新核对</button>':'')+'</div>';
}
function draftOrderHtml(){
 if(matchingFinal())return finalDetailCard();
 if(shopLive()&&draft.status==='reviewed')return '<div class="card"><h2>云端订单尚未打开</h2><p>本机记录仍保留，请先核对云端状态。</p><button type="button" class="primary" data-act="wake-retry">重新核对</button></div>';
 if(draft.status==='reviewed')return `<div class="card"><h2>${E(draftDate(draft))} · 云端订单尚未打开</h2><p>这份盘货已完成本机复核，当前尚未读到对应的云端订单。请打开云端订单后修改数量；本机记录仍保留。</p><p>${E(status)}</p><button class="primary" data-act="resume-order">打开这次盘货的云端订单</button><p>如果上次提交失败，可重试提交同一份盘货，不会用本机旧数量覆盖已有云端订单。</p><button class="ghost" data-act="confirm">重试提交</button></div>`;
 const head=peerEnabled?(draft.scope?'未定稿 · 可在订单页修改订货数量':'未定稿 · 可在订单页修改订货数量；库存在盘货页修改'):currentStageText();
 const save=peerEnabled&&!peerApi?.amend?'<button class="ghost" type="button" data-act="peer-save">保存到云端</button>':'';
 if(peerEnabled&&peerApi?.amend&&canCount()){
  return orderShell(head,'<div class="dock" data-draft-progress>'+draftDockContent(save)+'</div>');
 }
 const dock=canCount()?`<div class="dock">${save}<button class="primary" type="button" data-act="confirm">定稿</button></div>`:'';
 return orderShell(head,dock);
}
function yellowBanner(){
 if(!threadEligible())return '';
 const model=syncThread();
 if(!model)return '<div class="thread-loading"><button type="button" class="ghost" data-act="thread-retry">订货群 · 重新读取记录</button></div>';
 const place=orderThread.position();
 return (place?'<button type="button" class="thread-back" data-act="thread-back">‹ 返回第 '+place.revision+' 版消息</button>':'')+orderThread.banner();
}
function orderCats(){
 const warn=warnings(),changes=new Set(bossChanges().map(c=>c.id));
 const changedCats=new Set(catalog().filter(p=>changes.has(p.id)).map(Flow.catOf));
 return `<div class="cats">${categories84().map(([cat,short])=>{
  const n=orderedCount(cat);
  const red=warn.some(p=>Flow.catOf(p)===cat);
  const yellow=changedCats.has(cat);
  return `<button type="button" data-act="ordercat" data-cat="${cat}" class="${orderCat===cat?'on':''}">${short} ${n}样${red?'<i class="mark red"></i>':''}${yellow?'<i class="mark yellow"></i>':''}</button>`;
 }).join('')}</div>`;
}
function orderShell(head,dock){
 if(orderSearchOpen)return orderSearchHtml()+((canAmend()||amendLocked())?dock:'');
 const mark=shopLive()&&order?.orderStage==='finalized'?' data-notice-order="'+E(order.mutationId)+'"':'';
 return `<div class="bar"${mark}>${pinnedStatusHtml(head)}${yellowBanner()}${dispatchSummaryHtml()}${textBar()}${orderCats()}${orderSearchEntry()}</div><div id="rows">${query?searchHits():orderPane()}</div>${sharedPadHtml()}${dock}`;
}
function orderPane(){
 return `${reviewPanel(orderCat)}${blockHtml(orderCat)}`;
}
function showOrderCat(cat){
 if(!CATS.some(([id])=>id===cat))return;
 if(textMode&&readPlain()===false)return;
 if(commitOrderEdit()===false)return;
 const wasSupplier=preparedExport?.kind==='supplier';
 const hadPreview=wasSupplier&&order&&preparedExport.cat===orderCat&&preparedExport.id===order.id&&preparedExport.revision===order.revision&&preparedExport.epoch===sessionEpoch&&preparedExport.signature===exportSignature();
 if(wasSupplier&&!hadPreview)preparedExport=null;
 // Search has its own scroll position; keep the original category's list
 // position so switching suppliers cannot overwrite it with search results.
 if(searchCat===orderCat&&searchScroll!=null)orderScroll[orderCat]=searchScroll;
 else if(!query&&!hadPreview)orderScroll[orderCat]=window.scrollY;
 keypad=false;textMode=false;query='';searchScroll=null;searchCat=null;wantFind=false;
 blurFind();
 orderCat=cat;amendmentCell=null;
 if(hadPreview){
  try{preparedExport=prepareSupplierPreview(cat);}
  catch(e){preparedExport=null;toast(Entry.sheet.message(e));}
 }
 render();
 const y=hadPreview?0:(orderScroll[cat]||0);
 requestAnimationFrame(()=>window.scrollTo(0,y));
}
function blockHtml(cat){
 const edits=confirmedProductEdits(catalog());
 const {active,gray,changes}=rowsOf(cat,edits);
 const row=(p,i)=>{
  const c=changes.get(p.id);const dead=!Flow.showsOnOrder(qtyOf(p.id))&&editId!==p.id&&!deferred(p.id);
  const pending=!order&&draft?.scope&&!deferred(p.id)&&!seen(p.id)&&qtyOf(p.id);
  const tags=[pending?'<span class="tag deferred-tag">待核对</span>':deferredBadge(p.id),!dead&&order&&!(baseQty[p.id]>0)?'<span class="tag">新加</span>':'',!dead&&!order&&draft?.added?.[p.id]?'<span class="tag">新加</span>':''].join('');
  const shown=editId===p.id&&editField==='qty'&&editRaw!=null?editRaw:qtyOf(p.id);
  const picking=editId===p.id&&editField==='qty'&&!dead;
  const unit=E((order?order.units[p.id]:draft?.items[p.id]?.unit||p.unit)||'');
  const editor=canAmend()?amendmentEditor(p):order?.orderStage==='finalized'?`<span class="num">${finalQuantityHtml(finalQuantityDisplay(p))}</span>`:historicalShopOrder()?`<span class="num">${E(shown)}${unit}</span>`:dead?`<button class="ghost" type="button" data-act="restore" data-id="${E(p.id)}">${restorableQty(p.id)?'恢复':'重新填写'}</button>`:(picking&&textMode?`<input class="plain on" value="${E(shown)}" enterkeyhint="done" maxlength="40" autocomplete="off" autocapitalize="off">`:`<button class="num${picking?' on':''}" type="button" data-act="edit" data-id="${E(p.id)}">${picking?keypadValueHtml(shown,true,'order',p.id,'qty')+unit:`${E(shown)}${unit}`}</button>`);
  return `<div class="order ${Flow.stripe(i)} ${c?'yellow':''} ${dead?'dead':''} ${editId===p.id?'on':''}" data-id="${E(p.id)}"><div>${spokenNameHtml(p)} ${tags}<div class="muted">${E(detailLine(p,c&&!edits.has(p.id)?changeNote(c):''))}</div></div><div>${editor}${canAmend()||order?.orderStage==='finalized'&&order.quantities[p.id]===0?'':unitPicker(p,'qty')}</div>${!amendLocked()&&!amendmentCell?orderThread.row(c):''}${productEditHtml(p,edits.get(p.id))}</div>`;
 };
 const body=[...active,...gray].map(row).join('');
 const empty=yellowOnly&&changes.size?'本分类没有'+(visibleChanges()?.multiple?'未确认变动':'本版变动')+'。':'本分类暂无订货商品。';
 const exportDisabled=!sample&&(!order||order.orderStage!=='finalized'||!!dispatchBlock()||!!wakeGate()||supplierOrderSuperseded()||amendLocked());
 const exportNote=sample?'样例内容，不是正式订单':order?(order.orderStage==='finalized'?finalizedSupplierNote(cat):'定稿后可复制或分享订货文字。'):'共同盘货草稿；定稿后即可复制、分享订货文字。';
 return `<div class="card"><p class="muted order-export-note" role="status" aria-live="polite">${exportNote}</p>${order?.orderStage==='finalized'?'<button class="ghost" data-act="wake-retry" '+((wakeFailed||watchFailure||cachedHead)&&wakeGate()||shopLive()&&(clockErr||detailNeedsRetry())?'':'hidden')+'>重试核对当前单</button>':''}<div class="order-actions" role="group" aria-label="本类订货文字操作"><button class="ghost" type="button" data-act="copy" data-cat="${cat}" aria-label="复制本类订货文字" ${exportDisabled?'disabled':''}>复制本类</button><button class="ghost" type="button" data-act="share" data-cat="${cat}" aria-label="分享本类订货文字" ${exportDisabled?'disabled':''}>分享本类</button><button class="ghost" type="button" data-act="preview" data-cat="${cat}" aria-label="查看本类订货文字" ${exportDisabled?'disabled':''}>查看文字</button></div>${dispatchCategoryHtml(cat)}${body||`<p class="muted">${empty}</p>`}</div>`;
}
function searchHits(countView=false){
 const changes=new Map(bossChanges().map(c=>[c.id,c]));
 return catalog().filter(p=>(!countView||query||Flow.catOf(p)===viewCat)&&matchesSearch(p)).map((p,i)=>{
  const cat=CATS.find(c=>c[0]===Flow.catOf(p));
  const stock=!scopeOf()&&p.hasStock?searchInput(p,'stock'):'';
  const change=changes.get(p.id);
  const hint=p.name==='고수'?'香菜：再看一次冰箱。':String(p.name).startsWith('감자수제비')?'土豆面片按大包记，1大包＝2小包。':'';
  return `<div class="line search-hit ${p.hasStock?'':'nostock'} ${Flow.stripe(i)} ${change?'yellow':''} ${keypad&&editId===p.id?'on':''}" data-id="${E(p.id)}"><div class="who">${spokenNameHtml(p,true)}${deferredBadge(p.id,!keypad||editId!==p.id)}<small>${E(cat?cat[2]:'')}${Entry.labels.small(p)?' · '+E(Entry.labels.small(p)):''}</small>${change?`<small>${E(changeNote(change))}</small>`:''}</div>${stock}${searchInput(p,'qty',countView&&order?.orderStage==='finalized')}</div>${hint?`<p class="warn">${E(hint)}</p>`:''}`;
 }).join('')||'<p>'+emptySearchMessage()+'</p>';
}
function searchInput(p,which,omitHeading=false){
 const stock=which==='stock',label=stock?'库存':'订货';
 const heading=readonly=>omitHeading||scopeOf()&&screen==='count'?'':'<small>'+label+(readonly?' · 只读':'')+'</small>';
 if(!stock&&canAmend())return '<div class="search-cell">'+heading(false)+amendmentEditor(p)+'</div>';
 if(!stock&&order?.orderStage==='finalized'){
  const display=finalQuantityDisplay(p);
  if(display.muted)return '<div class="search-cell">'+heading(true)+'<div class="cell" aria-disabled="true" aria-label="'+E(p.name+' 订货数量，'+display.label)+'">'+finalQuantityHtml(display)+'</div></div>';
 }
 const readonly=historicalShopOrder()||order?.orderStage==='finalized'||stock&&(screen==='order'&&!!order||!canEditStock(p));
 const on=keypad&&editId===p.id&&editField===which&&!readonly;
 const state=draftCellStatus(p,which,on);
 const value=on?editRaw:(stock?stockShown(p):qtyOf(p.id));
 const unit=state?'':stock?((stockUnitOf(p))||''):((order?order.units[p.id]:draft?.items[p.id]?.unit||p.unit)||'');
 const inner=state?draftStatusHtml(state):on&&textMode?`<input class="plain" aria-label="${E(p.name+' '+label)}" value="${E(value)}" enterkeyhint="done" maxlength="40" autocomplete="off" autocapitalize="off">`:keypadValueHtml(value,on,'order',p.id,which);
 const attrs=readonly?'aria-disabled="true"':`data-act="edit" data-search="true" data-id="${E(p.id)}" data-field="${which}"`;
 return `<div class="search-cell">${heading(readonly)}<div class="cell ${on?'on':''}" ${attrs} role="button" ${readonly?'':'tabindex="0"'} aria-label="${E(p.name+' '+label+(state?'，'+state:''))}">${inner}${unit?`<small>${E(unit)}</small>`:''}</div>${stock&&order&&screen==='order'?'':unitPicker(p,which)}</div>`;
}
function orderSaveMessage(){
 if(orderLocalFailed&&order)return '本机备份失败；自动保存已暂停，请保留页面并下载当前订单备份。';
 const n=orderSaveNotice;
 if(!n||!order||sample||n.id!==order.id||n.epoch!==sessionEpoch)return '';
 if(n.phase==='saved'&&dirtyCount())return '前一批修改已保存到云端；当前还有修改未保存。';
 return n.message;
}
function orderSaveHtml(){const message=orderSaveMessage();return (message?`<p class="order-save-status" role="status" aria-live="polite">${E(message)}</p>`:'')+(orderAutoBlocked?'<button class="ghost" data-act="order-backup">下载当前订单备份</button><button class="ghost" data-act="use-cloud-order">查看云端新版</button>':'');}
function dockHtml(){
 if(historicalShopOrder())return '';
 if(amendmentBlock()&&!amendLocked())return '<div class="dock dock-finalized"><p role="status">'+E(amendmentBlock())+'</p></div>';
 if(canAmend()||amendLocked())return '<div class="dock dock-finalized amend-dock"><div data-amend-summary>'+amendmentSummary()+'</div>'+(screen==='count'&&!amendLocked()?'<button class="ghost" data-act="reopen">重新盘货</button>':'')+'</div>';
 if(!order)return '';
 if(order.orderStage==='finalized')return `<div class="dock dock-finalized">${(peerEnabled?canCount():member?.role==='editor')?'<button class="ghost" type="button" data-act="reopen">解除定稿</button>':''}<p>已定稿，可按分类复制或分享。</p></div>`;
 const n=dirtyCount();
 const text=n?`有 ${n} 处改动 · 立即保存`:'保存';
 return `<div class="dock">${orderSaveHtml()}${sample?'<p class="muted">样例不会写入云端</p>':''}<button class="primary" type="button" data-act="save" ${orderSaveNotice?.phase==='saving'&&orderSaveNotice.id===order.id&&orderSaveNotice.epoch===sessionEpoch?'disabled':''}>${text}</button>${!sample&&(peerEnabled?canCount():member?.role==='editor')?'<button class="ghost" type="button" data-act="finalize">定稿</button>':''}</div>`;
}
function dirtyCount(){
 if(!order||sample)return 0;
 // Reuse one lazy decode within this check, including on a long order.
 let items;
 const unit=id=>order.stockUnits?.[id]??(items??=JSON.parse(order.snapshot).items||{})[id]?.stockUnit??'';
 return catalog().filter(({id})=>(order.quantities[id]||0)!==(baseQty[id]||0)||
  (order.units[id]||'')!==(baseUnits[id]??order.units[id]??'')||
  String(stocks[id]??'')!==String(stockBase[id]??'')||unit(id)!==(stockBaseUnits[id]??unit(id))).length;
}
let phonePushUrl=null;
function openingChoice(){
 try{return localStorage.getItem('ccx:marks5:enabled')!=='off';}catch{return true;}
}
function openingAudioHtml(){
 const audio=window.ccxOpeningAudio;
 if(!PRODUCTION||!audio)return '';
 const rows=Object.entries(audio.titles).map(([id,title])=>{
  const on=audio.enabled(id);
  return `<button class="ghost opening-choice" type="button" role="switch" aria-checked="${on}" aria-label="${E(title)}配乐" data-act="intro-sound" data-film="${id}">${E(title)}<span aria-hidden="true">${on?'开':'关'}</span></button>`;
 });
 const expanded=app.querySelector?.('[data-feedback] .opening-music')?.open;
 return `<details class="opening-music"${expanded?' open':''}><summary>开场配乐</summary><p class="muted">每款单独记住。若手机限制自动出声，轻点开场右下角的喇叭即可播放。</p>${rows.join('')}</details>`;
}
function feedbackHtml(){
 const supported=interactionFeedback.support(),settings=interactionFeedback.settings(),speech=productSpeech.settings();
 const digits=interactionFeedback.digitsEnabled?.()??true;
 const toggle=(kind,label)=>`<button class="ghost" type="button" data-act="feedback-toggle" data-kind="${kind}" aria-pressed="${settings[kind]}" ${supported[kind]?'':'disabled'}>${label}：${supported[kind]?(settings[kind]?'开':'关'):'不支持'}</button>`;
 return `<div data-feedback><p class="muted">仅本机生效。打开声音后，数字可逐键播报，删除时响警示音。</p><div class="pair">${toggle('sound','声音')}${toggle('vibration','震动')}</div><button class="ghost speech-toggle" type="button" data-act="speech-toggle" aria-pressed="${speech.enabled}" ${productSpeech.support()?'':'disabled'}>商品名称播报：${productSpeech.support()?(speech.enabled?'开':'关'):'不支持'}</button><button class="ghost" type="button" data-act="hold-speech-toggle" aria-pressed="${!!productSpeech.holdEnabled?.()}" ${productSpeech.support()?'':'disabled'}>待定语音：${productSpeech.support()?(productSpeech.holdEnabled?.()?'开':'关'):'不支持'}</button><button class="ghost speech-toggle" type="button" data-act="feedback-toggle" data-kind="digits" aria-pressed="${digits&&supported.sound}" ${supported.sound?'':'disabled'}>数字播报：${supported.sound?(digits?'开':'关'):'不支持'}</button>${!supported.vibration?'<p class="muted">当前浏览器不支持网页震动。</p>':''}<button class="ghost" type="button" data-act="feedback-test" ${settings.sound||settings.vibration||speech.enabled?'':'disabled'}>${settings.sound||settings.vibration||speech.enabled?'试一下':'开启声音、震动或播报后可试用'}</button><p class="muted">关闭数字播报后，数字键恢复普通按键音。声音不代表已保存，请看云端提示。</p>${PRODUCTION?'<button class="ghost opening-choice" data-act="toggle-intro" type="button" role="switch" aria-checked="'+openingChoice()+'">随机开场动画<span>'+(openingChoice()?'开':'关')+'</span></button>':''}${openingAudioHtml()}</div>`;
}
function restoreVersion(v){
 C.units.checkChange(order.units,v.units);order.quantities=C.clone(v.quantities);order.units=C.clone(v.units);orderDirty=true;morePane='';screen='order';render();toast('旧数量和订货单位已放回，还没保存');
}
function moreHtml(){
 const who=member?`<div class="card more-account"><h1>账号 · ${E(member.name)}</h1><p class="muted">${peerEnabled?'共同盘货成员':member.role==='owner'?'盘货负责人':'订单编辑者'}</p></div>`:`<div class="card"><h1>登录</h1><p class="muted">请使用自己的门店账号登录</p><form id="login"><label>账号<input name="account" autocomplete="username" required></label><label>密码<input name="password" type="password" autocomplete="current-password" required></label><button class="primary" type="submit">登录</button></form></div>`;
 const accountTools=member?`<div class="card"><h2>修改密码</h2><form id="pass"><label>当前密码<input name="current" type="password" required></label><label>新密码<input name="next" type="password" required></label><label>再输入一次<input name="confirm" type="password" required></label><button class="ghost" type="submit">保存新密码</button></form>${logoutControls()}</div>`:'';
 const date=!peerEnabled&&draft&&canCount()?`<div class="card"><h2>盘货日期</h2><label>日期<input id="countDate" type="date" value="${E(draft.date)}"></label><button class="ghost" type="button" data-act="set-date">用这个日期</button></div>`:'';
 const completed=draft?.status==='reviewed';
 const restart=!peerEnabled&&draft&&canCount()&&!sample?toolButton(completed?'开始下一次盘货':peerEnabled?'打开当前盘货':'作废当前盘货','fresh',completed?'保留这份盘货的本机副本，开始一份空白盘货。不会删除已提交的云端订单。':(peerEnabled?'打开大家正在盘的那张单。':'放弃当前未提交的盘货，重新填写。操作前会确认并保留本机副本；这不是删除云端订单。')):'';
 const sharedMember=!!(peerEnabled&&user&&member&&!sample);
 const actions=Entry.more.shortcuts({
  current:entryHtml(),canOpen:sharedMember&&canCount(),canTrace:sharedMember,
  canAdjust:!!(member&&user&&canCount()&&draft?.scope&&!order&&!setup84)
 });
 const legacy=PRODUCTION&&canCount()?toolSection('legacy','旧版资料与入口',legacyImportHtml()):'';
 const backupDraft=canCount()&&draft?`<p>这部手机上的盘货：${E(draftDate(draft))}${completed?'（已复核的本机记录）':(peerEnabled?'（未定稿）':'（尚未提交）')}</p>${toolButton('保存这份盘货备份','backup-export','下载这部手机上的盘货记录，包括库存和订货数量。请将文件保存到手机；请同时核对云端同步状态。')}`:'';
 const backupOrder=order?`<p>当前打开的订单：${E(recordDate(order))} · 第 ${order.revision} 版</p>${order.orderStage==='finalized'?'<p class="backup-scope">'+E(orderBackupNote())+'</p>':''}${toolButton('保存这份订单备份','order-backup',orderBackupNote())}`:'';
 const restore=canCount()?`<label>选择之前保存的备份文件<input type="file" id="restoreFile" accept=".json,application/json"></label>${toolButton('从备份文件恢复','restore-file',peerEnabled?'将新建全店共同盘货，所有成员进入新表。当前单将只供查阅，不能继续复制、分享或修改。恢复后需重新核对。':'将文件恢复成一份单独的盘货，需重新核对后提交。先保留当前盘货副本，不覆盖已有云端订单。')}`:'';
 const backups=!sample?toolSection('backup','数据备份与恢复',backupDraft+backupOrder+restore+(member&&canCount()?backupList84():'')+(!draft&&!order?'<p>打开盘货或订单后，可以保存备份。</p>':''))+storageHtml():'';
 const historyTools=toolSection('history','历史资料',`${PRODUCTION&&member&&user&&!sample&&api?.sealHistory?Orders.vaultPanel(E(vaultStatus),vaultRunning):''}${peerEnabled&&db&&user&&member?.role==='owner'&&!sample?'<p>私人旧草稿 · 非当前共同盘货</p><button data-act="private-history-download">下载我的私人旧草稿</button>':''}<p>这里只查看以前确认的记录，不代表当前库存。新版云端订单请用上方“查订单”。</p>${toolButton('查看基准存档','pane','查看最初确认的历史订单快照，仅供查证，不会替换当前盘货。','data-pane="archive"')}${toolButton('查看旧历史档案','pane','查看原来保留的历史记录，不会改变当前订单。','data-pane="history"')}${peerEnabled&&canCount()?peerArchivesHtml():''}${['archive','history'].includes(morePane)?morePaneHtml():''}${legacy}`);
 const account=member?toolSection('account','账号设置',accountTools):'';
 const home=onlineStandby()?
  toolSection('home','独立备用站使用说明','<p>备用站需联网使用，不提供离线安装。切换入口后请单独登录并核对云端进度。未同步的输入仍留在原入口。</p>'):
  window.ccxInstallAvailable||window.navigator?.standalone||window.matchMedia?.('(display-mode: standalone)')?.matches?'':toolSection('home','添加到手机桌面','<p>iPhone：用 Safari 打开，选择分享 → 添加到主屏幕。安卓：在浏览器菜单中选择添加到主屏幕或安装应用。名称是“천천향 盘货”。如果在聊天软件里打开，请先转到手机浏览器。</p>');
 const separate=sharedMember&&order&&peerLatest&&(!peerViewing||peerLatest.stage==='draft'||peerLatest.orderId!==order.id);
 const viewing=separate?`<p class="archive-hint">正在查看另一份订单 · ${E(recordDate(order))}</p>`:'';
 const lookup=`<section class="card more-lookup"><h2>查订单</h2>${viewing}
  <div id="cloudList">${lookupHtml()}</div><p class="muted">${E(status)}</p></section>`;
 const revisions=peerEnabled&&!sample?'':`<div class="card">${toolButton('修改记录','pane','查看当前打开的订单由谁修改、改了哪些内容。','data-pane="log"')}</div>${morePane==='log'?morePaneHtml():''}`;
 return Entry.more.page({
  identity:who,actions,setup:member&&user&&canCount()?setupHtml84():'',
  resume:!peerEnabled&&order&&draft?.status==='draft'&&canCount()&&!sample?Orders.localReturnPanel(draft,E):'',
  date,restart:completed&&restart?'<div class="card">'+restart+'</div>':'',
  lookup:lookup+(shopLive()&&user&&member&&api?.statistics?'<section class="card"><button class="ghost" style="width:100%" data-act="order-stats">订货统计</button><p class="muted">查看商品月历、订货排行和时段对比</p></section>':''),revisions,feedback:toolSection('feedback','操作反馈',feedbackHtml()),
  phone:phonePushUrl&&member&&!sample?toolSection('notifications','定稿通知','<ccx-phone-settings></ccx-phone-settings>'):'',
  account,home,history:historyTools,backups,health:versionSection()+toolsHealth(),
  reset:!completed&&restart?toolSection('restart','作废与重新填写',restart):'',
  demo:!PRODUCTION?toolSection('demo','测试样例','<button class="ghost" data-act="sample">看一张样例订单（不写入云端）</button>'):''
 });
}
document.body.addEventListener('toggle',e=>{if(e.target.dataset?.moreSection)moreSections[e.target.dataset.moreSection]=e.target.open;},true);

function morePaneHtml(){
 if(morePane==='archive'||morePane==='history'){
  const baseline=morePane==='archive';
  const header=baseline?`<div class="card"><h2>${E(recordDate(source))} 存档</h2><p class="muted">只看已经确认的旧单。空白不是 0。</p><div class="hero" style="background-image:linear-gradient(#0008,#0004),url('../assets/storefront.jpg')"><img src="../redesign-preview/logo.jpg" alt="川川香门头LOGO"></div></div>`:'';
  if(!member||!user||sample)return header+'<p>请用门店账号登录后查看历史归档。</p>';
  const notice=archiveNotice?`<p class="muted" role="status">${E(archiveNotice)}</p>`:'';
  const list=baseline?archives.filter(block=>block.date===source.date):archives;
  const rows=list.map(block=>`<div class="card"><h2>${E(recordDate(block))}</h2>${block.products.filter(p=>p.order).map(p=>`<p>${Flow.boldName(p,E)}${Entry.labels.small(p)?` <small>${E(Entry.labels.small(p))}</small>`:''} ${E(p.order)}${E(p.unit||'')}</p>`).join('')||'<p>这一天没有订货数字。</p>'}</div>`).join('');
  return header+notice+(rows||(!notice?'<p>正在读取历史归档…</p>':''));
 }
 if(morePane==='log')return `<div class="card"><h2>修改记录</h2>${order?Time.historyHtml(rawCatalog(),history.map((v,i)=>({...v,updatedByName:(v.updatedByName||'授权用户')+((v.orderStage||'pending')!==(history[i+1]?.orderStage||'pending')?(v.orderStage==='finalized'?' · 确认定稿':' · 重新修改'): '')})),canCount()&&!sample&&!historicalShopOrder()&&order.orderStage!=='finalized').replaceAll('data-cloud="restore"','data-act="restore-rev"'):'<p>先打开一份订单。</p>'}</div>`;
 return '';
}
function rememberStocks(){
 const d=C.inventorySnapshot(order);
 const notes=d.stockText||{};
 stocks=Object.fromEntries(d.catalog.map(p=>[p.id,String(notes[p.id]??d.items[p.id]?.stock??'')]));
 stockBase={...stocks};stockBaseUnits=Object.fromEntries(d.catalog.map(p=>[p.id,d.items[p.id]?.stockUnit||'']));
}
function buildSample(kind){
 sample=true;demoRole=kind==='boss'?'editor':'owner';yellowOn=true;yellowOnly=false;heldPrev={};ack={};
 const d=Core().create(source,source.date,'count-sample-preview');
 d.seen={};d.ackWrong={};
 const pepper=d.catalog.find(p=>p.id==='cn:5');pepper.referenceOrder=3;
 const put=(id,qty)=>{Core().edit(d,id,'quantity',String(qty));Core().finish(d,id,false);d.seen[id]=true;};
 put('kr:7',10);put('cn:5',30);put('kr:54',1);put('cn:7',1);put('other:18',2);put('kr:9',3);
 for(const p of d.catalog)if(d.items[p.id].decision==='pending')Core().finish(d,p.id,true);
 d.status='reviewed';
 const units=Object.fromEntries(d.catalog.map(p=>[p.id,d.items[p.id].unit||'']));
 const now=Object.fromEntries(d.catalog.map(p=>[p.id,d.items[p.id].decision==='order'?Math.round(Number(d.items[p.id].quantity)*1000):0]));
 const prev={...now};
 if(kind==='yellow'){prev['kr:7']=1000;prev['kr:9']=3000;now['kr:9']=0;prev['cn:9']=0;now['cn:9']=1000;units['cn:9']=units['cn:9']||'箱';}
 order={id:'test-count-sample',date:source.date,revision:kind==='yellow'?2:1,quantities:now,units,snapshot:JSON.stringify(d),updatedByName:kind==='yellow'?'老板娘':'大伟',schema:'ccx-cloud-1'};
 baseQty={...now};baseUnits={...units};
 if(kind!=='yellow'){baseQty['kr:26']=1000;heldPrev['kr:26']={quantity:'1',unit:units['kr:26'],draftId:order.id};}
 history=kind==='yellow'?[{revision:2,updatedByName:'老板娘',updatedAt:new Date().toISOString(),quantities:now,units},{revision:1,updatedByName:'大伟',updatedAt:new Date(Date.now()-3600000).toISOString(),quantities:prev,units}]:[{revision:1,updatedByName:'大伟',updatedAt:new Date().toISOString(),quantities:now,units}];
 rememberStocks();orderDirty=false;editId=null;keypad=false;textMode=false;orderCat='kr';screen='order';query='';
}

function supplierRows(cat){
 return catalog().filter(p=>Flow.catOf(p)===cat&&confirmedOrderRow(p)).map(p=>({id:p.id,name:Flow.largeName(p),alias:Flow.smallName(p),qty:String(qtyOf(p.id)),unit:(order?order.units[p.id]:draft?.items[p.id]?.unit||p.unit)||''}));
}
function blockText(cat,rows=supplierRows(cat)){
 const date=order?order.date:draft.date;
 return S.supplierText(date,rows)+(rows.length?'':'\n这次不订');
}
async function copyOnly(text,recheck){
 const epoch=sessionEpoch,owner=user?.uid,sourceId=order?.id;
 criticalTransfers++;
 try{
 try{await navigator.clipboard.writeText(text);}catch(e){
  recheck?.();
  const ta=document.createElement('textarea');ta.value=text;document.body.appendChild(ta);
  try{ta.select();if(!document.execCommand('copy'))throw Error('复制失败，请重试；没有发送给供货商。');}
  finally{ta.remove();}
 }
 if(epoch===sessionEpoch&&owner===user?.uid&&sourceId===order?.id)toast('已复制');
 return 'copy';
 }finally{criticalTransfers--;}
}
function supplierFallbackCheck(){
 const epoch=sessionEpoch,signature=exportSignature(),category=orderCat,tab=screen,account=user?.uid;
 return ()=>{
  if(shopLive()&&(wakeNeeded||document.visibilityState==='hidden'))throw Error('请回到订单页核对最新版本，再重新复制');
  requireConfirmedSupplierOrder();
  if(epoch!==sessionEpoch||account!==user?.uid||tab!==screen||signature!==exportSignature()||category!==orderCat)throw Error('订单或分类已切换，请重新复制');
 };
}
const dispatchMemory=Entry.dispatch.create(()=>localStorage);
function dispatchContext(){
 if(sample||!user?.uid||!member||order?.orderStage!=='finalized'||historicalShopOrder()||supplierOrderSuperseded())return;
 return {namespace:KEY,uid:user.uid,id:order.id,date:order.date,revision:order.revision,epoch:sessionEpoch,scope:scopeOf(),
  headRevision:peerLatest?.orderId===order.id&&peerLatest.stage==='finalized'&&order.mutationId&&peerLatest.mutationId===order.mutationId?peerLatest.revision:undefined};
}
function dispatchReviews(ctx){
 if(!ctx||!completeSupplierDetail(orderBase))return [];
 return dispatchMemory.review(ctx,catalog(),orderBase);
}
function dispatchSummaryHtml(){
 const ctx=dispatchContext();
 if(!ctx)return '';
 return '<div data-dispatch-summary>'+Entry.dispatch.summary(dispatchReviews(ctx),orderCat,E)+'</div>';
}
function dispatchCategoryHtml(cat){
 const ctx=dispatchContext();
 if(!ctx)return '';
 const details=dispatchReviews(ctx).filter(r=>r.cat===cat||r.removed).map(r=>Entry.dispatch.details(r,ctx,E)).join('');
 return '<div data-dispatch-category>'+details+'</div>';
}
function refreshDispatchMemory(){
 if(screen!=='order'||orderSearchOpen||!dispatchContext())return;
 const top=document.querySelector('[data-dispatch-summary]'),category=document.querySelector('[data-dispatch-category]');
 if(top)top.outerHTML=dispatchSummaryHtml();
 if(category)category.outerHTML=dispatchCategoryHtml(orderCat);
}
function openDispatchReview(cat){
 const review=dispatchReviews(dispatchContext()).find(r=>r.cat===cat);
 if(!review||amendmentCell||keypad||textMode)return;
 if(!review.removed&&orderCat!==cat)showOrderCat(cat);
 const details=document.querySelector('[data-dispatch-detail="'+cat+'"]');
 if(!details)return;
 details.open=true;
 requestAnimationFrame(()=>{
  if(!details.isConnected)return;
  const controls=document.querySelector('.order-actions')||details;
  const pinned=document.querySelector('.bar')?.getBoundingClientRect().bottom||0;
  window.scrollTo(0,Math.max(0,window.scrollY+controls.getBoundingClientRect().top-pinned-6));
 });
}
async function deliverSupplier(cat,sharing,preview){
 // Freeze the exact payload handed off in the original user gesture.
 // A pending platform sheet can outlive the order version, tab or login.
 const ctx=dispatchContext(),rows=supplierRows(cat),text=blockText(cat,rows),recheck=supplierFallbackCheck();
 if(preview!==undefined&&preview!==text)throw Error('订货文字已经变化，请重新预览');
 if(ctx)dispatchMemory.begin(ctx,cat);
 if(sharing&&exportOffline())toast('当前离线，使用本机已确认定稿版本');
 const channel=sharing?await shareOrCopy(text,recheck):await copyOnly(text,recheck);
 if(!ctx||sessionEpoch!==ctx.epoch||user?.uid!==ctx.uid||!member||sample||
   (order?.id??peerLatest?.orderId)!==ctx.id)return;
 if(!channel){if(sharing&&screen==='order')toast('分享未完成，未更新分享记录');return;}
 const saved=dispatchMemory.remember(ctx,cat,channel,rows);
 refreshDispatchMemory();
 if(screen!=='order')return;
 const label=channel==='share'?'已交给系统分享':sharing?'分享未完成，已改为复制':'已复制';
 if(saved==='superseded')toast(label+'，保留较新的交接记录');
 else if(!saved)toast(label+'，本机记录仅在此页保留');
 else if(supplierOrderSuperseded()||!order)toast(label+'第 '+ctx.revision+' 版，正在核对新版');
 else if(order.revision!==ctx.revision&&dispatchReviews(dispatchContext()).some(r=>r.cat===cat&&r.stale.some(x=>x.route===channel)))toast(label+'第 '+ctx.revision+' 版，订单有更新，请核对');
 else if(sharing)toast(exportOffline()?'当前离线，'+label:label);
}
async function supplierExport(cat,sharing=false){
 if(!CATS.some(([id])=>id===cat))throw Error('请选择商品分类');
 if(textMode&&readPlain()===false)return;
 if(editId&&commitOrderEdit()===false)return;
 requireConfirmedSupplierOrder();
 return deliverSupplier(cat,sharing);
}
function prepareSupplierPreview(cat){
 if(!CATS.some(([id])=>id===cat))throw Error('请选择商品分类');
 requireConfirmedSupplierOrder();
 return {kind:'supplier',cat,id:order.id,revision:order.revision,epoch:sessionEpoch,signature:exportSignature(),text:blockText(cat)};
}
function supplierPreview(cat){
 const prepared=prepareSupplierPreview(cat);
 preparedExport=prepared;orderCat=cat;
 screen='order';render();window.scrollTo(0,0);
}
async function confirmShare(){
 if(peerEnabled)return peerFinalize();
 if(textMode&&readPlain()===false)return;
 if(editId&&commitOrderEdit()===false)return;
 if(!canCount()){toast('请用大伟的账号');screen='more';render();return;}
 if(!member||member.role!=='owner'){toast('请先登录有发送权限的门店账号');screen='more';render();return;}
 const gap=firstGap();
 if(gap>=0){toast('还有没盘的');screen='count';query='';viewCat=Flow.catOf(draft.catalog[gap]);openCount(gap,'stock');return;}
 const bad=Flow.textOrderIds(draft,Core().number);
 if(bad.length){
  const i=draft.catalog.findIndex(p=>p.id===bad[0]);
  const p=draft.catalog[i];
  toast(`${p.name} 的订货是文字。云端只能存数字，请改成数字，或留空表示不订。`);
  screen='count';viewCat=Flow.catOf(p);openCount(i,'qty');return;
 }
 if(draft.status!=='reviewed'){
  Flow.parkTextStocks(draft,Core());
  for(const p of draft.catalog){
   if(!Core().inScope(draft,p))continue;const r=draft.items[p.id];
   if(r.decision==='order'){if(!String(r.unit||'').trim())throw Error(p.name+' 请先选择订货单位');Core().finish(draft,p.id,false);}
   else Core().finish(draft,p.id,true);
  }
  draft.status='reviewed';draft.reviewedAt=new Date().toISOString();persistLocal();
 }
 const payload=C.submission(draft,Core(),source);
 const cloudId=C.cloudOrderId(draft.id,MODE.test);guardTest(cloudId);
 const result=await api.create(cloudId,payload,'submit-'+cloudId);
 try{await openOrder(result.id);}catch(e){throw Error('订单已提交，但详情暂未打开：'+e.message+'。请从日期查询重新打开。');}
 if(!order||order.id!==result.id)return;
 const counts=Object.fromEntries(CATS.map(([cat])=>[cat,orderedCount(cat)]));
 preparedExport={kind:'link',id:order.id,revision:order.revision,epoch:sessionEpoch,text:S.bossShareText(order.date,counts,shareUrl())};
 render();window.scrollTo(0,0);toast('订单已提交，请复制或分享上方链接给老板娘');
}
async function saveOrder(automatic=false){
 if(historicalShopOrder())throw Error('历史订单只供查阅。请打开门店当前共同单。');
 if(orderFlight)return orderFlight;
 if(orderAutoBlocked)throw Error('自动保存已暂停，请先备份并核对云端新版');
 clearTimeout(orderTimer);
 const promise=performOrderSave(automatic);orderFlight=promise;
 try{return await promise;}finally{orderFlight=null;if(order&&!orderAutoBlocked&&dirtyCount())orderTimer=setTimeout(()=>flushOrder(),1500);}
}
async function performOrderSave(automatic=false){
 if(!automatic&&textMode&&readPlain()===false)return;
 if(!automatic&&editId&&commitOrderEdit()===false)return;
 if(unfinishedOrderInput())return;
 if(sample){toast('样例不会写入云端');return;}
 if(!api||!order){toast('请先登录');return;}
 if(!dirtyCount()){toast('没有要保存的改动');return;}
 const q={};for(const [id,v] of Object.entries(order.quantities))q[id]=v;
 C.checkQuantities(q,order.units,Object.keys(order.units));
 C.inventorySnapshot(order);
 let patch={stockEdits:{...order.stockEdits},stockUnits:{...order.stockUnits}};
 const sentInventory=Auto.inventoryValues(patch);
 const sentUnits={...order.units};patch={...patch,units:sentUnits};
 const current=order,epoch=sessionEpoch,client=api;
 orderEdited();orderSaveNotice={id:current.id,epoch,phase:'saving',message:'正在保存到云端…'};render();
 if(orderAutoBlocked)throw Error('本机备份失败，已暂停保存，请先下载当前订单备份');
 let data;
 const sentSignature=JSON.stringify([current.id,current.revision,q,patch]);
 if(!orderMutation||orderMutation.signature!==sentSignature)orderMutation={signature:sentSignature,id:crypto.randomUUID()};
 try{data=await client.save(current.id,current,q,orderMutation.id,patch);}
 catch(e){
  if(epoch===sessionEpoch&&order===current){
   if(e.code==='ccx/conflict'){orderAutoBlocked=true;clearTimeout(orderTimer);}
   const message=e.code==='ccx/conflict'?'云端订单已被修改，本次未保存，请先备份并核对。':'未能确认云端保存成功，请保留当前修改，联网后核对并重试。';
   orderSaveNotice={id:current.id,epoch,phase:'failed',message};render();
  }
  throw e;
 }
 if(epoch!==sessionEpoch||order!==current)return;
 const laterStocks={...stocks};
 const further=sentInventory!==Auto.inventoryValues(order)||Object.keys(q).some(id=>current.quantities[id]!==q[id]||current.units[id]!==sentUnits[id]);
 if(further&&(sentInventory!==Auto.inventoryValues(data)||Object.keys(q).some(id=>data.quantities[id]!==q[id]||data.units[id]!==sentUnits[id]))){
  orderAutoBlocked=true;
  const message='本次保存已完成，但云端随后又有更新；已保留你的后续输入，请核对云端版本';
  orderSaveNotice={id:current.id,epoch,phase:'changed',message};render();throw Error(message);
 }
 order=further?{...data,quantities:{...current.quantities},units:{...current.units},stockEdits:{...current.stockEdits},stockUnits:{...current.stockUnits}}:data;
 const edited=order;order=data;rememberStocks();order=edited;if(further)stocks=laterStocks;baseQty={...data.quantities};baseUnits={...data.units};if(!further)heldPrev={};orderDirty=further;orderBase=C.clone(data);orderMutation=null;orderLocalWrite();orderObserved=Auto.values(order)+'|'+JSON.stringify(editorRecord());
 // This is the acknowledgement of the save just completed, never a history timestamp.
 const at=data.updatedAt?Time.show(data.updatedAt,data.date):Time.show(Date.now(),today());
 orderSaveNotice={id:data.id,epoch,phase:'saved',message:'已保存到云端 · '+at};
 const message=further?'前一批修改已保存；刚输入的内容还需保存':'已保存到云端';
 if(!automatic)toast(message);render();
 try{const versions=await client.history(data.id,data.orderStage==='finalized'?data.revision:undefined);if(epoch!==sessionEpoch||order?.id!==data.id)return;history=versions;render();}
 catch(e){if(epoch===sessionEpoch&&order?.id===data.id)toast(message+'；修改记录暂未读到');}
}
async function resumeReviewedOrder(){
 if(sample||order||draft?.status!=='reviewed')return;
 if(shopLive()){
  if(currentDetail()&&!returnPanel)beginReturnPanel(peerApi);
  return;
 }
 screen='order';keypad=false;textMode=false;editId=null;editRaw=null;
 if(!api){status='请先登录并联网，再读取云端订单';render();return;}
 try{await openOrder(C.cloudOrderId(draft.id,MODE.test),!entryOrderId());}
 catch(e){status='云端订单暂未打开。'+Entry.sheet.message(e);render();}
}
async function openOrder(id,fixed=false,preserveView=false,flight=null){
 if(shopLive()&&amendLocked()&&(id!==order.id||heldAmendment()))throw Error('请先在订单页保存或放弃本机修改');
 const request=++orderOpenRequest,headRevision=peerLatest?.orderId===id?peerLatest.revision:null;
 if(flight)flight.request=request;
 if(peerEnabled&&peerLatest?.orderId===id&&peerLatest.stage==='draft'){
 if(peerDirty()||cloudConflict)throw Error('本机仍有修改，请先保存或下载备份');peerViewing=true;order=null;peerBase=null;peerReceive(peerLatest);screen='order';render();return;}
 if(peerEnabled&&peerViewing&&peerDirty()){await peerSave();if(peerDirty()||cloudConflict)throw Error('请先保存当前盘货修改');}
 if(peerEnabled&&cloudConflict)throw Error('请先核对同步冲突并保留本机备份');
 if(orderFlight||orderStageWriting)throw Error('正在保存，请稍后再切换订单');
 if(unfinishedOrderInput())throw Error('请先完成当前数字，再切换订单');
 guardTest(id);sample=false;demoRole=null;
 const epoch=sessionEpoch,previous=order,previousQty=JSON.stringify([order?.quantities,order?.units,order?.stockEdits,order?.stockUnits]),previousRaw=editRaw;
 const data=await api.read(id);
 if(flight&&currentDetail()!==flight)return;
 if(epoch!==sessionEpoch||request!==orderOpenRequest||headRevision!==null&&(peerLatest?.orderId!==id||peerLatest.revision!==headRevision))return;
 if(shopLive()&&amendLocked()&&(id!==order.id||heldAmendment()))throw Error('已保留刚才的修改，请先在订单页核对');
 if(order!==previous||JSON.stringify([order?.quantities,order?.units,order?.stockEdits,order?.stockUnits])!==previousQty||editRaw!==previousRaw)throw Error('读取期间你又修改了内容，已保留当前输入。请保存后再打开。');
 if(peerEnabled)peerViewing=peerLatest?.orderId===id;
 if(flight&&shopLive()&&(!data||data.id!==id||data.mutationId!==flight.mutation||data.orderStage!=='finalized')){
  throw Error('商品明细和当前定稿版本不一致，请重新核对');
 }
 if(flight&&shopLive()){
  const items=JSON.parse(data.snapshot)?.catalog;
  if(data.date!==peerLatest.date||!Array.isArray(items)||!items.length||items.some(item=>!item?.id)){
   throw Error('商品目录或日期和当前定稿不一致，请重新核对');
  }
 }
 if(flight&&(flight.tab!==tryLeave.serial||screen==='more'))preserveView=true;
 acceptOrder(data,preserveView);
 if(flight&&flight===noticeDetailFlight)updateReturnPanel();
 const url=new URL(location.href);if(fixed||shopLive())url.searchParams.delete('order');else url.searchParams.set('order',id);url.searchParams.delete('sample');historyReplace(url);
 const firstView=!preserveView&&shopLive()&&(archivedOrder()||peerLatest?.orderId!==id);
 render();
 if(firstView)window.scrollTo?.(0,0);
 // Revision history is supplemental and must not keep the detail waiter open.
 if(flight){
  const ref=threadReading={id,task:readHistory(id,data,epoch,request,firstView)};
  ref.task.finally(()=>{if(threadReading===ref)threadReading=null;});return;
 }
 await readHistory(id,data,epoch,request,firstView);
}
async function readHistory(id,data,epoch,request,firstView){
 try{const versions=await api.history(id,data.orderStage==='finalized'?data.revision:undefined);if(epoch!==sessionEpoch||request!==orderOpenRequest||order?.id!==id||order.mutationId!==data.mutationId)return;history=versions;syncThread();}catch(e){if(epoch!==sessionEpoch||request!==orderOpenRequest)return;toast('修改记录没读到');}
 // A delayed revision list must not replace the active editor or reset the reader.
 if(screen==='order'&&!keypad&&!textMode&&!orderSearchOpen&&!amendmentCell){
  const y=window.scrollY;render();restoreReadingPlace();if(firstView)window.scrollTo?.(0,y);
 }
}
function acceptOrder(data,preserveView=false){
 if(data.orderStage==='finalized'&&failedDetail?.id===data.id&&data.mutationId===peerLatest?.mutationId&&completeSupplierDetail(data))failedDetail=null;
 if(order?.id!==data.id||order?.revision!==data.revision||order?.mutationId!==data.mutationId){
  yellowOnly=false;preparedExport=null;
 }
 orderSaveNotice=null;
 if(!preserveView){
  if(orderSearchOpen)recordOrderSearch();resetOrderSearch();screen='order';query='';searchScroll=null;searchCat=null;moduleScroll.order=0;
  const snap=JSON.parse(data.snapshot);
  orderCat=snap.scope?.find(cat=>snap.catalog.some(p=>Flow.catOf(p)===cat&&data.quantities[p.id]>0))||snap.scope?.[0]||'kr';
 }
 order=data;rememberStocks();baseQty={...data.quantities};baseUnits={...data.units};heldPrev={};ack={};orderDirty=false;history=[];keypad=false;textMode=false;editId=null;editRaw=null;
 beginOrderSession(data);
}
function historyReplace(url){window.history.replaceState(null,'',url.pathname+url.search);}
async function changeOrderStage(stage){
 if(historicalShopOrder())throw Error('历史订单只供查阅。请打开门店当前共同单。');
 if(amendmentBlock())throw Error(amendmentBlock());
 if(amendLocked())throw Error('请先保存或放弃本机修改');
 if(order?.orderStage==='finalized'&&supplierOrderSuperseded())throw Error('当前盘货已更新，请重新读取后再操作');
 if(peerEnabled&&peerLatest?.orderId===order?.id){
  if(stage!=='pending')throw Error('请在当前盘货页面定稿');
  const base=peerLatest,client=peerApi,epoch=sessionEpoch;
  const explanation=peerApi?.amend?'重新盘货后，所有成员都可继续盘货。盘完再次确认整单，就能复制或分享。':'解除定稿后，所有成员都可继续修改。再次定稿后才能复制分享。';
  if(!await ask('重新盘货','重新盘货',explanation+supplierChangeReminder+'继续吗？'))return;
  if(epoch!==sessionEpoch||client!==peerApi)return;
  if(amendmentBlock()){render();throw Error(amendmentBlock());}
  if(order?.id!==base.orderId||historicalShopOrder()||amendLocked()||supplierOrderSuperseded()||
     peerLatest?.revision!==base.revision||peerLatest.stage!=='finalized')throw Error('当前盘货已更新，请重新核对');
  const result=await client.reopen(base,shopCommitCheck(order.date));if(epoch!==sessionEpoch)return;peerViewing=true;peerReceive(result);screen=peerApi?.amend?'count':'order';render();toast(peerApi?.amend?'已恢复共同盘货，重新定稿后可复制':'已解除定稿，可直接在订单页修改订货数量');return;
 }
 if(sample||!api||!order||!(peerEnabled?canCount():member?.role==='editor'))throw Error('请登录授权账号');
 if(textMode&&readPlain()===false)return;
 if(editId&&commitOrderEdit()===false)return;
 if(orderFlight)await orderFlight;
 if(dirtyCount()||orderAutoBlocked)throw Error('请先保存修改并解决冲突，再确认定稿');
 if(!await ask('变更订单状态','继续',stage==='finalized'?'确认这份订单已经检查完毕？定稿后可按分类复制，发送给供货商。':'重新修改后需要再次定稿。如果已经发单，请另行通知供货商变更。继续吗？'))return;
 const current=order,epoch=sessionEpoch,client=api;
 let data;orderStageWriting=true;clearTimeout(orderTimer);
 try{data=await client.finalize(current.id,current,crypto.randomUUID(),stage);}finally{orderStageWriting=false;}
 if(epoch!==sessionEpoch||order!==current)return;
 if(stage==='finalized')window.ccxPhone?.finalized?.(current.id,data.mutationId);
 order=data;keypad=false;textMode=false;editId=null;orderBase=C.clone(data);orderObserved=Auto.values(order)+'|null';render();
 toast(stage==='finalized'?'已定稿，尚未代你发送给供货商':'已解除定稿');
 try{const versions=await client.history(data.id,data.orderStage==='finalized'?data.revision:undefined);if(epoch!==sessionEpoch||order?.id!==data.id)return;history=versions;render();}catch(e){if(epoch===sessionEpoch&&order?.id===data.id)toast('状态已保存，修改记录暂未读到');}
}
function readPlain(){
 const input=document.querySelector('input.plain');if(!input)return true;
 clearKeySelection();
 const value=input.value.slice(0,40).trim();
 if(orderEditing()&&editId){
  try{
   if(value==='.'||/^\d+\.$/.test(value))throw Error('数量还没写完');
   if(value==='0'&&editField==='qty'){applyQty(editId,'');editRaw='';toast(Entry.input.zeroMessage(scopeOf()));}
   else{applyOrderValue(editId,editField,value);editRaw=value;}
  }catch(e){toast(Entry.sheet.message(e));return false;}
  return true;
 }
 if(draft&&keypad){
  if(field==='qty'&&value==='0'){writeCell('');toast(Entry.input.zeroMessage(scopeOf()));}
  else writeCell(value);
 }
 return true;
}
function closePad(){
 interactionFeedback.stopKeypad?.();
 if(readPlain()===false)return false;
 if(screen==='count'&&!sharedCount()&&draft&&!finishTyping())return false;
 if(screen==='count'&&!sharedCount()){if(leaveCountCell()===false)return false;}
 else if(commitOrderEdit()===false)return false;
 keypad=false;textMode=false;render();
 return true;
}
function orderNavigationCells(){
 if(order?.orderStage==='finalized')return [];
 if(query||(screen==='count'&&sharedCount()))return catalog().filter(p=>(screen!=='count'||query||Flow.catOf(p)===viewCat)&&matchesSearch(p)).flatMap(p=>{
  const fields=!scopeOf()&&canEditStock(p)&&(!order||screen==='count')?['stock','qty']:['qty'];
  return fields.map(which=>({id:p.id,which}));
 });
 return [...document.querySelectorAll('.order')].filter(row=>row.querySelector('.num, input.plain')).map(row=>({id:row.dataset.id,which:'qty'}));
}
function advanceOrder(direction=1){
 if(order?.orderStage==='finalized')return;
 if(textMode&&readPlain()===false)return;
 const cells=orderNavigationCells(),at=cells.findIndex(c=>c.id===editId&&c.which===editField),target=cells[at+direction];
 if(at<0||!target&&direction<0)return;
 const resolveId=!order&&direction>0&&editField==='qty'?editId:null;
 const erased=!!(resolveId&&(draft.traceHints?.[resolveId]?.kind==='erased'||qtyOf(resolveId)&&!String(editRaw??'').trim()));
 if(resolveId&&draft?.scope&&!scopedForwardReady(resolveId,editRaw))return;
 if(commitOrderEdit()===false){textMode=false;keypad=true;render();return;}
 if(resolveId){confirmDraftQuantity(resolveId,erased);persistLocal();}
 textMode=false;
 if(target)return openOrderKey(target.id,target.which);
 else{keypad=false;render();toast(scopeOf()?'已到最后一项':'已到最后一格');}
}
function returnToDraft(){
 if(!canCount()||sample||draft?.status!=='draft')return;
 if(orderFlight||orderStageWriting)throw Error('正在保存，请稍后');
 if(readPlain()===false||commitOrderEdit()===false)return;
 if(dirtyCount())throw Error('请先保存当前订单的修改，再返回未提交盘货');
 order=null;history=[];baseQty={};baseUnits={};stocks={};stockBase={};stockBaseUnits={};orderDirty=false;orderSaveNotice=null;preparedExport=null;heldPrev={};ack={};
 editId=null;editRaw=null;keypad=false;textMode=false;query='';screen='count';
 const url=new URL(location.href);url.searchParams.delete('order');historyReplace(url);render();
}
async function peerStartFresh(){
 if(peerFlight)await peerFlight;
  if(!peerApi||!peerLatest)throw Error('共享盘货尚未连接');
  if(cloudConflict||peerDirty()||dirtyCount()||unfinishedOrderInput())throw Error('请先保存当前修改');
  if(peerLatest.stage==='draft'){await peerOpenCurrent();toast('已有共同盘货，已打开');return;}
  if(!await ask('开始下次盘货','新建盘货','开始下一次共同盘货？所有成员将进入同一份新草稿，历史订单保留。'))return;
  peerKeepLocal();const next=Core().create(source,today(),uid());next.seen={};next.ackWrong={};
  const epoch=sessionEpoch,serial=localSerial,oldOrder=order,oldOrderValues=order?Auto.values(order):null,result=await peerApi.start(next,peerLatest.localId);if(epoch!==sessionEpoch)return;if(localSerial!==serial||order===oldOrder&&order&&Auto.values(order)!==oldOrderValues){peerLatest=result;peerKeepLocal();cloudConflict=true;peerConflict='创建期间有新输入，已保留，请备份并核对当前盘货';paintBackupStatus();throw Error(peerConflict);}peerViewing=true;peerBase=null;order=null;peerReceive(result);screen='count';query='';pos=options?draft.catalog.findIndex(p=>Core().inScope(draft,p)):0;field=options?'qty':'stock';historyReplace(new URL(fixedEntryUrl()));render();return;
}
async function peerNewBlank(options){
 if(amendLocked())throw Error('请先保存或放弃本机修改');
 if(!peerApi||!canCount())throw Error('请先连接当前共同盘货');
 if(localBlocked||localConflict||localSaveFailed||cloudConflict||peerRestoreFlight)throw Error('请先解决保存或同步问题');
 if(readPlain()===false||commitOrderEdit()===false||unfinishedOrderInput())throw Error('请先完成当前输入');
 if(dirtyCount())throw Error('请先保存当前订单修改');
 await peerSave();if(peerFlight)await peerFlight;
 if(peerDirty()||cloudConflict||cloudPending)throw Error('请先完成云端保存');
 const epoch=sessionEpoch,token=peerLocalToken(),base=await peerApi.read();
 if(epoch!==sessionEpoch)return;
 if(token!==peerLocalToken())throw Error('读取期间内容变化，请核对后重新新建');
 if(!base)throw Error('尚未找到当前盘货，请先打开当前盘货');
 const day=await openingDay(),date=options?options.date:day;
 if(epoch!==sessionEpoch)return;
 if(options?.today&&options.today!==day)throw Error('韩国日期已变化，请重新打开新建盘货');
 const reason=openingDateBlock(date,day);if(reason)throw Error(reason);
 const scope=options&&[...options.scope];
 const early=date>day;
 const dateNote=(shopLive()&&clockAnchor?.source==='phone'?'网络核时暂不可用，请核对手机日期。\n':'')+
  (early?'提前开单，新单到所选日期才能定稿。\n':date!==day?'所选日期与今天不同。\n':'')+'新单日期 '+readableDay(date)+'\n原单 ';
 const message=base.stage==='draft'?'当前盘货还未定稿。新建后，这份草稿将保留在“历史资料 → 保留的未定稿盘货”，不会当作正式订单。':'新建后，原单只供查阅，立即不能再复制、分享或修改。请确认已发给供货商。';
 // The shared head counts draft saves too. Show an order version only
 // when the exact finalized transaction is loaded on this device.
 const paired=base.stage==='finalized'&&base.mutationId&&order?.id===base.orderId&&order?.orderStage==='finalized'&&
  order.mutationId===base.mutationId&&Number.isSafeInteger(order.revision)&&order.revision>0;
 const original=recordDate(base)+(base.stage==='draft'?' · 盘货中':' · 已定稿')+(paired?' · 第 '+order.revision+' 版':'');
 if(!await ask(early?'确认提前开单':'新建空白盘货',early?'确认提前开单':'新建盘货',dateNote+original+'\n'+message+'\n所有成员将进入新表，未上传的修改会提示保留并核对。确定新建吗？',early))return;
 if(epoch!==sessionEpoch)return;
 const check=shopCommitCheck(date,day);
 check?.(date);
 if(token!==peerLocalToken()||options&&(options.date!==date||JSON.stringify(options.scope)!==JSON.stringify(scope)))
  throw Error('内容已变化，请重新核对后开单');
 peerKeepLocal(base);const next=Core().create(source,date,uid());if(scope)next.scope=scope;next.seen={};next.ackWrong={};
 const flight={epoch};peerRestoreFlight=flight;
 try{
  const result=await peerApi.newBlank(next,base,check);if(epoch!==sessionEpoch)return;
  if(!peerLatest||result.revision>=peerLatest.revision)peerLatest=timedHead(result);
  if(token!==peerLocalToken()){peerBase=null;cloudConflict=true;cloudPending=true;peerConflict='新建期间有新输入，已保留，请下载备份并核对';peerKeepLocal();saveLocalEnvelope();throw Error(peerConflict);}
  peerRestoreFlight=null;peerViewing=true;peerBase=null;order=null;peerSavedBase=null;peerArchivePage=null;peerArchiveDetail=null;keypad=false;textMode=false;editId=null;editRaw=null;
  peerReceive(peerLatest);
  if(localSaveFailed)throw Error('云端已新建空白盘货，原记录已保留，但本机保存失败。请保留页面并下载备份，不要反复新建');
  if(cloudConflict||draft?.id!==peerLatest?.localId)throw Error('云端已新建，但本机未能打开当前盘货；请保留页面并核对同步提示，不要反复新建');
  screen='count';query='';pos=options?draft.catalog.findIndex(p=>Core().inScope(draft,p)):0;field=options?'qty':'stock';historyReplace(new URL(fixedEntryUrl()));render();toast('已打开新的共同盘货，原记录已保留');
 }finally{if(peerRestoreFlight===flight)peerRestoreFlight=null;}
}
async function loadPeerArchives(more=false){
 if(!peerApi)throw Error('请先登录并连接云端');
 const epoch=sessionEpoch,result=await peerApi.archives(more?peerArchivePage?.cursor:null);if(epoch!==sessionEpoch)return;
 peerArchivePage={...result,records:more?[...(peerArchivePage?.records||[]),...result.records]:result.records};peerArchiveDetail=null;render();
}
async function openPeerArchive(id){const epoch=sessionEpoch,result=await peerApi.archive(id);if(epoch!==sessionEpoch)return;peerArchiveDetail=result;render();}
function peerArchivesHtml(){
 const page=peerArchivePage,d=peerArchiveDetail?.draft;
 return `<div>${toolButton('保留的未定稿盘货','draft-archives','新建空白盘货时保留的旧草稿，只供查看和下载，不是正式订货单。')}${page?`<p>${page.records.length?'点击日期查看，不会替换当前盘货。':'还没有保留的未定稿盘货。'}</p>${page.records.map(r=>`<button class="ghost" data-act="draft-archive" data-id="${E(r.id)}">${E(recordDate(r))} · 未定稿 · 第 ${r.revision} 版</button>`).join('')}${page.more?'<button data-act="draft-archives-more">更早记录</button>':''}`:''}${d?`<div class="card"><strong>${E(recordDate(peerArchiveDetail))} · 保留的未定稿盘货（只读）</strong><button data-act="trace-archive">查看盘货轨迹</button><button data-act="draft-archive-download">下载这份草稿</button><button class="ghost" data-act="draft-archive-close">收起</button>${d.catalog.map(p=>{const i=d.items[p.id];return `<p><strong>${E(p.name)}</strong><br>库存：${E(d.stockText?.[p.id]||i.stock||'未填写')} ${E(i.stockUnit||'')} · 订货：${E(i.decision==='skip'?'不订':i.quantity||'未填写')} ${E(i.unit||'')}</p>`;}).join('')}</div>`:''}</div>`;
}
function downloadPeerArchive(){
 if(!peerArchiveDetail)throw Error('请先打开保留的草稿');
 const blob=new Blob([JSON.stringify({draft:peerArchiveDetail.draft})],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='川川香-未定稿盘货-'+peerArchiveDetail.date+'-v'+peerArchiveDetail.revision+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function startFreshCount(approved=false){
 if(peerEnabled)return peerStartFresh();
 if(orderFlight||orderStageWriting)throw Error('正在保存，请稍后');
 if(unfinishedOrderInput())throw Error('请先完成当前数字，再开始盘货');
 if(dirtyCount())throw Error('请先保存当前订单的修改，再开始盘货');
 if(!approved)return afterChoice(ask('开始新的盘货','重新开始',draft?.status==='reviewed'?'保留当前盘货副本，并开始下一次空白盘货？已有云端订单不会删除。':'确认作废当前未提交的盘货并重新填写？会先保留本机副本。',true),()=>startFreshCount(true));
 if(localBlocked||localConflict)throw Error('请先下载备份并重新打开页面');
 if(localStorage.getItem(KEY)!==lastLocalRaw)throw Error('另一页面已修改盘货，请先备份并核对');
 if(draft)localStorage.setItem(KEY+':recovery:'+Date.now(),JSON.stringify({draft,pos,field}));
 const previous={draft,pos,field};
 try{draft=null;pos=0;field='stock';ensureDraft();}
 catch(e){draft=previous.draft;pos=previous.pos;field=previous.field;throw e;}
 order=null;preparedExport=null;orderSaveNotice=null;history=[];baseQty={};baseUnits={};heldPrev={};orderDirty=false;
 editId=null;editRaw=null;query='';viewCat='kr';moduleEnd=false;keypad=false;textMode=false;catScroll=Object.fromEntries(CATS.map(([cat])=>[cat,0]));
 const url=new URL(location.href);url.searchParams.delete('order');historyReplace(url);
 flushCloud();screen='count';render();
}
// Bind before any order actions. A click used to dismiss a layer is consumed
// in capture, including clicks over the fixed tabs or a native link.
Entry.outside.bindHelp(document);
const noticeDialog=document.querySelector('#notice-detail');
if(noticeDialog)Entry.outside.bindNotice(noticeDialog);

function tryLeave(next){
 // Switching tabs preserves the same unsaved order in memory.
 if(readPlain()===false)return;
 if(screen==='count'&&!sharedCount()){if(leaveCountCell()===false)return;}
 else if(commitOrderEdit()===false)return;
 recordOrderSearch();resetOrderSearch();
 const departing=screen,leavingY=window.scrollY;
 tryLeave.serial=(tryLeave.serial||0)+1;
 keypad=false;textMode=false;
 if(next!=='order')editId=null;
 moduleScroll[departing]=leavingY;
 screen=next;searchScroll=null;searchCat=null;if(next!=='count')query='';render();
 if(next==='order'&&window.ccxPhone?.noticeAccess)noticeCleanupSignal('enter');
 const destination=next;
 requestAnimationFrame(()=>{if(screen===destination)window.scrollTo(0,moduleScroll[destination]||0);});
 if(next==='more'&&api)loadList();
}

document.body.addEventListener('click',async e=>{
 if(releaseLocked)return;
 if(e.target.closest('input.plain,select[data-unit],[data-amend-qty],[data-amend-unit]'))return;
 const b=e.target.closest('[data-act]');
 if(!b){if(amendmentCell&&e.target.closest('#rows')&&!e.target.closest('.pad')){interactionFeedback.stopKeypad?.();amendmentCell=null;render();return;}if(!busy&&e.target.closest('summary'))interactionFeedback.play(e);if((keypad||textMode)&&!e.target.closest('.pad')&&!e.target.closest('input,button,a,label'))closePad();return;}
 if(busy||b.disabled)return;
 const act=b.dataset.act;
 // A live scope change may have dismissed the pad during this gesture.
 if(act==='key'&&(!keypad||textMode))return;
 if(isolatedDraft){
  if(act==='local-change'||act==='local-defer')await changeLocal(b.dataset.id,act==='local-defer');
  if(act==='offline-retry')location.reload();
  return;
 }
 if((act==='trace-open'||act==='trace-archive')&&user&&member&&peerEnabled&&!sample){
  const opened=order,epoch=sessionEpoch;
  const canRestore=id=>!!(opened&&opened===order&&order.id===id&&epoch===sessionEpoch&&canCount()&&!sample&&!historicalShopOrder()&&order.orderStage!=='finalized'&&!orderFlight&&!orderStageWriting);
  Shared.trace.open({api,peerApi,aliasesOf,test:MODE.test,subscribe:subscribeTrace,trigger:e,feedback:interactionFeedback.play,opened:act==='trace-open'?opened:null,canRestore,restore:(id,v)=>{
   if(!canRestore(id))throw Error('订单状态已变化，请重新打开订单。');
   restoreVersion(v);
  },record:act==='trace-archive'?peerArchiveDetail:peerLatest||peerBase,Core:Core(),archived:act==='trace-archive'});return;
 }
 if(act==='order-stats'&&shopLive()&&user&&member&&api?.statistics){
  const epoch=sessionEpoch,client=api;
  interactionFeedback.play(e);
  Entry.stats.open({api:client,wait:cloudWait,head:peerLatest,subscribe:subscribeStats,feedback:interactionFeedback.play,products:source.products,aliasesOf,valid:()=>epoch===sessionEpoch&&api===client&&shopLive()&&!!member&&!!user});return;
 }
 if(act==='seal-old'){await archiveOldOrders();return;}
 if(act==='resolve-cells'){try{interactionFeedback.play(e);await resolveCells();}catch(err){toast(Entry.sheet.message(err));}return;}
 if(act==='verified-copy'&&user&&member){
  try{
   const data=JSON.parse(localStorage.getItem(KEY+':verified:'+user.uid));Recovery.validate(data.draft,source);
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
   a.download='核验副本-'+data.draft.date+'-'+data.revision+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }catch{toast('没有可用的核验副本');}return;
 }
 productSpeech.stopHold?.();
 if(actSkipped()&&(act==='open'||act==='edit'||act==='speak-product'||act==='hot-find'||act==='clear-find'||act==='cancel-find'))return;
 try{
  if(act==='intro-sound'&&PRODUCTION){
   const on=b.getAttribute('aria-checked')!=='true';
   if(!window.ccxOpeningAudio?.set(b.dataset.film,on)){toast('暂时无法保存本机设置');return;}
   b.setAttribute('aria-checked',String(on));
   b.querySelector('span').textContent=on?'开':'关';
   return;
  }
  if(act==='toggle-intro'&&PRODUCTION){
   const enabled=!openingChoice();
   try{
    localStorage.setItem('ccx:marks5:enabled',enabled?'on':'off');
    b.setAttribute('aria-checked',String(enabled));
    b.querySelector('span').textContent=enabled?'开':'关';
    toast('下次从本机打开时生效');
   }catch{toast('暂时无法保存本机设置');}
   return;
  }
  if(act==='feedback-toggle'){
   const kind=b.dataset.kind;
   if(kind==='digits')interactionFeedback.setDigits(!interactionFeedback.digitsEnabled());
   else if(kind==='sound'||kind==='vibration')interactionFeedback.set(kind,!interactionFeedback.settings()[kind]);
   else return;
   interactionFeedback.play(e);
   const card=document.querySelector('[data-feedback]');if(card)card.outerHTML=feedbackHtml();
   return;
  }
  if(act==='hold-speech-toggle'){
   productSpeech.setHold(!productSpeech.holdEnabled());
   interactionFeedback.play(e);
   const card=document.querySelector('[data-feedback]');if(card)card.outerHTML=feedbackHtml();return;
  }
  if(act==='defer'&&productSpeech.holdEnabled?.()){
   deferActive(selected=>{
    const origin=draft.id,epoch=sessionEpoch,view=screen;
    productSpeech.speakHold(e,()=>sessionEpoch===epoch&&draft?.id===origin&&screen===view&&keypad&&selected&&(screen==='count'?draft.catalog[pos]?.id:editId)===selected?Flow.largeName(product(selected)):'');
    interactionFeedback.play(e);
   });return;
  }
  if(act==='speech-toggle'){
   productSpeech.set(!productSpeech.settings().enabled);
   interactionFeedback.play(e);
   const card=document.querySelector('[data-feedback]');if(card)card.outerHTML=feedbackHtml();
   return;
  }
  if(act==='open'||act==='edit'||act==='speak-product'){activateProduct(b,e);return;}
  const navigate=productNavigationAction(b);
  if(navigate){performProductAction(navigate,e);return;}
  if(act==='feedback-test'&&productSpeech.settings().enabled)productSpeech.speak('川川香',e);
  // Local feedback never waits for audio or network, preserving the user
  // activation required by iPhone clipboard/share. It is not a saved signal.
  // Editors give feedback only for accepted input, never on an incoming sync
  // or a rejected key. Every other action keeps normal device feedback.
  if(act!=='key'&&act!=='amend-key')interactionFeedback.play(e);
  if(act==='feedback-test')return;
  if(act==='scope-backup'){if(!canCount()||!member)return;const k=b.dataset.key;if(!k.startsWith(KEY+':before-shared:'))return;const v=localStorage.getItem(k);if(!v)throw Error('副本不存在');const a=document.createElement('a'),u=URL.createObjectURL(new Blob([v],{type:'application/json'}));a.href=u;a.download='川川香-保留副本.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);return;}
  if(act==='scope-adjust'||act==='scope-new'){
   if(!member||!user||!canCount())throw Error('请先登录');
   busy=true;
   const adjust=act==='scope-adjust',epoch=sessionEpoch;
   if(adjust&&(peerFlight||peerDirty())){await peerSave();if(peerFlight)await peerFlight;}
   if(epoch!==sessionEpoch)return;
   const day=adjust?draft?.date:await openingDay();
   if(epoch!==sessionEpoch)return;
   if(adjust&&(!draft?.scope||order||draft.status!=='draft'))throw Error('请先打开当前未定稿的共同盘货');
   const f=setup84={adjust,epoch,id:draft?.id,orderId:peerBase?.orderId,revision:peerBase?.revision,
    original:adjust?JSON.stringify(draft.scope):null,today:day,date:day,scope:adjust?[...draft.scope]:defaults84(day),manual:false};
   if(adjust)try{requireScopeForm(f);}catch(err){setup84=null;throw err;}
   render();return;
  }
  if(act==='scope-cancel'){setup84=null;render();return;}
  if(act==='scope-start'){
   if(!user||!member||!canCount())throw Error('请先登录');
   const f=setup84;if(!f?.scope.length||!Orders.period.day(f.date))return;
   busy=true;
   if(f.adjust)await saveScopeForm(f);
   else{await peerNewBlank(f);if(setup84===f){setup84=null;render();}}
   return;
  }
  if(act==='scope-filter'){toggleReview();return;}
  if(act.startsWith('amend-')){
   const a=currentAmendment(),id=b.dataset.id;if(!a||a.saving||!canAmend()&&!['amend-discard','amend-expand','amend-read','amend-drop-unread'].includes(act))return;
   if(act==='amend-read'||act==='amend-drop-unread'){
    if(!a.unread)return;
    if(act==='amend-drop-unread'){
     if(!await ask('改用云端订单','放弃本机修改','放弃这台手机上无法读取的修改，使用云端已确认的订单？',true))return;
     try{sessionStorage.removeItem(a.key);}catch{toast('本机存储仍不可用，请保留页面后重试');return;}
    }
    amendment=null;loadAmendment(order);reconcileAmendment(order);render();return;
   }
   if(act==='amend-close'){amendmentCell=null;render();return;}
   if(act==='amend-key'){
    const input=app.querySelector('[data-amend-qty]'),key=b.dataset.key;
    if(!input||input.dataset.amendQty!==amendmentCell)return;
    if(key==='del'&&!input.value){interactionFeedback.play(e,key);return;}
    if(Entry.input.guardZero(key,'qty',input.value,amendReplace)){toast('已保留原数量。取消请点「本次不订」，输入小数请先点小数点。');return;}
    let raw=amendReplace&&key!=='del'?'':input.value;
    if(key==='del')raw=raw.slice(0,-1);
    else if(key==='.'){if(raw.includes('.'))return;raw=(raw||'0')+'.';}
    else if(/^\d$/.test(key)&&raw.length<16){
     if(/\.\d{3,}$/.test(raw)){toast('数量最多输入三位小数');return;}
     raw+=key;
    }else return;
    amendReplace=false;input.className="append-value";input.value=raw;
    setAmendment(amendmentCell,raw,currentAmendment().changes[amendmentCell]?.unit??order.units[amendmentCell]);
    interactionFeedback.play(e,key);return;
   }
   if(act==='amend-zero'){if(id!==amendmentCell)return;setAmendment(id,'0',a.changes[id]?.unit??order.units[id]);amendReplace=true;render();return;}
   if(act==='amend-save'){await saveAmendments();return;}
   const held=heldAmendment();
   if(held&&act==='amend-discard'){
    if(!await ask('放弃原单修改','放弃并查看当前盘货','这些修改还没提交。确认已记下需要核对的数量，再放弃本机修改。',true)||a!==currentAmendment()||a.saving)return;
   }
   if(['amend-discard','amend-mine','amend-theirs'].includes(act))a.requestId=null;
   if(act==='amend-discard'){a.changes={};a.error='';a.expanded=false;amendmentCell=null;}
   if(act==='amend-expand')a.expanded=!a.expanded;
   if(act==='amend-theirs'){delete a.changes[id];if(amendmentCell===id)amendmentCell=null;a.error='';}
   if(act==='amend-mine'&&a.changes[id]){
    const base=confirmedAmount(id),editing=liveAmendInput(a,id);
    a.changes[id].base=base;if(editing)editing.base=base;a.error='';
   }
   rememberAmendment(a);
   if(held&&act==='amend-discard'){await peerOpenCurrent();return;}
   render();return;
  }
  if(act==='private-history-download'){await privateHistory86();return;}
  if(act==='backup-export'){backupRecovery();return;}
  if(act==='storage-inspect'){busy=true;await inspectStorage();return;}
  if(act==='storage-clean'){await cleanStorage();return;}
  if(act==='legacy-import'){busy=true;await importLegacy();return;}
  if(act==='order-backup'){downloadOrderBackup();return;}
  if(act==='restore-file'){busy=true;await restoreBackupFile(document.getElementById('restoreFile')?.files?.[0]);return;}
  if(act==='export-close'){preparedExport=null;render();return;}
  if(act==='export-copy'||act==='export-share'){await deliverPrepared(act==='export-share');return;}
  if(act==='preview'){supplierPreview(b.dataset.cat);return;}
  if(act==='fixed-link'){await copyOnly(fixedEntryUrl());return;}
  if(act==='find-date'){const date=document.getElementById('orderDate')?.value;if(!date){toast('请先选择日期');return;}await findOrders(date);return;}
  if(act==='all-orders'){const input=document.getElementById('orderDate');if(input)input.value='';await findOrders();return;}
  if(act==='older-orders'){await findOrders(directoryDate,true);return;}
  if(act==='latest-order'){if(dirtyCount()||editId){toast('请先保存当前修改并收起键盘，再打开最新订单');return;}busy=true;const latest=await checkLatest();if(dirtyCount()||editId){toast('已保留刚才的输入，请保存后再打开');return;}if(latest){await openOrder(latest.id,true);if(screen==='order'&&peerViewing&&order?.id===latest.id)noticeCleanupSignal('enter');}return;}
  if(act==='wake-retry'){await retryCurrent();return;}
  if(act==='peer-current'&&firstRead?.client===peerApi&&shopLive()){
   // A manual open during boot joins the same read. A failed boot retries
   // through the session initializer, including the live subscription.
   tryLeave('order');
   if(firstRead.failed)void retryCurrent();
   else if(!returnPanel)firstRead.panel=beginReturnPanel(peerApi,true);
   return;
  }
  if(act==='peer-current'&&matchingFinal()&&(!order||supplierOrderSuperseded())&&!amendLocked()&&!cloudConflict){
   tryLeave('order');
   if(currentDetail()){if(!returnPanel)beginReturnPanel(peerApi);}
   else void retryCurrent();
   return;
  }
  if(act==='peer-current'){busy=true;await peerOpenCurrent();return;}
  if(act==='new-blank'){busy=true;await peerNewBlank();return;}
  if(act==='draft-archives'||act==='draft-archives-more'){busy=true;await loadPeerArchives(act==='draft-archives-more');return;}
  if(act==='draft-archive'){busy=true;await openPeerArchive(b.dataset.id);return;}
  if(act==='draft-archive-close'){peerArchiveDetail=null;render();return;}
  if(act==='draft-archive-download'){downloadPeerArchive();return;}
  if(act==='peer-remote'){busy=true;await peerUseRemote();return;}
  if(act==='backup-retry'){
   if(localBlocked||localConflict)throw Error('请先下载备份，再重新打开页面读取已保存版本');
   if(!peerEnabled){saveLocalEnvelope();cloudReady=false;await pullDraft();return;}
   if(sample||!user||!canCount()||member.active===false)throw Error('请登录授权账号后重试');
   if(cloudConflict||peerRestoreFlight)throw Error('请先核对当前共同盘货，已暂停覆盖');
   if(localSaveFailed)saveLocalEnvelope();
   if(!peerApi)throw Error('共享连接尚未建立，请保留本机备份并刷新重试');
   if(!peerBase){await peerStart(true);return;}
   if(watchFailure?.client===peerApi){
    const epoch=sessionEpoch;wakeNeeded=true;await recheckOnReturn();
    if(epoch!==sessionEpoch||watchFailure||cloudConflict)return;
   }
   peerConflict='';await flushCloud();return;
  }
  if(act==='backup-remote'){if(!await ask('读取云端草稿','保留副本并读取','将先保留一份本机恢复副本，再读取云端草稿。继续吗？'))return;await pullDraft(true);return;}
  if(act==='backup-local'){if(!await ask('使用本机草稿','备份并继续','将先在这部手机保留云端草稿副本，再用本机这份内容备份。继续吗？'))return;await pullDraft(false,true);await flushCloud();return;}
  if(act==='tab'){
   tryLeave(b.dataset.tab);
   if(screen==='more'&&(currentDetail()||firstRead)&&!returnPanel?.notice)endReturnPanel();
   else if(screen!=='more'&&firstRead&&!firstRead.failed&&!returnPanel)firstRead.panel=beginReturnPanel(peerApi,true);
   if(screen==='order'){busy=true;await resumeReviewedOrder();}
   return;
  }
  if(act==='open-order-search'){openOrderSearch();return;}
  if(act==='submit-search'){submitOrderSearch();return;}
  if(act==='history-find'){submitOrderSearch(b.dataset.query);return;}
  if(act==='clear-history'){if(await ask('清空搜索历史','确认清空','清空这部设备的搜索历史？热搜榜也会重新开始统计。',true)){searchActivity.clear();paintRows();}return;}
  if(act==='clear-find'){clearFind();return;}
  if(act==='cancel-find'){cancelFind();return;}
  if(act==='key'){
   const key=b.dataset.key;
   if(orderEditing()&&editId?typeOrderKey(key):typeKey(key))interactionFeedback.play(e,key);
   return;
  }
  if(act==='close'){closePad();return;}
  if(act==='mode'){
   clearKeySelection();
   if(b.dataset.mode==='num'){if(readPlain()===false)return;textMode=false;keypad=true;render();scrollActive();}
   else{textMode=true;keypad=true;render();}
   return;
  }
  if(act==='endgo'){
   const step=draft.scope?{nextCat:draft.scope[draft.scope.indexOf(Flow.catOf(draft.catalog[pos]))+1]}:Flow.advance(draft.catalog,pos);
   moduleEnd=false;keypad=false;textMode=false;
   if(step.nextCat)showCat(step.nextCat);else tryLeave('order');
   return;
  }
  if(act==='jumpcat'){showCat(b.dataset.cat);return;}
  if(act==='ordercat'){orderThread.clearAnchor();showOrderCat(b.dataset.cat);return;}
  if(act==='goto-order'){tryLeave('order');if(screen==='order'){busy=true;await resumeReviewedOrder();}return;}
  if(act==='zero'&&editId&&editField==='qty'&&!scopeOf()){cancelLine(editId);return;}
  if(act==='restore'){restoreLine(b.dataset.id);return;}
  if(act==='ack'){const id=b.dataset.id;const qty=qtyOf(id);if(order)ack[id]=qty;else{draft.ackWrong[id]=qty;persistLocal();}render();return;}
  if(act==='dispatch-review'){openDispatchReview(b.dataset.cat);return;}
  if(act==='thread-retry'&&threadEligible()){busy=true;await readHistory(order.id,order,sessionEpoch,orderOpenRequest,false);return;}
  if(act==='order-thread'||act==='order-summary'||act==='thread-back'){
   if(!syncThread()||amendmentCell||keypad||textMode){toast('请先收起键盘并核对订单');return;}
   if(act==='thread-back')orderThread.back();else orderThread.open(act==='order-summary'?'summary':'thread');return;
  }
  if(act==='copy'||act==='share'){busy=true;await supplierExport(b.dataset.cat,act==='share');return;}
  if(act==='finalize'||act==='reopen'){busy=true;await changeOrderStage(act==='finalize'?'finalized':'pending');return;}
  if(act==='resume-order'){busy=true;await resumeReviewedOrder();return;}
  if(act==='confirm'){busy=true;await confirmShare();return;}
  if(act==='save'){busy=true;await saveOrder();return;}
  if(act==='peer-save'){
   if(!peerEnabled||!canCount()||!peerViewing||peerBase?.stage!=='draft')throw Error('请先打开当前共同盘货');
   if(textMode&&readPlain()===false)return;
   if(editId&&commitOrderEdit()===false)return;
   busy=true;await peerSave();
   if(peerDirty()||cloudConflict||cloudPending)throw Error('尚未确认保存到云端，请核对同步状态后重试');
   toast('已保存到云端');render();return;
  }
  if(act==='sample'){if(PRODUCTION)return;buildSample('order');render();return;}
  if(act==='pane'){morePane=morePane===b.dataset.pane?'':b.dataset.pane;render();if(['archive','history'].includes(morePane))loadArchives();return;}
  if(act==='return-draft'){if(!peerEnabled)returnToDraft();return;}
  if(act==='fresh'){await startFreshCount();return;}
  if(act==='set-date'){requirePeerDraft();const v=document.getElementById('countDate').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){toast('请选日期');return;}if(draft.status==='reviewed'){toast('已经提交，日期不能改');return;}draft.date=v;persistLocal();toast('日期已改');return;}
  if(act==='use-cloud-order'){await useCloudOrder();return;}
  if(act==='logout-cancel'){const a=currentAmendment();if(a)a.exitRequested=false;render();return;}
  if(act==='logout'||act==='logout-save'||act==='logout-discard'){busy=true;await leaveAccount(act);return;}
  if(act==='open-cloud'){if(textMode&&readPlain()===false)return;if(commitOrderEdit()===false)return;if(dirtyCount()&&!await ask('切换订单','切换订单','还有修改没保存，确定切换订单吗？'))return;busy=true;await openOrder(b.dataset.id);if(screen==='order'&&peerViewing&&order?.id===b.dataset.id)noticeCleanupSignal('enter');return;}
  if(act==='restore-rev'){if(historicalShopOrder())throw Error('历史订单只供查阅。');if(order?.orderStage==='finalized')throw Error('订单已定稿，请先解除定稿');const v=history.find(x=>x.revision===Number(b.dataset.revision));if(!v)return;if(!canCount()||sample)return;restoreVersion(v);return;}
 }catch(err){toast(Entry.sheet.message(err));}
 finally{busy=false;}
});
document.body.addEventListener('input',e=>{
 const id=e.target.dataset?.amendQty;
 if(id){amendReplace=false;e.target.classList.remove('replace-value');e.target.classList.add('append-value');setAmendment(id,e.target.value,currentAmendment()?.changes[id]?.unit??order.units[id]);return;}
 if(e.target.classList.contains('plain')){
  clearKeySelection();
  if(orderStageWriting){toast('正在确认订单状态，请稍后修改');render();return;}
  const value=e.target.value.slice(0,40);
  if(orderEditing()&&editId){
   editRaw=value;
   try{
    if(!order&&draft)applyOrderValue(editId,editField,editField==='qty'&&value.trim()==='0'?'':value,{entered:true});
    else if(order&&(!value.trim()||Flow.isNumericQty(value.trim())))applyOrderValue(editId,editField,value.trim());
   }catch(err){toast(Entry.sheet.message(err));}
   orderEdited();
   return;
  }
  writeCell(value,true);
  return;
 }
 if(e.target.id==='find'&&e.target===document.getElementById('find')){rememberSearchOrigin();query=e.target.value;paintRows(true);}
});
document.body.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  const help=Entry.outside.openHelp(document);
  if(help){
   e.preventDefault();e.stopPropagation();help.open=false;
   help.querySelector('summary')?.focus({preventScroll:true});return;
  }
 }
 if(e.target.id==='find'&&orderSearchOpen){
  if(e.key==='Enter'&&!e.isComposing&&!searchComposing&&e.keyCode!==229){e.preventDefault();if(!releaseLocked&&!busy){interactionFeedback.play(e);submitOrderSearch();}}
  if(e.key==='Escape'&&!e.isComposing&&!searchComposing){e.preventDefault();if(!releaseLocked&&!busy)cancelFind();}
  return;
 }
 if(!e.target.classList.contains('plain')&&(e.key==='Enter'||e.key===' ')){
  const cell=e.target.closest('[data-search="true"]');
  if(cell){e.preventDefault();if(releaseLocked||busy)return;activateProduct(cell,e);return;}
 }
 if(!e.target.classList.contains('plain')||e.key!=='Enter')return;
 if(e.isComposing||e.keyCode===229)return;
 e.preventDefault();
 if(releaseLocked||busy)return;
 if(readPlain()===false)return;
 textMode=false;
 performProductAction(()=>screen==='count'&&!sharedCount()?nextCell():advanceOrder(),e);
});
document.body.addEventListener('pointerdown',e=>{
 rowTap=null;
 if(releaseLocked||busy||e.isPrimary===false||e.button>0)return;
 skipActUntil=0;
 // Returning from the background may leave a visible keypad with its audio
 // context closed. Only unlock here. The accepted click chooses the sound.
 if(e.target.closest('[data-act="key"]:enabled,[data-act="amend-key"]:enabled')){
  interactionFeedback.prepareKeypad?.(e);
 }
 if(e.target.closest('#find')){wantFind=true;rememberSearchOrigin();return;}
 wantFind=false;
 if(e.target.closest('[data-act="clear-find"]')){e.preventDefault();interactionFeedback.play(e);clearFind();skipAct();return;}
 if(e.target.closest('[data-act="cancel-find"]')){e.preventDefault();interactionFeedback.play(e);cancelFind();skipAct();return;}
 const find=document.getElementById('find');
 const row=productTapTarget(e.target);
 if(!row)return;
 rowTap={row,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,findFocused:!!find&&document.activeElement===find};
});
document.body.addEventListener('pointermove',e=>{
 if(!rowTap||rowTap.id!==e.pointerId)return;
 if(Math.hypot(e.clientX-rowTap.x,e.clientY-rowTap.y)>10)rowTap.moved=true;
},{passive:true});
document.body.addEventListener('pointercancel',()=>{if(rowTap)skipAct();rowTap=null;});
document.body.addEventListener('pointerup',e=>{
 if(!releaseLocked&&!busy&&e.isPrimary!==false&&e.target.closest('[data-act="key"]:enabled,[data-act="amend-key"]:enabled'))interactionFeedback.prepareKeypad?.(e);
 const tap=rowTap;if(!tap||tap.id!==e.pointerId)return;rowTap=null;
 const moved=tap.moved||Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>10;
 if(moved||productTapTarget(e.target)!==tap.row){skipAct();return;}
 if(!tap.findFocused)return; // Normal click/keyboard activation remains native.
 e.preventDefault();skipAct();if(releaseLocked||busy||tap.row.disabled)return;
 try{activateProduct(tap.row,e);}catch(err){toast(Entry.sheet.message(err));}
});
document.body.addEventListener('focusin',e=>{
 if(e.target.id!=='find')return;
 rememberSearchOrigin();
 if(!(keypad||textMode)){wantFind=false;scrollSearch();return;}
 if(!wantFind){e.target.blur();return;}
 wantFind=false;
 const y=searchScroll;
 const cat=searchCat;
 setTimeout(()=>{try{if(closePad()===false){blurFind();render();return;}searchScroll=y;searchCat=cat;const f=document.getElementById('find');if(f)f.focus({preventScroll:true});}catch(err){blurFind();toast(err.message||'没有保存');}},0);
});
document.body.addEventListener('compositionstart',e=>{if(orderSearchOpen&&e.target.id==='find')searchComposing=true;});
document.body.addEventListener('compositionend',e=>{if(orderSearchOpen&&searchComposing&&e.target.id==='find'&&e.target===document.getElementById('find')){searchComposing=false;query=e.target.value;paintRows(true);}});
if(window.visualViewport)window.visualViewport.addEventListener('resize',()=>{if(textMode)scrollActive();else scrollSearch();});
document.body.addEventListener('submit',async e=>{
 if(e.target.id!=='login'&&e.target.id!=='pass')return;
 e.preventDefault();
 if(accountSubmitting||releaseLocked)return;
 accountSubmitting=true;
 try{
 if(!releaseLocked&&!busy&&(e.target.id==='login'||e.target.id==='pass'))interactionFeedback.play(e);
 if(e.target.id==='login'){e.preventDefault();const form=e.target;try{if(!auth)throw Error('云端尚未连接，请联网后刷新重试。本机草稿仍保留。');await signInWithEmailAndPassword(auth,A.accountEmail(form.elements.account.value),form.elements.password.value);}catch(err){toast(A.authErrorText(err.code,err.message)||err.message||'登录失败');}finally{form.elements.password.value='';}}
 if(e.target.id==='pass'){e.preventDefault();const form=e.target;const problem=A.passwordChangeError(form.elements.current.value,form.elements.next.value,form.elements.confirm.value);if(problem){toast(problem);return;}try{await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,form.elements.current.value));await updatePassword(user,form.elements.next.value);toast('密码已改');}catch(err){toast(A.authErrorText(err.code,err.message,'password')||err.message);}finally{form.reset();}}
 }finally{accountSubmitting=false;}
});
window.addEventListener('beforeunload',e=>{if(amendLocked()||localSaveFailed||orderDirty||editId&&editRaw!==orderValue(editId,editField)){e.preventDefault();e.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){wakeNeeded=true;productSpeech.stop();interactionFeedback.stop();orderEdited();flushOrder();flushCloud();}});
window.addEventListener('pagehide',()=>{wakeNeeded=true;productSpeech.stop();interactionFeedback.stop();orderEdited();flushOrder();flushCloud();});
window.addEventListener('pageshow',e=>{if(e.persisted){focusAway=false;wakeNeeded=true;recheckOnReturn();}});
if(PRODUCTION){
 // Wait for login restoration and the current shop order. A failed save or
 // an unsent amendment remains higher priority even between retry attempts.
 if(window.ccxIntroHD)warmIntro(window.ccxIntroHD,()=>sessionEpoch>0&&!releaseLocked&&!sample&&
  (!user||member&&(!peerEnabled||peerLatest))&&!busy&&!firstRead&&!wakeFailed&&!cloudConflict&&
  !(peerBase&&cloudPending)&&!amendmentCell&&!amendLocked()&&!orderLocalFailed&&
  !wakeRead&&!noticeDetailFlight&&!cloudReading&&!cloudWriting&&!peerFlight&&!peerRestoreFlight&&
  !orderFlight&&!orderStageWriting&&!keypad&&!textMode&&!editId&&!orderDirty&&!localSaveFailed);
 window.addEventListener('blur',()=>{focusAway=true;noticeCleanupSignal('stop');});
 window.addEventListener('focus',foregroundFocus);
 window.addEventListener('pagehide',endReturnPanel);
}
// Pure read, repeated at the activation handshake and immediately before reload.
// Never flush, round or dismiss an input in order to make a release eligible.
function updateBlocker(){
 try{
  if(navigator.onLine!==true||isolatedDraft)return '请先联网并核对本机盘货';
  if(document.hidden||document.visibilityState!=='visible')return '请回到当前页面后再更新';
  if(localBlocked||localSaveFailed||orderLocalFailed)return '本机记录未能读写，请先保留备份并核对';
  if(localConflict||cloudConflict||peerConflict||cellReview||orderAutoBlocked)return '请先核对盘货冲突和未保存的修改';
  if(keypad||textMode||editId||amendmentCell||searchComposing||orderSearchOpen||setup84||
    document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"]'))return '请先完成当前输入并收起键盘或选择框';
  if(preparedExport)return '请先收起订货文字预览';
  if(amendLocked()||currentAmendment()?.requestId)return '请先核对并保存订单修改';
  if(criticalTransfers||busy||vaultRunning||peerFlight||peerRestoreFlight||cloudWriting||orderStageWriting||orderFlight||
    document.querySelector('dialog[open]'))return '请等待当前操作完成';
  if([...document.querySelectorAll('#login input,#pass input,#restoreFile')].some(input=>input.value))
   return '请先完成账号输入或备份操作';
  if(window.ccxNoticeNavigation?.hasPending?.()||noticeDetailFlight)return '请先核对通知中的订单';
  if(cloudPending||cloudPhase==='failed'||orderDirty||orderMutation||orderLocalRaw||peerDirty()||dirtyCount()||
    (order&&orderSaveNotice?.id===order.id&&orderSaveNotice.epoch===sessionEpoch&&orderSaveNotice.phase!=='saved'))
   return '还有修改未同步，请先核对保存结果';
  // An incomplete decimal can survive closing the window or deferring a row,
  // even when the draft has already synced and no keyboard is visible.
  if(draft?.status==='draft'&&Object.values(draft.items).some(row=>[row.quantity,row.stock].some(
   value=>/^\d*\.$/.test(String(value??'').trim()))))return '盘货里有未输完的小数，请先核对';
  if(!PRODUCTION||sample||releaseLocked||configFailed||!entryVerified()||!auth||auth.currentUser?.uid!==user?.uid)
   return '正在核对账号和当前订单，请稍后更新';
  if(user&&(!member||!shopLive()||!peerViewing||!peerApi||!cloudReady||firstRead||cloudReading||wakeNeeded||wakeGate()||
    !peerLatest||!peerBase||!draft||draft.id!==peerLatest.localId||draft.id!==peerBase.localId||
    peerBase.revision!==peerLatest.revision||peerBase.stage!==peerLatest.stage||
    (peerLatest.stage==='draft'?draft.status!=='draft'||order:
     peerLatest.stage!=='finalized'||!order||order.orderStage!=='finalized'||order.id!==peerLatest.orderId||
     !order.mutationId||order.mutationId!==peerLatest.mutationId||detailNeedsRetry())))
   return '请先核对当前共同单和提交结果';
  // A second tab can write just before its storage event reaches this page.
  if(localStorage.getItem(KEY)!==lastLocalRaw||(order&&orderLocalKey&&localStorage.getItem(orderLocalKey)!==orderLocalRaw))
   return '本机记录已变化，请先核对其他页面的修改';
  return '';
 }catch{return '暂时无法确认保存状态，请稍后再试';}
}
// A single independent strip, outside the editor. Never re-render an order,
// move focus or alter form fields just because a download finished.
const updater=PRODUCTION?window.ccxUpdate:null;
let updateHint=null,hintTimer,offeredBuild='',criticalTransfers=0;
function versionSection(){
 if(!updater||sample)return '';
 return toolSection('updates','版本与更新',
  '<div class="update-info"><dl>'+
  ['当前使用的程序编号','已下载并校验','服务器最新发布','上次成功检查'].map((label,i)=>'<dt>'+label+'</dt><dd data-edition="'+i+'"></dd>').join('')+
  '</dl><p data-edition="4" class="muted"></p><p data-edition="5" role="status"></p>'+
  '<div class="update-actions"><button class="ghost" type="button" data-upgrade="check">检查更新</button>'+
  '<button class="primary" type="button" data-upgrade="apply" hidden>现在更新</button></div></div>');
}
function releaseIdle(s){
 return !s.notice&&!s.later&&!s.checking&&!s.applying&&!s.reloadFailed&&s.ready&&s.verified&&
  !document.getElementById('ccx-welcome')&&window.scrollY<10&&member&&screen==='order'&&
  order?.orderStage==='finalized'&&!query&&!updateBlocker();
}
function paintUpdate(){
 if(!updater)return;
 const s=updater.getState(),pending=!!s.ready&&s.ready!==s.current;
 const tab=document.querySelector('.tabs [data-tab="more"]');
 if(tab){
  tab.classList.toggle('has-release',pending);
  if(pending)tab.setAttribute('aria-label','更多，有新版可用');else tab.removeAttribute('aria-label');
 }
 const card=document.querySelector('.update-info');
 if(card){
  const date=s.checked?new Date(s.checked).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'尚未核实';
  const values=[s.current,s.ready||'无待更新版本',s.verified?s.latest:'暂未核实',date,
   s.verified&&s.summary?'本版变化 · '+s.summary:'',
   s.applying?'正在切换版本…':s.checking?'正在检查更新…':s.message||(pending?'新版已准备好':'')];
  for(const el of card.querySelectorAll('[data-edition]')){
   const value=values[el.dataset.edition];
   if(el.textContent!==value)el.textContent=value;
   el.hidden=!value;
  }
  for(const el of card.querySelectorAll('button')){
   el.disabled=s.applying||s.checking;
   if(el.dataset.upgrade==='apply')el.hidden=!pending||!s.verified;
  }
 }
 if(updateHint){
  const allowed=releaseIdle(s);
  if(!allowed||offeredBuild!==s.ready){updateHint.remove();updateHint=null;}
  else return;
 }
 if(offeredBuild===s.ready||!releaseIdle(s)||hintTimer)return;
 hintTimer=setTimeout(()=>{
  hintTimer=null;
  const next=updater.getState();
  if(next.ready!==s.ready||!releaseIdle(next)||offeredBuild===next.ready)return;
  offeredBuild=next.ready;
  const hint=updateHint=document.createElement('aside');
  hint.className='release-strip';
  hint.innerHTML='<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 0 1 15-4l2 2m0-6v6h-6M21 14a9 9 0 0 1-15 4l-2-2m0 6v-6h6"/></svg>'+
   '<div><strong>新版已准备好</strong><span>更新后将重新打开页面</span></div>'+
   '<button type="button" data-upgrade="later">稍后</button>'+
   '<button class="primary" type="button" data-upgrade="apply">现在更新</button>';
  app.before(hint);
 },900);
}
if(updater){
 updater.bind(updateBlocker,()=>screen);
 window.addEventListener('ccx-update-change',paintUpdate);
 window.addEventListener('ccx-opening-done',paintUpdate);
 document.addEventListener('visibilitychange',paintUpdate);
 // Dismiss at the next settled render, never move the row under a finger.
 document.addEventListener('focusin',()=>{if(updateHint)paintUpdate();});
 document.addEventListener('click',async e=>{
  const button=e.target.closest?.('[data-upgrade]');
  if(!button||button.disabled)return;
  e.stopPropagation();
  const action=button.dataset.upgrade;
  if(action==='later')return updater.later();
  if(action==='check')return updater.check();
  if(action!=='apply')return;
  const strip=!!button.closest('.release-strip');
  await updater.apply();
  const s=updater.getState();
  if(strip&&!s.applying&&s.message)toast(s.message);
 },true);
}

function networkStatus(){
 const note=document.getElementById('network-note');
 if(note)note.hidden=entryPhase==='retry'||typeof navigator==='undefined'||navigator.onLine!==false;
}
networkStatus();
window.addEventListener('online',()=>{networkStatus();if(entryPhase==='retry'&&retryAccount){retryAccount();return;}updateReturnPanel();if(!archiveAmounts&&user&&member)void loadArchives();loadReferences();if(shopLive())wakeNeeded=true;recheckOnReturn();updateSupplierNetworkNotes();flushOrder();if(cloudPending)flushCloud();paintBackupStatus();});
window.addEventListener('offline',()=>{networkStatus();updateReturnPanel();updateSupplierNetworkNotes();if(!peerEnabled||peerBase?.stage!=='finalized')cloudPending=true;paintBackupStatus();});
window.addEventListener('storage',e=>{
 if(e.key===KEY&&e.newValue!==lastLocalRaw){localConflict=true;clearTimeout(cloudTimer);paintBackupStatus();}
 else if(e.key?.startsWith(KEY+Entry.dispatch.keyPrefix))refreshDispatchMemory();
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){focusAway=false;recheckOnReturn();if(cloudPending)flushCloud();}else endReturnPanel();});
if(PRODUCTION&&window.ccxPhone?.noticeAccess){
 window.addEventListener('ccx-notice-access',()=>noticeCleanupSignal('access'));

 window.addEventListener('pagehide',()=>noticeCleanupSignal('stop'));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)noticeCleanupSignal('stop');});
 document.addEventListener('close',()=>noticeCleanupSignal(),true);
 const welcome=document.getElementById('ccx-welcome');
 if(welcome&&typeof MutationObserver==='function'){
  const observer=new MutationObserver(()=>{
   if(!welcome.isConnected){observer.disconnect();noticeCleanupSignal();orderThread.painted();}
  });
  observer.observe(welcome.parentNode,{childList:true});
 }
}

async function loadList(){
 const box=document.getElementById('cloudList');if(!box||!api)return;
 const request=latestRequest,epoch=sessionEpoch;
 box.innerHTML=lookupHtml();await findOrders(directoryDate);
 // Never let a background refresh supersede an explicit latest-order tap.
 if(epoch===sessionEpoch&&request===latestRequest&&screen==='more')await checkLatest();
}
let isolatedDraft=false,approvalRequired=false;
async function approveCount(data){
 const current=auth.currentUser;
 if(!current||current.uid!==user?.uid)throw Error('账号已变化，请重新核对');
 const token=await current.getIdToken();
 let response;
 try{response=await fetch('https://ccx-order-notices.q414994573.workers.dev/validate-count',{
 method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
 body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});}
 catch{throw Error('暂时无法联网核验订单，尚未提交。请保留修改并重试。');}
 const ack=response.ok?await response.json():null;
 if(current.uid!==auth.currentUser?.uid||ack?.ok!==true||ack.mutationId!==data.mutationId||ack.revision!==data.revision)throw Error('未通过云端核验，已暂停提交，请保留本机备份');
}
// Keep the original draft in place on a shared phone. Never reattribute it.
function selectLocalAccount(uid){
 if(!peerEnabled||sample||!uid)return;
 let key=MODE.key;
 try{
  const owner=JSON.parse(localStorage.getItem(key)||'null')?.backupUid;
  if(owner&&owner!==uid||localStorage.getItem(key+':account:'+uid)!==null)key+=':account:'+uid;
 }catch{localBlocked=true;return;}
 if(KEY===key)return;
 KEY=key;draft=null;peerSavedBase=null;lastLocalRaw=null;backupUid=null;
 cloudBase=undefined;cloudAt=null;cloudPending=false;localBlocked=false;localConflict=false;localSaveFailed=false;
 pos=0;field='stock';screen='count';loadLocal();
}
function openLocalOnly(u){
 if(!u||!peerEnabled||sample||localBlocked||!draft||!peerSavedBase||draft.status!=='draft')return false;
 try{
  const e=JSON.parse(lastLocalRaw);
  if(e.backupUid!==u.uid||peerSavedBase.localId!==draft.id||peerSavedBase.stage!=='draft'||peerSavedBase.draft.id!==draft.id)return false;
  Recovery.validate(draft,source);Recovery.validate(peerSavedBase.draft,source);
 }catch{return false;}
 finishEntry('offline');
 isolatedDraft=true;peerApi=null;screen='count';peerBase=peerSavedBase;peerViewing=true;
 status='离线盘货 · 仅存本机，联网后核对';render();return true;
}
function localProductName(p){
 return [Flow.largeName(p),Entry.labels.small(p)].filter(Boolean).join(' · ');
}
function localOnlyHtml(){
 const rows=draft.catalog.filter(p=>Core().inScope(draft,p));
 return '<div class="bar"><strong>离线盘货 · '+E(draftDate(draft))+'</strong><p>仅保存到本机。联网后重新打开核对，不能定稿或发送。</p><button data-act="offline-retry">重新连接</button><input id="local-find" placeholder="搜索商品" aria-label="搜索本机商品"></div>'+
 rows.map(p=>{
  const r=draft.items[p.id],state=Shared.result.current(draft,p.id),name=localProductName(p);
  const label=state==='已订'?r.quantity+r.unit:state==='未盘'&&r.quantity?'输入未完成':state;
  const hold=state==='待定'?'':'<span><button class="ghost" data-act="local-defer" data-id="'+E(p.id)+'" aria-label="'+E(name+' 设为待定')+'">设为待定</button></span>';
  return '<div class="card" data-local-row="'+E(p.id)+'"><div class="latest-action"><button class="ghost" data-act="local-change" data-id="'+E(p.id)+'">'+E(name)+'　'+E(label)+'</button>'+hold+'</div></div>';
 }).join('');
}
async function changeLocal(id,hold=false){
 const writable=()=>isolatedDraft&&user&&auth.currentUser?.uid===user.uid&&!localConflict&&!localBlocked;
 if(!writable())return;
 const p=draft.catalog.find(p=>p.id===id);
 if(!p||!Core().inScope(draft,p))return;
 const r=draft.items[id],options=C.units.choices[id],title=localProductName(p);
 let raw,unit=r.unit;
 if(!hold){
  const body=options?'输入正数后选择订货单位。输入 0 直接保存为本次不订。'+(unit?'原单位为 '+unit+'。':''):'输入数量（'+unit+'），0 表示本次不订';
  const s=await decision({title,body,action:options?'确认数量':'保存到本机',input:r.quantity});
  if(s===null||!writable())return;
  raw=s.trim();
  if(Core().number(raw)===null){toast('请输入有效数量，最多三位小数');return;}
  if(options&&Number(raw)>0){
   // Keep both answers out of the draft until a complete choice is confirmed.
   unit=await decision({title,body:'选择订货单位并保存到本机，数量不会自动换算。',choices:options.map(([u,n])=>[u,raw+' '+u+' · '+n])});
   if(unit===null||!writable())return;
   if(!Shared.result.validUnit(id,unit)){toast('请选择订货单位');return;}
  }
 }
 const old=draft;draft=C.clone(old);
 try{
  if(hold){
   (draft.deferred??={})[id]=true;draft.seen[id]=false;draft.items[id].processed=false;
   draft.contentVersion++;
  }else{
   if(unit!==r.unit)Core().edit(draft,id,'unit',unit);
   Core().edit(draft,id,'quantity',raw);Core().finish(draft,id,Number(raw)===0);
   if(Number(raw)===0)Shared.trace.hint(draft,id,user.uid,'zero');
   markSeen(id,true);
  }
  Recovery.validate(draft,source);draft.savedAt=Date.now();saveLocalEnvelope();
 }catch(e){draft=old;toast(Entry.sheet.message(e));return;}
 const q=document.getElementById('local-find').value;render();
 const input=document.getElementById('local-find');input.value=q;input.dispatchEvent(new Event('input',{bubbles:true}));toast('已保存在本机');
}
function checkpoint(record){
 if(!user||!record||sample||record.stage!=='draft')return;
 try{
  Recovery.validate(record.draft,source);
  const key=KEY+':verified:'+user.uid;
  const last=JSON.parse(localStorage.getItem(key)||'null');
  if(last?.revision>=record.revision)return;
  localStorage.setItem(key,JSON.stringify({draft:record.draft,revision:record.revision,at:Date.now()}));
 }catch{/* A spare copy may never replace or block the primary draft. */}
}
function onlineStandby(){return location.hostname==='ccx-standby-414994573.pages.dev';}
function toolsHealth(){
 if(!member||sample)return '';
 const about=onlineStandby()?'<p>独立备用站仅供在线使用，不提供离线安装。请先核对云端进度。</p>':
  '<p>主站应急入口沿用此处的本机资料。独立备用站需要单独登录，未同步的输入不会随之转移。</p><p id="cache-health">展开后检查本机缓存</p>';
 return '<details class="card" id="ccx-health"><summary>系统诊断与恢复</summary><p>目录 '+source.products.length+' 项 · '+(exportOffline()?'离线':'网络已连接')+'</p><p>'+E(backupMessage())+'</p><p>最近同步 '+(cloudAt?E(Time.show(cloudAt)):'尚未确认')+'</p>'+about+'<button class="ghost" data-act="verified-copy">下载上次核验的草稿副本</button></details>';
}
function checkOfflineShell(service,Channel,timeout=5000){
 // A first visit may have an active worker but no controller until next launch.
 return new Promise(resolve=>{
  let channel,done=false;
  const finish=text=>{
   if(done)return;
   done=true;clearTimeout(timer);channel?.port1.close();resolve(text);
  };
  const timer=setTimeout(()=>finish('检查超时，请联网后重新打开检查'),timeout);
  async function inspect(){
   if(!service||!Channel)return finish('此浏览器无法检查离线资源');
   const worker=service.controller||(await service.getRegistration('./'))?.active;
   if(done)return;
   if(!worker)return finish('离线资源尚未就绪，请联网后重新打开');
   channel=new Channel();
   channel.port1.onmessage=({data})=>{
    if(typeof data?.ok!=='boolean'||!data.version)return finish('无法核实离线资源，请联网后重试');
    finish('离线清单编号 '+data.version+' · 离线资源'+(data.ok?'完整'+(service.controller?'':'，重开后生效'):'未齐，请联网重开'));
   };
   worker.postMessage('ccx-shell-status',[channel.port2]);
  }
  inspect().catch(()=>finish('无法核实离线资源，请联网后重试'));
 });
}
let healthRequest=0;
document.addEventListener('toggle',async e=>{
 if(e.target.id!=='ccx-health')return;
 const request=++healthRequest;
 if(!e.target.open)return;
 const el=e.target.querySelector('#cache-health');
 if(!el)return;
 el.textContent='正在检查离线资源…';
 e.target.querySelector('[data-storage-estimate]')?.remove();
 try{
  const message=await checkOfflineShell(navigator.serviceWorker,globalThis.MessageChannel);
  if(request!==healthRequest||!el.isConnected)return;
  el.textContent=message;
 }catch{if(request===healthRequest)el.textContent='无法核实离线资源，请联网后重试';}
 try{
  const stats=await navigator.storage.estimate();
  if(stats.quota&&request===healthRequest&&el.isConnected){
   const line=document.createElement('p');line.dataset.storageEstimate='';
   line.textContent='已用 '+Math.ceil(stats.usage/1048576)+' MB，估算配额 '+Math.floor(stats.quota/1048576)+' MB';
   el.after(line);
  }
 }catch{}
},true);
function filterLocal(text,rows){
 const hits=searchMatches(text,true);
 for(const row of rows)row.hidden=!hits.has(row.dataset.localRow);
}
document.addEventListener('input',e=>{
 if(e.target.id==='local-find'&&isolatedDraft)filterLocal(e.target.value,app.querySelectorAll('[data-local-row]'));
});
function choiceAuthor(record,id){
 // The last editor of the order may have changed a different product.
 const event=Shared.trace.events(record.draft).findLast(e=>e.id===id);
 if(event?.b===Shared.trace.state(record.draft,id)&&event.n)return event.n;
 return (!record.draft.trace&&!record.body?.includes('"pendingReviews"')&&record.updatedByName)||'云端';
}
function choiceLabel(d,id){
 const r=d.items[id],hold=d.deferred?.[id];
 if(r.quantity)return (hold?'待定 · ':'')+r.quantity+' '+(r.unit||'单位未选');
 if(hold)return '待定';
 return r.decision==='skip'?'本次不订':'未盘（空白）';
}
function choiceInfo(id){
 const p=draft.catalog.find(p=>p.id===id);
 return {name:[Flow.largeName(p),Entry.labels.small(p)].filter(Boolean).join(' · '),
  mine:(member?.name||'本机')+' '+choiceLabel(draft,id),
  theirs:choiceAuthor(peerLatest,id)+' '+choiceLabel(peerLatest.draft,id)};
}
function cellReviewButton(){
 if(!cloudConflict||!peerBase||peerLatest?.stage!=='draft'||peerBase.localId!==peerLatest.localId||draft?.id!==peerBase.localId)return '';
 const ids=Shared.conflicts(peerBase.draft,draft,peerLatest.draft);
 if(!ids?.length)return '';
 const {name,mine,theirs}=choiceInfo(ids[0]);
 return `<button class="choice-review" type="button" data-act="resolve-cells"><strong>${E(name)} · 核对${ids.length>1?' '+ids.length+' 项':''}冲突 ›</strong><span>${E(mine)}　/　${E(theirs)}</span></button>`;
}
function keypadReview(){
 if(!cloudConflict||!peerEnabled||order||sample)return '';
 const clash=cellReviewButton();
 if(clash)return clash;
 if(peerBase&&peerLatest?.localId===peerBase.localId&&peerLatest.stage==='draft'&&peerLatest.revision===peerBase.revision)
  return '<button class="choice-review" type="button" data-act="resolve-cells">本机输入已保留 · 重新核对云端</button>';
 return '<button class="choice-review" type="button" data-act="peer-remote">保留本机副本，打开最新共同单</button>';
}
function reviewSlot(){return !order&&peerEnabled?'<div data-cell-review role="status">'+keypadReview()+'</div>':'';}
async function resolveCells(){
 // A marker advances the shared revision, so use its receipt for the review
 // rather than letting the phone cancel its own open decision sheet.
 if(reviewPosting&&reviewPosting.client===peerApi){
  const pending=reviewPosting;
  await Promise.race([pending.task,new Promise(resolve=>setTimeout(resolve,1200))]);
  if(pending.client!==peerApi)return;
 }
 if(cellReview||!cloudConflict||!peerBase||!peerLatest||peerLatest.stage!=='draft'||peerBase.localId!==peerLatest.localId||peerFlight||order||!peerViewing)return;
 const original=peerBase,head=peerLatest,client=peerApi,epoch=sessionEpoch;
 const token=peerLocalToken(),serial=localSerial;
 const current=()=>epoch===sessionEpoch&&client===peerApi&&original===peerBase&&cloudConflict&&peerViewing&&
   !peerFlight&&!order&&token===peerLocalToken()&&serial===localSerial&&!localBlocked&&!localConflict;
 const review=cellReview={revision:head.revision,asking:false};
 try{
  const remote=head.draft,base=C.clone(original.draft),local=C.clone(draft);
  const ids=Shared.conflicts(base,local,remote);
  if(!ids)throw Error('日期、范围或库存有变化，请保留本机副本并核对当前单');
  for(const id of ids){
   const {name,mine,theirs}=choiceInfo(id);
   review.asking=true;
   const pick=await decision({feedback:interactionFeedback.play,title:name+' · 订货冲突',body:'两份数量不会相加。请确认这件商品最后订多少。',choices:[['1','保留本机　'+mine],['2','采用云端　'+theirs]]});
   review.asking=false;
   if(!['1','2'].includes(pick)||!current()||peerLatest?.revision!==head.revision)return;
   Shared.copyChoice(pick==='1'?base:local,remote,id);
  }
  // Only conflict resolutions require this extra read. The subsequent save
  // remains a transaction, catching updates between the check and the write.
  if(client||local.scope){
   if(exportOffline()||!client?.read)throw Error('请联网核对最新数量，本机输入已保留');
   const fresh=await client.read();
   if(!current())return;
   if(!fresh||fresh.revision<head.revision||peerLatest?.revision>fresh.revision)throw Error('暂未核实最新版本，请重新核对');
   if(fresh.revision!==head.revision||fresh.localId!==head.localId||fresh.stage!==head.stage||
      fresh.mutationId!==head.mutationId||Shared.signature(fresh.draft)!==Shared.signature(remote)){
    peerReceive(fresh,true);
    if(cloudConflict)toast('共同单又有变化，请核对新数量');
    return;
   }
  }
  if(!current()||peerLatest?.revision!==head.revision||peerLatest?.mutationId!==head.mutationId)return;
  const merged=Shared.merge(base,local,remote);Recovery.validate(merged,source);
  const before=openDraftChoice();
  peerKeepLocal();
  draft=merged;peerBase=peerLatest;cloudConflict=false;peerConflict='';cloudReady=true;
  rebaseOpenChoice(before,head);
  cloudPending=peerDirty();cloudPhase=cloudPending?'waiting':'saved';localSerial++;
  cloudAt=Time.millis(head.updatedAt)||Date.now();
  saveLocalEnvelope();checkpoint(head);render();
  if(cloudPending)await peerSave();else clearChoiceReview();
 }finally{if(cellReview===review)cellReview=null;}
}

async function loadArchives(){
 const account=user,epoch=sessionEpoch;
 if(!account||!member||!phonePushUrl||sample)return;
 const sequence=++archiveRequest;
 const isCurrent=()=>epoch===sessionEpoch&&sequence===archiveRequest;
 try {
  const token=await account.getIdToken();
  if(!isCurrent())return;
  const [catalog,response]=await Promise.all([
   fetch('../catalog-legacy.json',{cache:'no-store'}),
   fetch(phonePushUrl+'/order-history',{method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error'})
  ]);
  if(!isCurrent())return;
  if(response.status===401||response.status===403){
   archives=[];archiveAmounts=null;throw Error('denied');
  }
  if(!catalog.ok||!response.ok)throw Error('unavailable');
  const [data,history]=await Promise.all([catalog.json(),response.json()]);
  if(!isCurrent())return;
  if(!Array.isArray(data.products)||!history.amounts||typeof history.amounts!=='object'||history.day!=='2026-10-18')throw Error('invalid history');
  archiveAmounts=history.amounts;
  archives=[{date:history.day,products:data.products.map(p=>({name:p.name,alias:p.alias,order:history.amounts[p.id]?.[1],unit:p.unit}))}];
  archiveNotice='';
 }catch(error){
  if(!isCurrent())return;
  archiveNotice=error.message==='denied'?'当前账号无权查看历史归档。':'历史归档暂时无法读取，请联网后重新打开。';
 }
 if(screen==='more'&&['archive','history'].includes(morePane)||screen==='order'&&!keypad&&!textMode&&!editId)render();
}
// The updater may observe this state, but cannot trigger an auth read.
function entryVerified(){
 if(!PRODUCTION||releaseLocked||accountSubmitting||isolatedDraft||exportOffline()||
    window.ccxNoticeNavigation?.hasPending?.()||wakeRead||wakeFailed||watchFailure||cachedHead)return false;
 if(entryPhase==='signed-out')return !user&&!auth?.currentUser;
 return !!(entryPhase==='ready'&&member&&user&&auth?.currentUser?.uid===user.uid&&
  (!peerEnabled||shopLive()&&peerLatest&&!firstRead&&!currentDetail()&&!detailNeedsRetry()&&!wakeGate()));
}
function finishEntry(phase,handoff=false){
 if(!PRODUCTION)return;
 clearTimeout(entryTimer);retryAccount=null;entryPhase=phase;
 if(!handoff){entryVisual?.stop();entryVisual=null;}
 const tabs=document.querySelector('.tabs');
 if(tabs)tabs.hidden=!['ready','signed-out'].includes(phase);
 networkStatus();
}
function checkingAccount(){
 if(!PRODUCTION)return;
 finishEntry('waiting',true);
 app.innerHTML='';
 const label='正在核对账号';
 if(entryVisual)entryVisual.update({label,problem:false,retry:null});
 else entryVisual=cloudWait?.begin('a',{label});
}
function accountFailure(retry,denied=false){
 finishEntry(denied?'denied':'retry');
 if(denied){
  app.innerHTML='<div class="card"><h1>暂无门店权限</h1><p>此账号已登录，暂时不能查看门店订单。</p><button class="primary" type="button" data-act="logout">退出登录</button></div>';
  return;
 }
 retryAccount=retry;
 const label=exportOffline()?'网络已断开，联网后请重试':'暂未核实账号，请重试';
 entryVisual=cloudWait?.begin('a',{label,ready:true,problem:true,retry:()=>{
  if(entryPhase!=='retry')return;
  if(exportOffline()){toast('请联网后重试');return;}
  if(retry)retry();else location.reload();
 }});
}
async function boot(){
 if(PRODUCTION){
  const u=new URL(location.href);
  if(u.searchParams.has('order')||u.searchParams.has('sample')){u.searchParams.delete('order');u.searchParams.delete('sample');historyReplace(u);}
 }
 let cfg={enabled:false};
 try{
  // Only the main page starts the public configuration request during parsing.
  const early=PRODUCTION&&window.ccxBootConfig;
  if(early)delete window.ccxBootConfig;
  if(PRODUCTION){
   // Retain the original help links for the existing startup failure handler.
   const help=document.getElementById('ccx-start-help');
   if(help)help.hidden=true;
   entryVisual=cloudWait?.begin('a',{label:'正在载入盘货资料'});
  }
  const config=(async()=>{
   const response=await (early||fetch('./firebase-config.json',{cache:'no-store'}));
   if(!response?.ok)throw Error('云端配置请求失败');
   return response.json();
  })();
  const parsed=PRODUCTION?await readWithLimit(config,16000):await config;
  if(!parsed||typeof parsed!=='object'||typeof parsed.enabled!=='boolean')throw Error('云端配置格式错误');
  cfg=parsed;
 }catch(e){configFailed=true;}

 if(PRODUCTION&&configFailed){
  finishEntry('failed');
  app.innerHTML='<div class="card"><h1>暂时无法连接川川香</h1><p>请检查网络，本机草稿仍保留。</p><a href="./">重新连接</a></div>';
  document.querySelector('.tabs')?.setAttribute('hidden','');return;
 }
 if(PRODUCTION&&!cfg.enabled){finishEntry('failed');app.innerHTML='<div class="card"><h1>新版正式入口准备中</h1><p>尚未启用，不会读取或改写你的盘货数据。</p><a href="./">重新连接正式入口</a></div>';document.querySelector('.tabs')?.setAttribute('hidden','');return;}
 releaseLocked=false;
 const assets=Promise.all(['../current-order.json','../redesign-preview/aliases.json'].map(async url=>(await fetch(url,{cache:'no-store'})).json()));
 const [catalogFile,aliasFile]=PRODUCTION?await readWithLimit(assets,16000):await assets;
 source=catalogFile;
 aliasById=new Map(aliasFile.items.map(item=>[item.id,item.aliases]));
 const expectedSize=Core().catalogSize; // Current catalog contract, never trust the downloaded JSON length alone.
 if(!source.products||source.products.length!==expectedSize)throw Error('商品目录应为'+expectedSize+'种，请刷新更新');
 phonePushUrl=PRODUCTION&&cfg.phonePushUrl?cfg.phonePushUrl:null;
 approvalRequired=PRODUCTION&&cfg.verifyFinalOrders===true;peerEnabled=cfg.sharedCounts===true;loadLocal();
 if(PRODUCTION){
  const tidy=()=>{if(document.hidden)return;try{
   Entry.storageCleanup.dailyDuplicates(localStorage,{key:KEY,source,legacy:true,activeIds:[draft?.id,peerLatest?.localId,order?.id]});
  }catch{/* Keep recovery data when storage is unavailable or another tab changed it. */}};
  setTimeout(tidy,8000);setInterval(tidy,86400000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(tidy,8000);});
 }
 const params=new URLSearchParams(location.search);
 const sampleKind=PRODUCTION?null:params.get('sample');
 if(sampleKind)buildSample(sampleKind==='boss'||sampleKind==='yellow'?sampleKind:'order');
 try{
  if(!cfg.enabled){status=configFailed?'云端配置加载失败，尚未连接云端。本机草稿仍可继续盘货或下载备份；联网后刷新重试。':'云端没打开。本机照样能盘货。';render();return;}
  const firebaseApp=initializeApp(cfg.firebase);auth=getAuth(firebaseApp);db=getFirestore(firebaseApp);
  checkingAccount();
  if(PRODUCTION)entryTimer=setTimeout(()=>{if(entryPhase==='waiting')accountFailure(null);},16000);
  const observeAccount=async u=>{
   resetMoreSettings();
   noticeCleanupSignal('stop');endReturnPanel();
   if(entryPhase!=='waiting'){cloudWait?.reset();entryVisual=null;}
   focusAway=false;
   firstRead=null;retireDetail();orderOpenRequest++;wakeRead=null;wakeFailed=null;failedDetail=null;
   Entry.sheet.cancel();setup84=null;vaultRunning=false;vaultStatus='';
   traceRefresh=statsRefresh=null;document.querySelector('.ccx-trace')?.close();document.querySelector('#ccx-order-stats')?.close();
   orderThread.reset();threadLaunch='';threadRestore=null;isolatedDraft=false;productSpeech.stop();interactionFeedback.stopKeypad?.();if(peerBase)peerSavedBase=peerBase;amendment=null;amendmentCell=null;sessionEpoch++;baseline=null;archives=[];archiveAmounts=null;archiveNotice='';peerArchivePage=null;peerArchiveDetail=null;peerFlight=null;peerRestoreFlight=null;if(peerStop)peerStop();peerStop=null;peerApi=null;peerBase=null;peerLatest=null;peerConflict='';clearTimeout(orderTimer);orderAutoBlocked=false;orderBase=null;orderObserved='';cloudReady=false;cloudConflict=false;clearTimeout(cloudTimer);
   const authEpoch=sessionEpoch;
   latestRequest++;directoryRequest++;latestOrder=null;latestMessage='';directoryRecords=[];directoryCursor=null;directoryMore=false;directoryMessage='';
   selectLocalAccount(u?.uid);
   if(u&&backupUid!==u.uid){cloudBase=undefined;cloudAt=null;backupUid=u.uid;}
   if(user&&user.uid!==u?.uid){
    window.ccxNoticeNavigation?.reset();
    // A previous toast and preview live outside the order / account panel.
    // Keep the user's draft in its existing storage, drop only the old UI.
    clearTimeout(toast._t);
    const message=document.getElementById('toast');
    if(message){message.textContent='';if(message.style)message.style.display='none';}
    preparedExport=null;resetOrderSearch();clearKeySelection();query='';searchScroll=null;searchCat=null;
    document.body.classList.remove('order-search','key-open','text-mode','count-search','amending-order','compact-keyboard');
    if(updateHint){updateHint.remove();updateHint=null;}
   }
   const userWasSignedIn=!!user;user=u;member=null;api=null;window.ccxPhone?.session(phonePushUrl,null,!u);
   if(!sample){order=null;editId=null;editRaw=null;keypad=false;textMode=false;orderDirty=false;orderSaveNotice=null;}
   if(!u){
    finishEntry('signed-out');
    if(PRODUCTION||userWasSignedIn){screen='more';moduleScroll.more=0;morePane='';window.scrollTo?.(0,0);}
    status=peerEnabled?'请登录账号，打开当前共同盘货。':'还没登录。本机盘货可以用，云端备份要等大伟登录。';
    if(!sample)order=null;
    if(!PRODUCTION&&params.get('order')&&!sample){screen='order';status='登录后才能看这份订单。';}
    render();return;
   }
   if(PRODUCTION&&entryPhase==='signed-out')screen=draft?.status==='reviewed'?'order':'count';
   checkingAccount();
   try{
    if(exportOffline()&&openLocalOnly(u))return;
    const lookup=getDocFromServer(doc(db,'members',u.uid));
    const snap=PRODUCTION?await readWithLimit(lookup,16000):await lookup;
    if(authEpoch!==sessionEpoch)return;
    const data=snap.exists()?snap.data():null;
    if(data&&data.active===true&&['owner','editor'].includes(data.role)&&data.name){
     // Carry a visible account wait into the normal order reader, so the
     // seal stays still and only its label changes during a slow launch.
     finishEntry('ready',peerEnabled&&!!document.querySelector('#ccx-return-state')&&!document.hidden);
     member=data;void loadArchives();window.ccxPhone?.session(phonePushUrl,u);api=store(db,u.uid,'orders',data.name);status=data.name+' 已登录';
     if(peerEnabled&&!sample){
      await openSharedSession(authEpoch);return;
     }
     if(data.role==='owner')await pullDraft();
     if(authEpoch!==sessionEpoch)return;
     const id=new URLSearchParams(location.search).get('order');
     if(id&&!sample)await openOrder(id);
     else if(data.role==='owner'&&!sample&&draft?.status==='reviewed'){await resumeReviewedOrder();}
     else if(data.role==='editor'&&!sample){
      screen='order';
      const latest=await checkLatest();
      if(latest)await openOrder(latest.id,true);
      else status=latestMessage;
     }
    }else if(PRODUCTION){accountFailure(null,true);return;}
    else status='登录了，但还不能看订单';
   }catch(err){
    if(authEpoch!==sessionEpoch)return;
    if(err.code==='unavailable'&&openLocalOnly(u))return;
    if(PRODUCTION&&!member){
     accountFailure(()=>{
      if(authEpoch===sessionEpoch&&auth.currentUser?.uid===u.uid)void observeAccount(u);
     },err.code==='permission-denied');
     return;
    }
    status=Entry.sheet.message(err);
   }
   if(authEpoch!==sessionEpoch)return;
   render();if(screen==='more')loadList();
  };
  onAuthStateChanged(auth,observeAccount);
 }catch(e){
  if(PRODUCTION){app.innerHTML='';accountFailure(null);return;}
  status='云端没连上。本机照样能盘货。';
 }
 render();
}
boot().catch(e=>{
 finishEntry('failed');
 const reason=/^商品目录应为/.test(e.message)?e.message:'暂时无法载入订货资料。请检查网络后重试，本机草稿仍保留。';
 app.textContent=reason;
 const retry=document.createElement('button');retry.textContent='重新连接';retry.onclick=()=>location.reload();app.appendChild(retry);
});
