'use strict';
const Time=require('./display-time.cjs');
const {confirmedProductEdits}=require('./product-edits.cjs');
const {small}=require('./product-labels.cjs');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The commit belongs to the whole version. Only label the endpoints with
// per-product names verified against the corresponding saved snapshots.
function productEditHtml(p,entries,day){
 if(!entries?.length)return '';
 const last=entries.at(-1);
 const summary=last.beforeActor&&last.afterActor
  ?last.beforeActor+' · '+last.before+' → '+last.afterActor+' · '+last.after
  :last.label;
 const name=small(p)||p.name;
 const endpoint=(version,value,person,unitOnly)=>{
  const missing=['未覆盖','目录未见','未盘'].includes(value);
  const caption=unitOnly?'单位 · 不订':missing?'':person?'操作人　'+person:'操作人未记录';
  return '<div><span>第 '+esc(version)+' 版</span><strong>'+esc(value)+'</strong>'+
   (caption?'<span>'+esc(caption)+'</span>':'')+'</div>';
 };
 const receipt=(revision,at,person,action)=>
  '<div><time>'+esc(Time.show(at,day))+'</time><span>第 '+esc(revision)+' 版 · '+esc(person?person+action:'提交人未记录')+'</span></div>';
 const lines=entries.slice().reverse().map(entry=>{
  const {previousRevision,previousAt,previousActor,revision,at,actor,before,after,beforeActor,afterActor,unitOnly}=entry;
  const previousAction=entry.previousConfirmed?'确认整单':previousRevision===1?'首次定稿':'提交';
  return '<li><div class="edit-pair">'+endpoint(previousRevision,before,beforeActor,unitOnly)+
   '<span aria-label="改为">→</span>'+endpoint(revision,after,afterActor,unitOnly)+'</div>'+
   '<div class="edit-receipts">'+receipt(previousRevision,previousAt,previousActor,previousAction)+
   receipt(revision,at,actor,entry.reopened?'重新定稿':'提交改单')+'</div></li>';
 }).join('');
 return '<details class="product-edits"><summary><span class="edit-short">'+esc(summary)+'</span>'+
  '<span class="edit-long">'+esc(name)+' · 定稿后变更 '+entries.length+' 次</span>'+
  '<span class="edit-toggle"><span class="edit-short">展开</span><span class="edit-long">收起</span></span></summary>'+
  '<ol aria-label="'+esc(name)+'已保存的变更，最新在前，韩国时间">'+lines+'</ol></details>';
}
module.exports={confirmedProductEdits,productEditHtml};
