import catalog from '../current-order.json' with {type:'json'};
import groups from '../redesign-preview/count-flow.cjs';
const names = new Map(catalog.products.map(p=>[p.id,p.alias || p.name]));

function ordered(row,includeZero=false) {
  if(typeof row.quantities!=='string' || !row.units) return null;
  const ids=Object.keys(row.units).sort(), values=row.quantities.split(',');
  if(!ids.length || ids.length!==values.length) return null;
  const items=new Map();
  for(const [i,id] of ids.entries()){
    const value=values[i], unit=row.units[id];
    if(!/^(0|[1-9]\d*)$/.test(value) || Number(value)>1000000000) return null;
    if(typeof unit!=='string'||(Number(value)>0&&!unit.trim()))return null;
    if(Number(value)>0||includeZero)items.set(id,{amount:Number(value)/1000,unit});
  }
  return items;
}

function changedLines(previous,current,units){
  const changes=[];
  for(const id of new Set([...previous.keys(),...current.keys()])){
    const before=previous.get(id),after=current.get(id);
    if(before?.amount===after?.amount && before?.unit===after?.unit)continue;
    const name=id==='cn:87'?(Object.hasOwn(units,'kr:65')?'冻豆角':'豆角'):(names.get(id)||id);
    const label=item=>String(item.amount)+item.unit;
    if(!before?.amount&&!after?.amount){
      if(before&&after)changes.push(name+' 单位 '+(before.unit||'未选')+'→'+(after.unit||'未选')+'（未订）');
    }else if(!before?.amount)changes.push('新增'+name+' '+label(after));
    else if(!after?.amount)changes.push('取消'+name+' '+label(before));
    else changes.push(name+' '+label(before)+'→'+label(after));
  }
  return changes;
}

function summary(row,previous,again){
  const who=row.updatedByName || '店员', current=ordered(row);
  if(!current || (again && !previous))return who+'已确认整单，点开查看。';
  if(!again){
    if(!current.size)return who+'定稿，本单未订商品。';
    const labels=groups.NAMES;
    const counts=new Map();
    for(const id of current.keys()){
      const category=groups.catOf({id,cat:id.split(':')[0]});
      if(!Object.hasOwn(labels,category))return who+'定稿，共订 '+current.size+' 种商品。';
      counts.set(category,(counts.get(category)||0)+1);
    }
    const parts=Object.entries(labels).filter(([key])=>counts.has(key))
      .map(([key,label])=>label+' '+counts.get(key)+' 样');
    return who+'定稿，'+parts.join('、')+'。';
  }
  const changes=changedLines(previous,current,row.units);
  if(!changes.length)return who+'重新定稿，订货明细未变。';
  return who+'改了 '+changes.length+' 项：'+changes.slice(0,2).join('、')+(changes.length>2?' 等。':'。');
}

export function messages(orderId, revisions, onInvalid) {
  const events = [];
  let previous = null, lastNotified = null;
  let finalizedBefore = false;
  for (const row of [...revisions].sort((a,b) => a.revision-b.revision)) {
    const consecutive = previous?.orderStage==='finalized' && row.orderStage==='finalized' &&
      Number(previous.revision)+1===Number(row.revision);
    const before=consecutive && ordered(previous,true), after=consecutive && ordered(row,true);
    const edits=before && after ? changedLines(before,after,row.units) : [];
    if (row.orderStage === 'finalized' && (Number(row.revision) === 1 || previous?.orderStage === 'pending' || edits.length)) {
      const date = new Date(row.date+'T12:00:00Z');
      // The scheduled path can defer this record and still queue independent
      // revisions. Keep its position in the chain; never diff across a gap.
      if(onInvalid && (Number.isNaN(date.valueOf()) || date.toISOString().slice(0,10)!==row.date ||
          typeof row.updatedAt!=='string' || !Number.isFinite(Date.parse(row.updatedAt)) ||
          typeof row.updatedBy!=='string' || !/^[\w-]{1,128}$/.test(row.updatedBy) ||
          typeof row.mutationId!=='string' || !/^[\w-]{1,128}$/.test(row.mutationId))) {
        onInvalid();
        previous=row;
        lastNotified=null;
        finalizedBefore=true;
        continue;
      }
      if (Number.isNaN(date.valueOf())) throw Error('Invalid order date');
      const day = '日一二三四五六'[date.getUTCDay()];
      const title = row.date.replace(/^(\d+)-(\d+)-(\d+)$/, (_,y,m,d)=>y+'年'+Number(m)+'月'+Number(d)+'日')+'（星期'+day+'）订单'+(edits.length?'已修改':finalizedBefore?'已重新定稿':'已定稿');
      events.push({id:orderId+'/'+row.mutationId, actor:row.updatedBy, time:row.updatedAt, revision:Number(row.revision),
        title, ...(edits.length?{amended:true}:{}),
        body:edits.length?(row.updatedByName||'店员')+'改了 '+edits.length+' 项：'+edits.slice(0,3).join('、')+
          (edits.length>3?'，另有 '+(edits.length-3)+' 项。':'。'):summary(row,lastNotified,finalizedBefore)});
      lastNotified=ordered(row);
    }
    if(row.orderStage==='finalized') finalizedBefore=true;
    previous = row;
  }
  return events;
}
