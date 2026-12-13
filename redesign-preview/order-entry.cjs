'use strict';
// Intermediate values (notably 0. and 0.0) are editor state only.
function nextKey(raw,key,selected,numeric){
 let next=raw||'';
 if(key!=='del'&&(selected||!numeric(next)))next=key==='.'?'0.':key;
 else if(key==='del')next=next.slice(0,-1);
 else if(key==='.'){if(next.includes('.'))return null;next=next===''?'0.':next+'.';}
 else next+=key;
 return next.length>12||(next.split('.')[1]?.length||0)>3?null:next;
}
function zeroMessage(scoped){return scoped?'数量已留空':'订货写 0 不算订，留空就是不订';}
function guardZero(key,field,raw,selected){return key==='0'&&field==='qty'&&selected&&Number(raw)>0;}
module.exports={nextKey,zeroMessage,guardZero};
