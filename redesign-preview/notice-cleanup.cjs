'use strict';
// Foreground housekeeping only. No push handler, permission requests, receipts,
// subscription changes or writes to any shared order. Never close by group.
const Time=require('./display-time.cjs');
const lifetime=8*3600000;
// Use the lower bound of the shop's verified clock. The phone's display
// timestamp and the time a delayed push appeared never extend its lifetime.
function lowerNow(p){
 return Number.isFinite(p.sinceNow)?Math.min(p.sinceNow,p.until):p.until;
}
const uuid='[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const eventTag=new RegExp('^(count-(?:'+uuid+'|[0-9]{13}))/(amend-)?('+uuid+')$','i');
const receiptId=new RegExp('^'+uuid+'$','i');
function parseCard(notification){
 try{
  const receipt=notification.data?.orderReceipt;
  if(!receipt?.order||!receiptId.test(receipt.id)||notification.data.ccxTest||
     typeof notification.close!=='function'||typeof notification.tag!=='string')return;
  const parts=eventTag.exec(notification.tag);
  if(parts)return {notification,tag:parts[0],id:parts[1],amended:!!parts[2],mutation:parts[3],receipt:receipt.id};
 }catch{}
}
function key(head){
 return head&&head.orderId&&head.mutationId&&Number.isSafeInteger(head.revision)
  ?[head.orderId,head.stage,head.revision,head.mutationId,head.date].join('/'):'';
}
function dateValid(s){
 try{return /^\d{4}-\d\d-\d\d$/.test(s)&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
 catch{return false;}
}
// Shared revisions span orders. Per-order revisions only order this one history.
function covered(order,versions,head){
 if(!order||!Array.isArray(versions)||head.stage!=='finalized'||order.orderStage!=='finalized'||
    order.id!==head.orderId||order.mutationId!==head.mutationId||order.date!==head.date||
    !Number.isSafeInteger(order.revision)||order.revision<1||versions.length!==order.revision||
    versions[0]?.mutationId!==order.mutationId||versions[0]?.orderStage!=='finalized')return null;
 const allowed=new Map(),seen=new Set();
 for(let i=0;i<versions.length;i++){
  const v=versions[i],m=v?.mutationId;
  if(!m||seen.has(m)||v.revision!==order.revision-i||v.date!==order.date||
     (v.id&&v.id!==order.id)||!['finalized','pending'].includes(v.orderStage))return null;
  seen.add(m);
  if(v.orderStage==='finalized'){
   const amended=versions[i+1]?.orderStage==='finalized';
   allowed.set(order.id+'/'+(amended?'amend-':'')+m,v);
  }
 }
 return allowed;
}
function inTime(p,ms){
 return ms!==null&&ms>p.since&&ms<=p.until;
}
function validRow(p,card,row){
 return row?.orderStage==='finalized'&&row.mutationId===card.mutation&&
   (!row.id||row.id===card.id)&&Number.isSafeInteger(row.revision)&&row.revision>0&&
   !!row.updatedBy&&row.updatedBy!==p.uid&&dateValid(row.date)&&inTime(p,Time.millis(row.updatedAt));
}
function limited(task){
 let timer;
 return Promise.race([task,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),8000);})])
  .finally(()=>clearTimeout(timer));
}
function sameSession(a,b){
 return !!b&&a.epoch===b.epoch&&a.uid===b.uid&&a.generation===b.generation&&
  a.api===b.api&&a.peer===b.peer&&a.registration===b.registration&&a.since===b.since&&
  a.scope===b.scope&&b.registration?.scope===a.scope&&a.day===b.day&&
  key(a.head)===key(b.head)&&a.cutoff===b.cutoff;
}
// Freeze the OS list before reading the server. A new card cannot join this
// batch, and an unknown/newer mutation never matches the displayed allowlist.
async function sweep(state,allowedView,attempt,arm){
 const p={...state()};
 if(!p.uid||!p.api||!p.peer||!dateValid(p.day)||!key(p.head)||!dateValid(p.head.date)||!dateValid(p.cutoff)||
    !Number.isFinite(p.until)||!Number.isSafeInteger(p.since)||p.since<0||
    !p.scope||p.registration?.scope!==p.scope||typeof p.registration.getNotifications!=='function')return;
 p.head={...p.head};
 const current=()=>{const q=state();return sameSession(p,q)?q:null;};
 const expired=p.head.date<p.cutoff;
 const eligible=q=>allowedView&&q?.shown===allowedView&&q.order===p.order&&q.versions===p.versions;
 const history=covered(p.order,p.versions,p.head);
 const allow=eligible(p)?history:null;
 const list=await limited(p.registration.getNotifications());
 if(!Array.isArray(list)||!current())return;
 const items=list.map(parseCard).filter(c=>{
  if(!c)return false;
  if(c.id!==p.head.orderId||expired||allow?.has(c.tag))return true;
  // When a complete history is available, a missing mutation could be a
  // newer, not-yet-observed submission. Never consume it or guess its age.
  if(!history)return true;
  const row=history.get(c.tag);
  if(!validRow(p,c,row))return false;
  const until=Time.millis(row.updatedAt)+lifetime;
  if(until<=lowerNow(p))return true;
  arm?.(until);
  return false;
 });
 if(!items.length)return;
 const fresh=await limited(p.peer.read());
 if(!current()||key(fresh)!==key(p.head)||!inTime({...p,since:0},Time.millis(fresh.updatedAt)))return;
 const updated=Time.millis(fresh.updatedAt);
 for(const c of items){
  try{
   const same=c.id===fresh.orderId,read=same&&!expired&&allow?.has(c.tag);
   if(!current())return;
   let row=allow?.get(c.tag);
   if(read){
    if(!row||!eligible(current())||row.date!==fresh.date)continue;
   }else if(same&&!expired&&history){
    row=history.get(c.tag);
    if(!row||row.date!==fresh.date)continue;
   }else if(!row){
    // Verify even a superseded order. Never infer age from the title, wall
    // clock, or a mismatch with the cached order ID alone.
    row=await limited(p.api.readRevision(c.id,c.mutation));
    if(row?.id!==c.id||same&&row.date!==fresh.date)continue;
   }
   if(!validRow(p,c,row)||Time.millis(row.updatedAt)>updated||
      (!same&&Time.millis(row.updatedAt)===updated)||row.date>p.day)continue;
   const q=current();
   if(!q||read&&!eligible(q)||parseCard(c.notification)?.receipt!==c.receipt||c.notification.tag!==c.tag)continue;
   if(same&&!expired&&!read){
    if(history&&(q.order!==p.order||q.versions!==p.versions))continue;
    const until=Time.millis(row.updatedAt)+lifetime;
    if(until>lowerNow(q)){arm?.(until);continue;}
   }
   // close() has no success result. One broken card cannot stop another one.
   attempt?.(c.tag);
   await Promise.resolve(c.notification.close()).catch(()=>{});
  }catch{}
 }
}
// Explicit navigation grants one version a chance to be read. Listener-only
// renders may expire superseded orders but never advance the read position.
function create({state,identity,delay=setTimeout,cancel=clearTimeout}){
 const retried=new Set();
 let selected='',token=0,checkTimer,retryTimer,quickTimer,last='',running=false,queued=false;
 let expiryTimer=null,deadline=Infinity;
 function stop(){
  token++;retried.clear();selected='';last='';queued=false;
  cancel(expiryTimer);expiryTimer=null;deadline=Infinity;
  cancel(checkTimer);cancel(retryTimer);cancel(quickTimer);checkTimer=retryTimer=quickTimer=null;
 }
 function schedule(ms){
  if(checkTimer!=null)return;
  checkTimer=delay(()=>{checkTimer=null;void inspect();},ms);
 }
 async function inspect(){
  if(running){queued=true;return;}
  const generation=token;
  running=true;
  const read=()=>generation===token?state():null;
  try{
   const first={...read()};
   if(!first.head)return;
   first.head={...first.head};
   const shown=selected&&first.shown===selected?selected:'';
   // Require a stable foreground presentation, including the end of the
   // opening animation. A transient render or a hidden tab is not a read.
   if(shown){
    await new Promise(resolve=>delay(resolve,750));
    const second=read();
    if(!sameSession(first,second)||second.shown!==shown||second.order!==first.order||
       second.versions!==first.versions)return;
   }
   // A transient read error, a late OS card or a refused close can recover
   // quickly. One local rescan per explicit entrance; sweep still performs
   // no database reads when there are no relevant notifications.
   if(shown&&quickTimer==null){
    quickTimer=delay(()=>{quickTimer=-1;if(generation===token)schedule(0);},4000);
   }
   // One foreground timer suffices, even for many separate amendments.
   // Revalidate identity, access, revision and clock at the deadline.
   let firstExpiry=Infinity;
   await sweep(read,shown,tag=>{
    // A late arrival or a slow first presentation gets one full grace period.
    if(generation!==token||retried.has(tag))return;
    retried.add(tag);
    cancel(retryTimer);
    retryTimer=delay(()=>{cancel(quickTimer);quickTimer=-1;retryTimer=-1;schedule(0);},36000);
   },at=>{firstExpiry=Math.min(firstExpiry,at);});
   if(generation===token&&firstExpiry<deadline){
    const q=read();
    if(!q||!sameSession(first,q))return;
    cancel(expiryTimer);deadline=firstExpiry;
    expiryTimer=delay(()=>{
     if(generation!==token)return;
     expiryTimer=null;deadline=Infinity;schedule(0);
    },Math.max(1,Math.ceil(deadline-lowerNow(q))));
   }
  }catch{/* An unsupported or offline device keeps its notifications. */}
  finally{
   running=false;
   if(queued){queued=false;schedule(180);}
  }
 }
 function signal(kind='sync'){
  if(kind==='stop'){stop();return;}
  const id=identity();
  if(!id){stop();return;}
  if(last!==id||kind==='enter'){
   stop();last=id;
   if(kind==='enter')selected=id;
  }
  schedule(200);
  // Some WebKit builds ignore close() shortly after display. A delayed card
  // can also appear after this page. Retry once and only under fresh checks.
  if(retryTimer==null)retryTimer=delay(()=>{cancel(quickTimer);quickTimer=-1;retryTimer=-1;schedule(0);},36000);
 }
 return {signal};
}
module.exports={create,key,sweep,covered,parseCard};
