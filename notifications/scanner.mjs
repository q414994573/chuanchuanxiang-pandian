import catalog from '../current-order.json' with {type:'json'};
const names = new Map(catalog.products.map(p=>[p.id,p.alias || p.name]));

function ordered(row) {
  if(typeof row.quantities!=='string' || !row.units) return null;
  const ids=Object.keys(row.units).sort(), values=row.quantities.split(',');
  if(!ids.length || ids.length!==values.length) return null;
  const items=new Map();
  for(const [i,id] of ids.entries()){
    const value=values[i], unit=row.units[id];
    if(!/^(0|[1-9]\d*)$/.test(value) || Number(value)>1000000000) return null;
    if(Number(value)>0){
      if(typeof unit!=='string'||!unit.trim())return null;
      items.set(id,Number(value)/1000+unit);
    }
  }
  return items;
}

function summary(row,previous,again){
  const who=row.updatedByName || '店员', current=ordered(row);
  if(!current || (again && !previous))return who+'已确认整单，点开查看。';
  if(!again){
    if(!current.size)return who+'定稿，本单未订商品。';
    const labels={kr:'韩国食品',cn:'中国食品',other:'其他商品'};
    const counts=new Map();
    for(const id of current.keys()){
      const category=id.split(':')[0];
      if(!Object.hasOwn(labels,category))return who+'定稿，共订 '+current.size+' 种商品。';
      counts.set(category,(counts.get(category)||0)+1);
    }
    const parts=Object.entries(labels).filter(([key])=>counts.has(key))
      .map(([key,label])=>label+' '+counts.get(key)+' 样');
    return who+'定稿，'+parts.join('、')+'。';
  }
  const changes=[];
  for(const id of new Set([...previous.keys(),...current.keys()])){
    const before=previous.get(id),after=current.get(id);
    if(before===after)continue;
    const name=names.get(id)||id;
    changes.push(before && after?name+' '+before+'→'+after:after?'新增'+name+' '+after:'取消'+name+' '+before);
  }
  if(!changes.length)return who+'重新定稿，订货明细未变。';
  return who+'改了 '+changes.length+' 项：'+changes.slice(0,2).join('、')+(changes.length>2?' 等。':'。');
}

export function messages(orderId, revisions) {
  const events = [];
  let previous = null, lastNotified = null;
  let finalizedBefore = false;
  for (const row of [...revisions].sort((a,b) => a.revision-b.revision)) {
    if (row.orderStage === 'finalized' && (Number(row.revision) === 1 || previous?.orderStage === 'pending')) {
      const date = new Date(row.date+'T12:00:00Z');
      if (Number.isNaN(date.valueOf())) throw Error('Invalid order date');
      const day = '日一二三四五六'[date.getUTCDay()];
      const title = row.date.replace(/^(\d+)-(\d+)-(\d+)$/, (_,y,m,d)=>y+'年'+Number(m)+'月'+Number(d)+'日')+'（星期'+day+'）订单'+(finalizedBefore?'已重新定稿':'已定稿');
      events.push({id:orderId+'/'+row.mutationId, actor:row.updatedBy, time:row.updatedAt,
        title, body:summary(row,lastNotified,finalizedBefore)});
      lastNotified=ordered(row);
    }
    if(row.orderStage==='finalized') finalizedBefore=true;
    previous = row;
  }
  return events;
}
