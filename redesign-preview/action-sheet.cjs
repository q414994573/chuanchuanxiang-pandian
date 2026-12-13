'use strict';
// One modal at a time. Return the explicit button value, never infer consent
// from a backdrop tap, navigation, hidden tab, or a native form submission.
let active=null;
function cancel(){active?.(null);}
function show({title,body,action='确定',danger=false,choices=null,input=null,notice=false,feedback}){
 if(active)return Promise.resolve(null);
 return new Promise(resolve=>{
  const previous=document.activeElement,scroll=window.scrollY,overflow=document.body.style.overflow;
  const el=document.createElement('dialog');
  el.className='ccx-sheet';el.setAttribute('aria-labelledby','sheet-heading');
  el.setAttribute('aria-describedby','sheet-explain');
  const node=(tag,cls,value,root=el)=>{
   const n=document.createElement(tag);n.className=cls;n.textContent=value;root.append(n);return n;
  };
  const heading=node('h2','sheet-heading',title);heading.id='sheet-heading';heading.tabIndex=-1;
  node('p','sheet-explain',body).id='sheet-explain';
  let field;
  if(input!==null){
   field=node('input','sheet-field','');field.type='text';field.inputMode='decimal';
   field.maxLength=16;field.value=input;field.setAttribute('aria-label','数量');
  }
  const controls=node('div','sheet-actions','');
  function finish(value){
   if(active!==finish)return;
   active=null;window.removeEventListener('pagehide',cancel);
   window.removeEventListener('popstate',cancel);
   document.removeEventListener('visibilitychange',onVisibility);
   if(el.open)el.close();
   el.remove();document.body.style.overflow=overflow;
   if(previous?.isConnected)previous.focus({preventScroll:true});
   window.scrollTo(0,scroll);
   resolve(value);
  }
  function onVisibility(){if(document.hidden)cancel();}
  function button(text,kind,fn){
   const b=node('button','sheet-'+kind,text,controls);b.type='button';b.dataset.sheet=kind;
   b.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    if(b.disabled)return;
    feedback?.(e);
    b.disabled=true;finish(fn());
   };
  }
  if(choices){
   controls.classList.add('sheet-options');
   for(const [value,label] of choices)button(label,'choice',()=>value);
  }else button(action,danger?'danger':'accept',()=>field?field.value:true);
  if(!notice)button(choices?'暂不处理':'取消','cancel',()=>null);
  el.oncancel=e=>{e.preventDefault();finish(null);};el.onclose=()=>finish(null);
  el.onclick=e=>e.stopPropagation();
  el.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();finish(null);}};
  active=finish;
  document.body.append(el);
  document.body.style.overflow='hidden';
  window.addEventListener('pagehide',cancel);window.addEventListener('popstate',cancel);
  document.addEventListener('visibilitychange',onVisibility);
  try{
   el.showModal();
   (field||heading).focus({preventScroll:true});field?.select();
  }catch{finish(null);}
 });
}
function message(err){
 const value=String(err?.message??err??'');
 if(/permission-denied|insufficient permissions/i.test(value))return '没有完成这次操作。请确认账号已登录，重新读取云端记录后再试。';
 if(/offline|network|unavailable|failed to fetch|timeout|deadline-exceeded/i.test(value))return '暂时连不上云端，请检查网络后重试。';
 if(/quota|storage.*(full|exceed)/i.test(value))return '这部手机空间不足，请先保留备份，再到“更多”检查空间。';
 if(/auth\/(invalid-credential|wrong-password|user-not-found|invalid-email)/i.test(value))return '账号或密码不正确，请检查后重试。';
 if(/firebase|^\w*Error|cannot read|is not (a |defined)|^failed|internal assertion/i.test(value)||!/[\u3400-\u9fff]/.test(value))return '操作未完成。请先保留本机输入，核对云端状态后重试。';
 return value;
}
module.exports={show,cancel,message};
