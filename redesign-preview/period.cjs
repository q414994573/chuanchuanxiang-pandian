'use strict';
// The shop date is assigned when opening a count. Never substitute the
// handset date, revision timestamp, or a date inferred from an order ID.
const start='2026-12-13';
function day(s){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const date=new Date(s+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===s;
}
const legacy=date=>day(date)&&date<start;
const official=date=>day(date)&&date>=start;
function totals(records,month){
 if(!/^\d{4}-(0[1-9]|1[012])$/.test(month))throw Error('月份无效');
 const latest=new Map(),rows=new Map();
 for(const o of records){
  if(!o.id||o.id.startsWith('test-'))continue;
  if(!Number.isSafeInteger(o.revision)||o.revision<1)throw Error('订单版本不完整');
  const last=latest.get(o.id);
  if(last&&last.revision===o.revision&&last.mutationId!==o.mutationId)throw Error('订单版本有冲突');
  if(!last||last.revision<o.revision)latest.set(o.id,o);
 }
 for(const o of latest.values()){
  if(!official(o.date)||!o.date.startsWith(month+'-')||o.orderStage!=='finalized')continue;
  const d=JSON.parse(o.snapshot);
  if(!Array.isArray(d.catalog)||d.date!==o.date)throw Error('订单日期或商品目录未核实');
  const seen=new Set();
  for(const p of d.catalog){
   if(seen.has(p.id))throw Error('商品编号重复');
   seen.add(p.id);
   if(d.scope&&!d.scope.includes(require('./count-flow.cjs').catOf(p)))continue;
   const n=o.quantities[p.id],unit=o.units[p.id];
   if(n===0)continue;
   if(!Number.isSafeInteger(n)||n<0||!unit?.trim())throw Error('数量或单位未核实');
   const key=JSON.stringify([p.id,unit]),row=rows.get(key)||{id:p.id,unit,quantity:0,orders:0};
   row.quantity+=n;row.orders++;
   if(!Number.isSafeInteger(row.quantity))throw Error('合计超出可核实范围');
   rows.set(key,row);
  }
 }
 // Quantities stay in integer thousandths, just like the stored order.
 return [...rows.values()];
}
module.exports={start,day,legacy,official,totals};
