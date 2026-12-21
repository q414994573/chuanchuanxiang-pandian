// Only the scheduled job uses these records. Never store payloads, tokens or
// subscriptions here. The delivery table still owns idempotency. The final
// send gate always uses the commit time, even for older 24-hour retry rows.
const prefix='order-scan:';
export const ORDER_TTL_MS=8*60*60*1000;
const remove=(db,row)=>db.prepare('DELETE FROM state WHERE name=? AND value=?')
  .bind(row.name,row.value);

// A separate, durable lower bound lets a malformed order leave the shared
// two-minute overlap without forfeiting that order's later recovery.
export async function scanOrders(db,ids,since,end,processOrder) {
  const now=Date.parse(end), jobs=new Map([...ids].map(id=>[id,{since,fresh:true}]));
  const deliveries=[],journal=[];
  const {results}=await db.prepare(
    "SELECT name,value FROM state WHERE name GLOB 'order-scan:*' ORDER BY json_extract(value,'$.due'),name LIMIT 2"
  ).all();
  for(const row of results) {
    const {due,until,since:lower,attempt}=JSON.parse(row.value);
    const id=row.name.slice(prefix.length);
    if(until<=now || !/^count-[\w-]+$/.test(id)) {
      journal.push(remove(db,row));
    } else if(due<=now || jobs.has(id)) {
      const fresh=jobs.has(id);
      jobs.set(id,{row,since:fresh && since<lower?since:lower,fresh,until,attempt});
    }
  }

  for(const [id,job] of jobs) {
    let retry=false;
    // Ignore dates outside the message lifetime, even if an old cursor was restored.
    const lower=new Date(Math.max(now-ORDER_TTL_MS,Date.parse(job.since))).toISOString();
    try {
      await processOrder(id,lower,()=>{retry=true;},statement=>{if(statement)deliveries.push(statement);});
    } catch {
      retry=true;
    }
    if(!retry) {
      if(job.row)journal.push(remove(db,job.row));
      continue;
    }
    const attempt=(job.attempt||0)+1;
    const until=job.fresh?now+ORDER_TTL_MS:job.until;
    const due=Math.min(until,now+60000*2**Math.min(attempt-1,5));
    // Concurrent runs may observe different windows. Preserve the earliest
    // outstanding lower bound and never shorten a newer failure's lifetime.
    journal.push(db.prepare(`INSERT INTO state(name,value) VALUES(?,?) ON CONFLICT(name)
      DO UPDATE SET value=json_set(excluded.value,
        '$.since',min(json_extract(state.value,'$.since'),json_extract(excluded.value,'$.since')),
        '$.until',max(json_extract(state.value,'$.until'),json_extract(excluded.value,'$.until')))`)
      .bind(prefix+id,JSON.stringify({due,until,since:lower,attempt})));
    console.error('Order notification scan deferred',attempt);
  }
  // Each D1 batch counts once. Persist the queue before retiring any retry.
  // A journal failure still leaves independent deliveries eligible. Neither
  // failure lets the caller advance the shared cursor.
  if(deliveries.length)await db.batch(deliveries);
  if(journal.length)await db.batch(journal);
}
