import {validateRequest,archive,backupStatus} from './verified.mjs';
import {startReceipt,orderReceipt,pruneReceipts} from './order-receipts.mjs';
import {buildPushPayload} from '@block65/webcrypto-web-push';
import {handleDeviceTest} from './device-tests.mjs';
import {messages} from './scanner.mjs';
import {scanOrders,ORDER_TTL_MS} from './scan-retry.mjs';

const origin = 'https://q414994573.github.io';
const project = 'chuanchuanxiang-order';
const root = 'https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents';
const bytes = new TextEncoder();
const base64url = data => btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
const encode = value => base64url(bytes.encode(JSON.stringify(value)));
async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error('Upstream HTTP '+response.status);
  return response.json();
}
let oauth;
async function reader(env) {
  const now = Math.floor(Date.now()/1000);
  if (oauth?.expires > now+120) return oauth.token;
  const url = 'https://oauth2.googleapis.com/token';
  const key = JSON.parse(env.FIRESTORE_READER);
  const claim = encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:key.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:url,iat:now,exp:now+3600});
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g,'')),c=>c.charCodeAt(0));
  const signing = await crypto.subtle.importKey('pkcs8',der,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing,bytes.encode(claim));
  const data = await json(url,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:claim+'.'+base64url(signature)})});
  oauth = {token:data.access_token,expires:now+data.expires_in};
  return oauth.token;
}
const active = fields => fields?.active?.booleanValue === true && ['owner','editor'].includes(fields.role?.stringValue);
async function user(request) {
  const auth = request.headers.get('Authorization') || '';
  const part = auth.split('.')[1];
  if (!part) return null;
  let uid;
  try { uid=JSON.parse(atob(part.replaceAll('-','+').replaceAll('_','/'))).sub; } catch { return null; }
  if (typeof uid !== 'string' || !/^[\w-]{1,128}$/.test(uid)) return null;
  // Firestore verifies the ID token and permits only a member's own document.
  const response=await fetch(root+'/members/'+uid,{headers:{Authorization:auth}});
  return response.ok && active((await response.json()).fields) ? uid : null;
}
function valid(sub) {
  let url;
  try { url=new URL(sub.endpoint); } catch { return false; }
  return url.protocol==='https:' && !url.port && !url.username && !url.password &&
    ['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com'].some(h=>url.hostname===h || (h==='web.push.apple.com' && url.hostname.endsWith('.'+h))) &&
    /^[\w-]{87}$/.test(sub.keys?.p256dh) && /^[\w-]{22}$/.test(sub.keys?.auth);
}
const fields = ['date','orderStage','revision','updatedAt','updatedBy','updatedByName','mutationId','quantities','units'];
async function orderEvents(id,headers,onInvalid) {
  const records=[];
  const signal=onInvalid?AbortSignal.timeout(8000):undefined;
  let page;
  do {
    const url=new URL(root+'/orders/'+id+'/revisions');
    url.searchParams.set('pageSize','100');
    for (const field of fields) url.searchParams.append('mask.fieldPaths',field);
    if (page) url.searchParams.set('pageToken',page);
    const data=await json(url,signal?{headers,signal}:{headers});
    for(const doc of data.documents||[]) {
      const row=Object.fromEntries(fields.map(k=>[k,Object.values(doc.fields[k]||{})[0]]));
      if(row.units)row.units=Object.fromEntries(Object.entries(row.units.fields||{}).map(([id,v])=>[id,v.stringValue]));
      records.push(row);
    }
    page=data.nextPageToken;
  } while(page);
  // Both paths validate actor and commit metadata. Only scans own the retry journal.
  return messages(id,records,onInvalid||(()=>{}));
}
function queueStatement(db,event,trigger) {
  const committed=Date.parse(event.time),expires=committed+ORDER_TTL_MS;
  if(!Number.isFinite(committed)||Date.now()>=expires)return;
  const time=new Date(committed).toISOString();
  return db.prepare('INSERT OR IGNORE INTO deliveries(endpoint,event,payload) SELECT endpoint,?,? FROM devices WHERE uid<>? AND since<=?')
    .bind(event.id,JSON.stringify({title:event.title,body:event.body,tag:event.amended?event.id.replace('/','/amend-'):event.id,
      finalizedAt:time,revision:event.revision,queuedAt:Date.now(),trigger,expires}),event.actor,time);
}
async function scan(env) {
  const db=env.DB;
  const {firstSeen,checkpoint}=await db.prepare("SELECT MIN(since) AS firstSeen,(SELECT value FROM state WHERE name='cursor') AS checkpoint FROM devices").first();
  if(!firstSeen)return;
  const end=new Date().toISOString();
  const cursor=checkpoint ? Date.parse(checkpoint)-120000 : Date.parse(firstSeen);
  const since=new Date(Math.max(cursor,Date.parse(end)-ORDER_TTL_MS)).toISOString();
  const headers={Authorization:'Bearer '+await reader(env)};
  const query={from:[{collectionId:'orders'}],select:{fields:[{fieldPath:'updatedAt'}]},where:{fieldFilter:{
    field:{fieldPath:'updatedAt'},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:since}}}};
  try {
    const orders=await json(root+':runQuery',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({structuredQuery:query})});
    const ids=new Set();
    for(const entry of orders) {
      const id=entry?.document?.name?.split('/').pop();
      if(/^count-[\w-]+$/.test(id))ids.add(id);
    }
    await scanOrders(db,ids,since,end,async(id,lower,onInvalid,enqueue)=>{
      for(const event of await orderEvents(id,headers,onInvalid)) {
        if(new Date(event.time).toISOString()>=lower)enqueue(queueStatement(db,event,'scan'));
      }
    });
    await db.prepare("INSERT INTO state VALUES('cursor',?) ON CONFLICT(name) DO UPDATE SET value=max(value,excluded.value)").bind(end).run();
  } finally {
    // Pending deliveries must progress even if the discovery request failed.
    await deliver(db,env,headers);
  }
}
async function deliver(db,env,headers,eventId=null) {
  // D1 Free: 50 calls. Scheduled work reserves 6 for discovery, queue,
  // journal, cursor and selection, 5 for archive (including error handling)
  // and 2 for hourly cleanup. Immediate requests use just 3 before delivery.
  // Each row uses at most 3 calls: lease, receipt, atomic result.
  const limit=eventId===null?12:15;
  const {results}=await db.prepare('SELECT d.endpoint,d.event,d.payload,s.uid,s.subscription,row_number() OVER (PARTITION BY d.endpoint ORDER BY d.lease,d.rowid) AS device_position FROM deliveries d JOIN devices s USING(endpoint) WHERE done=0 AND lease<=? AND (? IS NULL OR d.event=?) ORDER BY device_position,d.lease,d.rowid LIMIT ?').bind(Date.now(),eventId,eventId,limit).all();
  // Preserve the order of selected revisions on each device while other devices progress.
  const byDevice = new Map();
  for (const item of results) {
    if (!byDevice.has(item.endpoint)) byDevice.set(item.endpoint, []);
    byDevice.get(item.endpoint).push(item);
  }
  const groups = byDevice.values();
  async function runDeviceGroups() {
    for (const items of groups) {
      for (const item of items) await deliverOne(db, env, headers, item);
    }
  }
  const workers = Array.from({length: Math.min(4, byDevice.size)}, runDeviceGroups);
  const resultsByWorker = await Promise.allSettled(workers);
  const failure = resultsByWorker.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;
}
async function deliverOne(db,env,headers,item) {
  const now=Date.now(),lease=now+90000;
  const locked=await db.prepare('UPDATE deliveries SET lease=? WHERE endpoint=? AND event=? AND done=0 AND lease<=?').bind(lease,item.endpoint,item.event,now).run();
  if (!locked.meta.changes) return;
  const record=JSON.parse(item.payload);
  // Old queued messages used a 24-hour deadline. Never reset an unknown or
  // expired commit time to the time of a retry, scan, or device reconnection.
  const committed=Date.parse(record.finalizedAt);
  const expires=Number.isFinite(committed)?Math.min(committed+ORDER_TTL_MS,record.expires??Infinity):0;
  const attempts=(record.attempts||0)+1;
  let upstream;
  const finish=statement=>upstream?db.batch([upstream,statement]):statement.run();
  const update=(done,next)=>finish(db.prepare('UPDATE deliveries SET done=?,lease=?,payload=? WHERE endpoint=? AND event=? AND done=0 AND lease=?')
    .bind(done,next,JSON.stringify({...record,expires,attempts}),item.endpoint,item.event,lease));
  if(!Number.isFinite(expires)||Date.now()>=expires){await update(2,0);return;}
  let delay=Math.min(3600000,90000*2**Math.min(attempts-1,6));
  let tracking,result;
  try {
    const member=await fetch(root+'/members/'+encodeURIComponent(item.uid),{headers,signal:AbortSignal.timeout(8000)});
    if(member.status===404 || (member.ok && !active((await member.json()).fields))) {
      await db.prepare('DELETE FROM devices WHERE endpoint=? AND uid=?').bind(item.endpoint,item.uid).run(); return;
    }
    if(!member.ok)throw Error('membership check unavailable');
    if(Date.now()>=expires){await update(2,0);return;}
    tracking=await startReceipt(db,item);
    result=await sendPush(env,JSON.parse(item.subscription),{title:record.title,body:record.body,tag:record.tag,
      finalizedAt:record.finalizedAt,revision:record.revision,serverNow:Date.now(),expires,orderReceipt:tracking},
      ORDER_TTL_MS/1000,expires);
  } catch { /* Keep a temporary failure eligible for retry within the event lifetime. */ }
  // A failed D1 commit leaves the lease in force. Never convert a failed
  // result write into another attempt in the same invocation.
  if(result===null){await update(2,0);return;}
  if(result){
    upstream=db.prepare('UPDATE order_receipts SET upstream=? WHERE id=?').bind(result.status,tracking.id);
    if(result.status===404 || result.status===410){
      await finish(db.prepare('DELETE FROM devices WHERE endpoint=? AND uid=?').bind(item.endpoint,item.uid));return;
    }
    if(result.ok){await update(1,0);return;}
    if(result.status===400||result.status===413){await update(2,0);return;}
    if(result.status===401||result.status===403)delay=Math.max(delay,3600000);
    if(result.status===429||result.status===503){
      const after=result.headers.get('Retry-After');
      if(after){
        const retry=/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-now;
        if(Number.isFinite(retry))delay=Math.max(delay,retry);
      }
    }
  }
  if(Date.now()>=expires)await update(2,0);
  else await update(0,Math.min(expires,now+delay));
}
async function sendPush(env,sub,data,ttl,expires){
  const payload=await buildPushPayload({data,options:{ttl,urgency:'high'}},sub,{
    publicKey:env.VAPID_PUBLIC,privateKey:env.VAPID_PRIVATE,subject:env.VAPID_SUBJECT});
  // Recheck after async signing. In the last fraction of a second, a zero
  // TTL means immediate delivery only. The payload builder maps 0 to 60.
  if(expires!==undefined){
    const left=expires-Date.now();
    if(left<=0)return null;
    payload.headers.ttl=String(Math.min(ttl,Math.floor(left/1000)));
  }
  // workerd accepts manual/follow only. Keep redirects at the original provider.
  return fetch(sub.endpoint,{...payload,redirect:'manual',signal:AbortSignal.timeout(8000)});
}
export default {
  async scheduled(event,env,ctx){
    if(ctx?.waitUntil)ctx.waitUntil((async()=>{
      try{
        const headers={Authorization:'Bearer '+await reader(env)};
        await archive(env.DB,async path=>(await json(root+'/'+path,{headers})).fields);
        await env.DB.prepare("DELETE FROM state WHERE name='archive-error'").run();
      }catch{
        console.error('Shared backup delayed; retry next minute');
        await env.DB.prepare("INSERT OR IGNORE INTO state(name,value) VALUES('archive-error',?)").bind(String(Date.now())).run();
      }
    })());
    await scan(env);
    if(new Date(event.scheduledTime??Date.now()).getUTCMinutes()===0)await pruneReceipts(env.DB);
  },
  async fetch(req,env) {
    const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store'};
    const reply=(status,data)=>new Response(data?JSON.stringify(data):null,{status,headers:cors});
    if(req.headers.get('Origin')!==origin) return reply(403);
    if(req.method==='OPTIONS') return reply(204);
    const path=new URL(req.url).pathname;
    if(req.method==='GET' && path==='/order-notice/version')return reply(200,{version:'order10'});
    if(req.method==='GET' && path==='/phone-test/version')return reply(200,{version:'phone5'});
    if(req.method==='GET' && path==='/validation/version'){
      const delayed=!!await env.DB.prepare("SELECT 1 FROM state WHERE name='archive-error'").first();
      return reply(200,{version:'verified1',ready:await backupStatus(env.DB),delayed});
    }
    if(req.method!=='POST') return reply(405);
    const args={path,req,env,reply,valid,send:(sub,msg,ttl)=>sendPush(env,sub,msg,ttl)};
    if(path==='/order-receipt')return orderReceipt(req,env.DB,reply);
    if(path==='/phone-test/receipt')return handleDeviceTest(args);
    const uid=await user(req);
    if(!uid) return reply(403);
    if(path==='/validate-count')return validateRequest(req,reply);
    if(path==='/phone-test/start'||path==='/phone-test/status')return handleDeviceTest({...args,uid});
    if(path==='/order-history') {
      // One imported historical sheet only. Never expose arbitrary dates here.
      const row=await env.DB.prepare('SELECT day,amounts FROM legacy_order_history WHERE day=?').bind('2026-10-18').first();
      if(!row)return reply(503);
      return reply(200,{day:row.day,amounts:JSON.parse(row.amounts)});
    }
    if(path==='/key') return reply(200,{key:env.VAPID_PUBLIC});
    if(path==='/finalized') {
      const data=await req.json().catch(()=>null);
      if(typeof data?.orderId!=='string'||!/^count-[\w-]{1,150}$/.test(data.orderId)||
         typeof data.mutationId!=='string'||!/^[-\w]{1,128}$/.test(data.mutationId)) return reply(400);
      if(!await env.DB.prepare('SELECT 1 FROM devices LIMIT 1').first()) return reply(204);
      const headers={Authorization:'Bearer '+await reader(env)};
      const event=(await orderEvents(data.orderId,headers)).find(e=>e.actor===uid&&e.id===data.orderId+'/'+data.mutationId);
      if(!event) return reply(409);
      await queueStatement(env.DB,event,'finalized')?.run();
      await deliver(env.DB,env,headers,event.id);
      return reply(204);
    }
    const sub=await req.json().catch(()=>null);
    if(!valid(sub)) return reply(400);
    if(path==='/subscribe') {
      await env.DB.prepare('INSERT INTO devices VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription WHERE devices.uid=excluded.uid').bind(sub.endpoint,uid,JSON.stringify(sub),new Date().toISOString()).run();
      const row=await env.DB.prepare('SELECT uid FROM devices WHERE endpoint=?').bind(sub.endpoint).first();
      return reply(row?.uid===uid?204:409);
    }
    if(path==='/unsubscribe') {await env.DB.prepare('DELETE FROM devices WHERE endpoint=? AND uid=?').bind(sub.endpoint,uid).run();return reply(204);}
    return reply(404);
  }
};
