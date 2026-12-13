'use strict';

// Only literal labels and descriptions live here. Account, dates and order
// values are escaped by the renderers before they are included in this page.
function shortcut(action,label,help){
 return `<div class="latest-action">
   <button class="ghost" type="button" data-act="${action}">${label}</button>
   <details class="action-help" name="count-shortcut-help">
     <summary aria-label="${label}的说明">ⓘ</summary><p>${help}</p>
   </details>
 </div>`;
}
function shortcuts({current,canOpen,canTrace,canAdjust}){
 const first=canOpen?
  shortcut('peer-current','打开当前盘货','继续大家共同填写的当前表，不会新建或清空内容。')+
  shortcut('scope-new','新建空白盘货','保留当前记录，选择盘货日期和本次类别。所有成员都会进入新表，未定稿内容会先确认并保留，未上传修改需先核对。'):'';
 const trace=canTrace?shortcut('trace-open','盘货轨迹','查谁盘过、交接记录、订单版本和定稿后修改。'):'';
 const scope=canAdjust?shortcut('scope-adjust','调整本单范围','选择本单要盘的类别。移出已盘过的类别前，会请你确认。'):'';
 const row=items=>items?`<div class="pair">${items}</div>`:'';
 if(!first&&!trace&&!scope&&!current)return '';
 return `<section class="card count-shortcuts" aria-label="盘货操作">
   ${current}<div class="count-actions">${row(first)}${row(trace+scope)}</div>
 </section>`;
}

function page({identity,actions,setup,resume,date,restart,lookup,revisions,feedback,phone,account,home,history,backups,health,reset,demo}){
 return [
  identity,actions,setup,resume,date,restart,lookup,revisions,
  feedback,phone,account,home,
  history,backups,health,reset,demo
 ].join('');
}
module.exports={shortcuts,page};
