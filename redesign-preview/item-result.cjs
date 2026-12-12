'use strict';
// Pure reads of a single saved or edited row. Never persist derived totals.
const Flow = require('./count-flow.cjs');
const Units = require('../cloud/unit-options.cjs');

function validUnit(id,unit) {
  return typeof unit==='string' && !!unit.trim() && (!Units.choices[id] || Units.valid(id,unit));
}
function classify(id,row,held=false) {
  if (held) return '待定';
  if (row?.decision==='skip' && row.quantity==='') return '不订';
  if (row?.decision==='order' && typeof row.quantity==='string' && row.quantity===row.quantity.trim() &&
      Flow.isNumericQty(row.quantity) && validUnit(id,row.unit)) return '已订';
  return '未盘';
}
function current(d,id) {
  return classify(id,d?.items?.[id],!!d?.deferred?.[id]);
}
function complete(d,id) {
  // Pre-scope orders tracked a separate physical check, including stock entries.
  if (!d?.scope) return Flow.progressSeen(d,id);
  const s=current(d,id);
  return s==='已订'||s==='不订';
}
// Trace storage predates these filters. Decode the outcome using the original
// product's units. Never borrow today's quantity to interpret an old event.
function recorded(p,text) {
  if (typeof text!=='string') return '';
  if (text.startsWith('待定')) return '待定';
  if (text==='不订'||text==='未盘') return text;
  const choices=Units.choices[p.id]?.map(([u])=>u)||[p.unit];
  const unit=choices.find(u=>u&&text.endsWith(u));
  if (!unit) return '未盘';
  return classify(p.id,{decision:'order',quantity:text.slice(0,-unit.length),unit});
}
module.exports={classify,current,complete,validUnit,recorded};
