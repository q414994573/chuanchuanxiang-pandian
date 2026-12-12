'use strict';
const { CATS, catOf } = require('./count-flow.cjs');
const { events, state } = require('./trace.cjs');

const label = p => [p.name, p.alias].filter(Boolean).join(' · ');
function flagsFor(list, value) {
  const flags = [];
  if (new Set(list.map(e => e.u)).size > 1) flags.push('多人操作');
  if (list.some(e => e.k === '直接下一项')) flags.push('直接下一项');
  if (list.some(e => e.k === '删空后不订' || /^\d/.test(e.a) && ['不订','未盘'].includes(e.b))) flags.push('取消订货');
  if (value.startsWith('待定')) flags.push('待定');
  return flags;
}

// All counts are distinct products, even if the timeline has several edits.
// Scope comes from this snapshot, never from today's default or latest catalog.
function filterTrace(d, Core, { tab=0, category='', query='', user='', userName='', status='' }={}) {
  const all = events(d), by = new Map(), names = new Map(), counts = new Map();
  const term = query.trim().toLowerCase();
  const actor = e => !user || user === e.u;
  const candidates = [], searched = new Set();
  for (const e of all) if (e.id) {
    if (!by.has(e.id)) by.set(e.id, []);
    by.get(e.id).push(e);
  }
  for (const p of d.catalog) {
    if (!Core.inScope(d,p)) continue;
    const cat = catOf(p), name = label(p);
    names.set(p.id,name);
    if (!counts.has(cat)) counts.set(cat,0);
    if (!name.toLowerCase().includes(term)) continue;
    searched.add(p.id);
    if (tab === 2) continue;
    const list = by.get(p.id) || [], value = state(d,p.id);
    if ((user || tab === 1) && !list.some(actor)) continue;
    const current = value.startsWith('待定') ? '待定' : /^\d/.test(value) ? '已订' : value;
    if (status === '有变动' ? !(list.length>1 || list.some(e=>e.a!=='未盘')) : status && current !== status) continue;
    const flags = tab === 3 ? flagsFor(list,value) : [];
    if (tab === 3 && !flags.length) continue;
    candidates.push({p,cat,list,value,flags});
    counts.set(cat,counts.get(cat)+1);
  }
  const categories = tab === 2 || counts.size < 2 ? [] :
    [['','全部',candidates.length], ...CATS.filter(([id])=>counts.has(id)).map(([id,title])=>[id,title,counts.get(id)])];
  const selected = categories.some(([id])=>id===category) ? category : '';
  const rows = selected ? candidates.filter(r=>r.cat===selected) : candidates;
  const ids = new Set(rows.map(r=>r.p.id));
  // Changing category never turns an order-wide event into a category-only one.
  const timeline = (tab === 1 || tab === 2) ? all.filter(e=>{
    if (e.left) return (actor(e) || userName === e.from) && (!term || e.left.some(id=>searched.has(id)));
    if (tab !== 1 || !actor(e)) return false;
    return e.id ? ids.has(e.id) : !term && !status;
  }).reverse() : [];
  return { categories, selected, rows, timeline, names, total:names.size, final:all.findLast(e=>e.k==='确认整单') };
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
module.exports = { label, filterTrace, firstSigner };
