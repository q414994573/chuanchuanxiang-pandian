import catalog from '../current-order.json' with {type:'json'};
import groups from '../redesign-preview/count-flow.cjs';
const names = new Map(catalog.products.map(p=>[p.id,p.alias || p.name]));

function ordered(row) {
  if(typeof row.quantities!=='string' || !row.units || typeof row.units!=='object' || Array.isArray(row.units)) return null;
  const ids=Object.keys(row.units).sort(), values=row.quantities.split(',');
  if(!ids.length || ids.length!==values.length) return null;
  const items=new Map();
  for(const [i,id] of ids.entries()){
    const value=values[i], unit=row.units[id];
    if(!/^(0|[1-9]\d*)$/.test(value) || Number(value)>1000000000) return null;
    if(typeof unit!=='string'||(Number(value)>0&&!unit.trim()))return null;
    // A unit can change even on a line not ordered in either version.
    items.set(id,{amount:Number(value)/1000,unit});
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

function summary(row,current,previous,again){
  const who=row.updatedByName || '店员';
  if(again){
    // The finisher may not have made the draft edits. Only the order page has
    // the full snapshot and can rule out a scope-only change.
    const changes=previous && current ? changedLines(previous,current,row.units) : [];
    if(!changes.length)return who+'重新定稿，请查看最新订单。';
    return who+'重新定稿，本次有 '+changes.length+' 项商品变化：'+changes.slice(0,2).join('、')+(changes.length>2?' 等。':'。');
  }
  if(!current)return who+'已确认整单，点开查看。';
  const positive=[...current].filter(([,item])=>item.amount>0);
  if(!positive.length)return who+'定稿，本单未订商品。';
  const labels=groups.NAMES;
  const counts=new Map();
  for(const [id] of positive){
    const category=groups.catOf({id,cat:id.split(':')[0]});
    if(!Object.hasOwn(labels,category))return who+'定稿，共订 '+positive.length+' 种商品。';
    counts.set(category,(counts.get(category)||0)+1);
  }
  const parts=Object.entries(labels).filter(([key])=>counts.has(key))
    .map(([key,label])=>label+' '+counts.get(key)+' 样');
  return who+'定稿，'+parts.join('、')+'。';
}

export function messages(orderId, revisions, onInvalid) {
  const events = [];
  const number=row=>Number(row?.revision)||0;
  const rows=[...revisions].sort((a,b)=>number(a)-number(b));
  // Older stage-only histories can still announce a confirmation. Never
  // silently downgrade a history containing item data to stage-only.
  const detailed=rows.some(row=>row?.units!==undefined||row?.quantities!==undefined);
  let previous=null, lastConfirmed=null, finalizedBefore=false, invalid=!rows.length;
  for (const [i,row] of rows.entries()) {
    const revision=number(row);
    if(!Number.isSafeInteger(revision)||revision<1||revision===number(rows[i-1])||
        revision===number(rows[i+1])||!['pending','finalized'].includes(row.orderStage)){
      invalid=true;
      previous=lastConfirmed=null;
      continue;
    }
    if(revision!==number(previous)+1){
      // Defer the gap, but retain this valid row as a baseline for its own
      // successor. Never diff across missing, duplicate or damaged versions.
      invalid=finalizedBefore=true;
      previous=lastConfirmed=null;
    }
    if(row.orderStage==='pending'){previous=row;continue;}
    const current=ordered(row);
    const date=new Date(row.date+'T12:00:00Z');
    if((detailed&&!current) || (onInvalid && (Number.isNaN(date.valueOf()) || date.toISOString().slice(0,10)!==row.date ||
        typeof row.updatedAt!=='string' || !Number.isFinite(Date.parse(row.updatedAt)) ||
        typeof row.updatedBy!=='string' || !/^[\w-]{1,128}$/.test(row.updatedBy) ||
        typeof row.mutationId!=='string' || !/^[\w-]{1,128}$/.test(row.mutationId)))){
      invalid=finalizedBefore=true;
      previous=lastConfirmed=null;
      continue;
    }
    const edits=previous?.orderStage==='finalized' && lastConfirmed && current ? changedLines(lastConfirmed,current,row.units) : [];
    if (revision===1 || previous?.orderStage === 'pending' || edits.length) {
      if (Number.isNaN(date.valueOf())) throw Error('Invalid order date');
      const day = '日一二三四五六'[date.getUTCDay()];
      const title = row.date.replace(/^(\d+)-(\d+)-(\d+)$/, (_,y,m,d)=>y+'年'+Number(m)+'月'+Number(d)+'日')+'（星期'+day+'）订单'+(edits.length?'已修改':finalizedBefore?'已重新定稿':'已定稿');
      events.push({id:orderId+'/'+row.mutationId, actor:row.updatedBy, time:row.updatedAt, revision:Number(row.revision),
        title, ...(edits.length?{amended:true}:{}),
        body:edits.length?(row.updatedByName||'店员')+'改了 '+edits.length+' 项：'+edits.slice(0,3).join('、')+
          (edits.length>3?'，另有 '+(edits.length-3)+' 项。':'。'):summary(row,current,lastConfirmed,finalizedBefore)});
    }
    lastConfirmed=current;
    finalizedBefore=true;
    previous = row;
  }
  if(invalid)onInvalid?.();
  return events;
}
