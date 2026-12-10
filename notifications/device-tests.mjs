// Test receipts belong to a push attempt, independently of the order delivery queue.
const schema = `CREATE TABLE IF NOT EXISTS phone_tests (
  id TEXT PRIMARY KEY, uid TEXT NOT NULL, started INTEGER NOT NULL, provider TEXT,
  key_check TEXT NOT NULL, selection TEXT NOT NULL, upstream INTEGER, receipt_hash TEXT NOT NULL,
  received INTEGER, display TEXT, listed TEXT, seen INTEGER
)`;
const day = 86400000;
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const hash = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
const columns = 'id,started,provider,key_check,selection,upstream,received,display,listed,seen';
const get = (db,uid,id) => db.prepare('SELECT '+columns+' FROM phone_tests WHERE uid=? AND id=? AND started>?').bind(uid,id,Date.now()-7*day).first();

export async function handleDeviceTest({path,req,env,uid,reply,valid,send}){
  const data=await req.json().catch(()=>null);
  if(!uuid(data?.id))return reply(400);
  const db=env.DB, now=Date.now();
  await db.prepare(schema).run();
  if(path==='/phone-test/receipt'){
    if(!uuid(data.token)||!['received','displayed','display-error','seen'].includes(data.stage))return reply(400);
    if(data.stage==='displayed'&&!['yes','no','unknown'].includes(data.listed))return reply(400);
    const updates={
      received:'received=coalesce(received,?)',
      displayed:"received=coalesce(received,?),display='ok',listed=?",
      'display-error':"received=coalesce(received,?),display=coalesce(display,'error')",
      seen:'received=coalesce(received,?),seen=coalesce(seen,?)'
    };
    const args=[now];
    if(data.stage==='displayed')args.push(data.listed);
    if(data.stage==='seen')args.push(now);
    const write=await db.prepare('UPDATE phone_tests SET '+updates[data.stage]+' WHERE id=? AND receipt_hash=? AND started>? AND selection=?')
      .bind(...args,data.id,await hash(data.token),now-day,'selected').run();
    return reply(write.meta.changes?204:404);
  }
  if(path==='/phone-test/status'){
    const row=await get(db,uid,data.id);
    return row?reply(200,row):reply(404);
  }
  const previous=await get(db,uid,data.id);
  if(previous)return reply(200,previous);
  const sub=data.subscription, key=data.key;
  const keyCheck=!key?'unknown':key===env.VAPID_PUBLIC?'match':'mismatch';
  let selection='missing', provider=null, registered=null;
  if(sub){
    selection='invalid';
    try{
      const url=new URL(sub.endpoint);
      if(url.protocol==='https:'&&/^[a-z0-9.-]{1,253}$/.test(url.hostname))provider=url.hostname;
    }catch{}
    if(valid(sub)){
      const saved=await db.prepare('SELECT subscription FROM devices WHERE uid=? AND endpoint=?').bind(uid,sub.endpoint).first();
      registered=saved&&JSON.parse(saved.subscription);
      const same=registered && registered.keys?.p256dh===sub.keys.p256dh && registered.keys?.auth===sub.keys.auth;
      selection=!same?'unregistered':keyCheck==='mismatch'?'key-mismatch':'selected';
    }
  }
  await db.prepare('DELETE FROM phone_tests WHERE started<?').bind(now-7*day).run();
  const token=crypto.randomUUID();
  const inserted=await db.prepare(`INSERT OR IGNORE INTO phone_tests(id,uid,started,provider,key_check,selection,receipt_hash)
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM phone_tests WHERE uid=? AND started>?)`)
    .bind(data.id,uid,now,provider,keyCheck,selection,await hash(token),uid,now-60000).run();
  if(!inserted.meta.changes){
    const concurrent=await get(db,uid,data.id);
    return concurrent?reply(200,concurrent):reply(429);
  }
  if(selection==='selected'){
    let status=0;
    try{
      const message={title:'川川香 · 远程测试',body:'这是一条只发给本机的测试通知。编号 '+data.id.slice(0,8),
        tag:'ccx-phone-test-'+data.id,test:{id:data.id,token}};
      status=(await send(registered,message,300)).status;
    }catch{/* 0 means the provider returned no HTTP response. */}
    await db.prepare('UPDATE phone_tests SET upstream=? WHERE id=?').bind(status,data.id).run();
  }
  return reply(200,await get(db,uid,data.id));
}
