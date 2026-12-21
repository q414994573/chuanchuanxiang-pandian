'use strict';
const { CATS, catOf } = require('./count-flow.cjs');
const Result = require('./item-result.cjs');
const { events, state } = require('./trace.cjs');
const { createIndex } = require('./search.cjs');
const Names = require('./product-names.cjs');

// Keep distinct aliases as saved. Some snapshots repeat the product's own
// name as the alias. Only fill that empty slot with a maintained translation.
const label = p => [p.name, p.alias && p.alias !== p.name ? p.alias : Names.small(p)].filter(Boolean).join(' · ');
function flagsFor(list, value) {
  const flags = [];
  if (new Set(list.map(e => e.u)).size > 1) flags.push('多人操作');
  if (list.some(e => e.k === '直接下一项')) flags.push('直接下一项');
  if (list.some(e => e.k === '删空后不订' || /^\d/.test(e.a) && ['不订','未盘'].includes(e.b))) flags.push('取消订货');
  if (value.startsWith('待定')) flags.push('待定');
  return flags;
}

// Product and review tabs describe the selected snapshot. Timeline filters
// describe each recorded action. Count distinct products in both cases.
function ownerOf(d,id,list,value=state(d,id),status=Result.current(d,id)) {
  const last=list.at(-1);
  return status!=='未盘' && last?.b===value && last.u ? last : null;
}
function filterTrace(d, Core, { tab=0, category='', query='', user='', userName='', status='', aliasesOf }={}) {
  const all = events(d), by = new Map(), names = new Map(), counts = new Map();
  const term = query.trim();
  const actor = e => !user || user === e.u;
  const candidates = [], searched = new Set(), matched = new Set();
  for (const e of all) if (e.id) {
    if (!by.has(e.id)) by.set(e.id, []);
    by.get(e.id).push(e);
  }
  // Include saved actions outside the current scope without treating all
  // unselected products as counted, ordered or still needing review.
  const outside = new Set(), handoffIds = new Set(all.flatMap(e=>e.left||[]));
  let total=0;
  const visible=d.catalog.filter(p=>{
    if(Core.inScope(d,p)){total++;return true;}
    outside.add(p.id);
    return (tab===0||tab===1)&&by.has(p.id) || (tab===1||tab===2)&&handoffIds.has(p.id);
  });
  const hits = term && createIndex(d.catalog,aliasesOf).find(term);
  for (const p of visible) {
    const cat = catOf(p), removed=outside.has(p.id);
    names.set(p.id,label(p));
    if(removed&&!by.has(p.id)){
      if(!hits||hits.has(p.id))searched.add(p.id);
      continue;
    }
    if (!counts.has(cat)) counts.set(cat,0);
    if (hits && !hits.has(p.id)) continue;
    searched.add(p.id);
    if (tab === 2) continue;
    const list = by.get(p.id) || [], value = state(d,p.id);
    const current = removed?'已移出':Result.current(d,p.id);
    const owner = removed?list.at(-1):ownerOf(d,p.id,list,value,current);
    const changed = (e,i) => i>0 || e.a!=='未盘';
    if (tab===1) {
      let found=false;
      list.forEach((e,i)=>{
        if(!actor(e))return;
        const outcome=e.b==='已移出'?'已移出':Result.recorded(p,e.b);
        if(status==='有变动' ? !changed(e,i) : status && outcome!==status)return;
        matched.add(e);found=true;
      });
      if(!found)continue;
    } else {
      if(user && owner?.u!==user)continue;
      if(status==='有变动' ? !list.some(changed) : status && status!==current)continue;
    }
    const flags = tab === 3 ? flagsFor(list,value) : [];
    if (tab === 3 && !flags.length) continue;
    candidates.push({p,cat,list,value,flags,current,owner});
    counts.set(cat,counts.get(cat)+1);
  }
  const categories = tab === 2 || counts.size < 2 ? [] :
    [['','全部',candidates.length], ...CATS.filter(([id])=>counts.has(id)).map(([id,title])=>[id,title,counts.get(id)])];
  const selected = categories.some(([id])=>id===category) ? category : '';
  const rows = selected ? candidates.filter(r=>r.cat===selected) : candidates;
  const ids = new Set(rows.map(r=>r.p.id));
  const timeline = (tab === 1 || tab === 2) ? all.filter(e=>{
    if (e.left) return (tab===2||!status) && (actor(e) || userName === e.from) && (!term || e.left.some(id=>searched.has(id)));
    if (tab !== 1) return false;
    return e.id ? ids.has(e.id)&&matched.has(e) : actor(e)&&!term&&!status;
  }).reverse() : [];
  return { categories, selected, rows, timeline, names, total, outside, final:all.findLast(e=>e.k==='确认整单') };
}

// Require a continuous version chain from revision 1. A later editor is not proof.
function firstSigner(versions) {
  let expected = 1;
  for (const row of [...versions].reverse()) {
    if (row.revision !== expected++ || !['pending','finalized'].includes(row.orderStage)) break;
    if (row.orderStage === 'finalized') return row.updatedByName?.trim() || '';
  }
  return '';
}
module.exports = { label, filterTrace, firstSigner, ownerOf };
