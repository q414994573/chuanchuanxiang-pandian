export function messages(orderId, revisions) {
  const events = [];
  let previous = null;
  let finalizedBefore = false;
  for (const row of [...revisions].sort((a,b) => a.revision-b.revision)) {
    if (row.orderStage === 'finalized' && (Number(row.revision) === 1 || previous?.orderStage === 'pending')) {
      const date = new Date(row.date+'T12:00:00Z');
      if (Number.isNaN(date.valueOf())) throw Error('Invalid order date');
      const day = '日一二三四五六'[date.getUTCDay()];
      const title = row.date.replace(/^(\d+)-(\d+)-(\d+)$/, (_,y,m,d)=>y+'年'+Number(m)+'月'+Number(d)+'日')+'（星期'+day+'）订单'+(finalizedBefore?'已重新定稿':'已定稿');
      events.push({id:orderId+'/'+row.mutationId, actor:row.updatedBy, time:row.updatedAt,
        title, body:row.updatedByName+'已确认整单，点开查看。'});
    }
    if(row.orderStage==='finalized') finalizedBefore=true;
    previous = row;
  }
  return events;
}
