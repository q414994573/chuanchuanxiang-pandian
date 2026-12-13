'use strict';
const period=require('./period.cjs');
const time=require('./display-time.cjs');
function vaultPanel(message,running){
 return '<div class="sealed-history"><h3>旧单存档</h3><p>正式统计从 2026 年 12 月 13 日起。更早的单据可按日期查阅，原件保留。</p>'+
  '<button type="button" class="ghost" data-act="seal-old" '+(running?'disabled':'')+'>'+(running?'正在核对…':'备份并核对旧单')+'</button>'+
  '<p role="status" data-vault-status>'+message+'</p></div>';
}
function report(stats){
 return '已回读核对 '+stats.orders+' 张旧单、'+stats.versions+' 个订单版本、'+stats.drafts+' 份旧草稿、'+stats.heads+' 份共同单快照。新增 '+stats.created+' 份副本，原件保留。';
}
function archiveLabel(date){return period.legacy(date)?' · 旧单存档':'';}
function listHtml(d){return d.date+' · '+time.update(d)+' · '+(d.orderStage==='finalized'?'已定稿':'未定稿')+archiveLabel(d.date)+' · 第 '+d.revision+' 版';}
function heading(latest,current){
 if(!latest)return '尚未核对最近提交的订单';
 return '最近提交的订单 · '+latest.date+' · '+time.update(latest)+' · '+
  (latest.orderStage==='finalized'?'已定稿':'未定稿')+(current&&current.id!==latest.id?' · 正在查看另一份订单':'');
}
function returnPanel(d,head,shared,escape){
 const same=shared&&head?.localId===d.id&&head.stage==='draft';
 if(shared&&!same)return '';
 const note=same?'当前共同盘货 · '+d.date+' · '+time.update(head):'本机未提交盘货 · '+d.date+' · '+time.saved(d);
 return '<div class="card"><p>'+escape(note)+'</p><button class="ghost" type="button" data-act="return-draft">'+(same?'返回当前共同盘货':'返回未提交盘货')+'</button></div>';
}
module.exports={returnPanel,period,vaultPanel,report,archiveLabel,listHtml,heading};
