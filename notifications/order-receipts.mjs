const createTable = `CREATE TABLE IF NOT EXISTS order_receipts (
  id TEXT PRIMARY KEY, event TEXT NOT NULL, uid TEXT NOT NULL, provider TEXT NOT NULL,
  started INTEGER NOT NULL, token_hash TEXT NOT NULL, upstream INTEGER,
  received INTEGER, display TEXT, listed TEXT, seen INTEGER, duplicate INTEGER
)`;
const day=86400000;
async function hash(token){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function startReceipt(db,item){
  await db.prepare(createTable).run();
  const id=crypto.randomUUID(),token=crypto.randomUUID(),now=Date.now();
  await db.prepare('DELETE FROM order_receipts WHERE started<?').bind(now-7*day).run();
  await db.prepare('INSERT INTO order_receipts(id,event,uid,provider,started,token_hash) VALUES(?,?,?,?,?,?)')
    .bind(id,item.event,item.uid,new URL(item.endpoint).hostname,now,await hash(token)).run();
  return {id,token};
}
export async function orderReceipt(req,db,reply){
  const data=await req.json().catch(()=>null);
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(!uuid.test(data?.id)||!uuid.test(data?.token))return reply(400);
  const now=Date.now(),params=[now];
  let change='received=coalesce(received,?)';
  switch(data.stage){
    case 'received':break;
    case 'displayed':
      if(!['yes','no','unknown'].includes(data.listed))return reply(400);
      change+=",display='ok',listed=?";params.push(data.listed);break;
    case 'duplicate':change+=',duplicate=coalesce(duplicate,?)';params.push(now);break;
    case 'display-error':
      change+=',display=coalesce(display,?)';params.push(data.stage);break;
    case 'seen':change+=',seen=coalesce(seen,?)';params.push(now);break;
    default:return reply(400);
  }
  const result=await db.prepare('UPDATE order_receipts SET '+change+' WHERE id=? AND token_hash=? AND started>?')
    .bind(...params,data.id,await hash(data.token),now-2*day).run();
  return reply(result.meta.changes?204:404);
}
