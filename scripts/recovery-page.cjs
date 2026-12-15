'use strict';
// Build solely from public staged files. Never embed orders, login state or user data.
const fs=require('node:fs'),path=require('node:path');
module.exports=function recovery(dir){
 const read=file=>fs.readFileSync(path.join(dir,file),'utf8');
 const png=file=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,file)).toString('base64');
 let html=read('ordering/index.html').replace(/<script id="ccx-config-request">[\s\S]*?<\/script>/,'');
 const css=read('redesign-preview/preview.css').replace('../ordering/assets/overlay-relief-aligned.png',png('ordering/assets/overlay-relief-aligned.png'));
 if(/<\/style/i.test(css))throw Error('Unexpected style terminator');
 html=html.replace(/<link rel="preload" as="script"[^>]+>/,'').replace(/<link rel="stylesheet"[^>]+>/,()=>'<style>'+css+'</style>')
  .replace('src="./assets/emblem-small.png"','src="'+png('ordering/assets/emblem-small.png')+'"')
  .replace('<a href="./rescue.html">打开主站应急入口</a>','<a href="./">返回主站常用入口</a>')
  .replace('若一直停在这里，请联网后打开主站应急入口。沿用本机资料，请勿清除草稿。','这里是主站应急入口，沿用本机资料。若一直未能打开，请检查网络后重试。');
 const data={};
 for(const ref of ['./firebase-config.json','../current-order.json','../redesign-preview/aliases.json']){
  const body=read(path.join('ordering',ref));JSON.parse(body);data[ref]=body;
 }
 // Only the three literal public boot reads are local. All other requests,
 // including time checks, login, verification and synchronization, go to the network.
 const local=JSON.stringify(data).replace(/</g,'\\u003c');
 const scripts=['ordering/install.js','ordering/notice-navigation.js','count-core.js','ordering/phone-push.js','redesign-preview/preview.bundle.js','redesign-preview/keyboard-fit.js'];
 let i=0;
 html=html.replace(/<script(?: defer)? src="([^"]+)"(?: integrity="[^"]+")?><\/script>/g,(_,ref)=>{
  const file=path.join('ordering',ref.split('?')[0]);
  if(scripts[i++]!==file)throw Error('Review boot script order');
  let js=read(file);
  if(!js.trim()||/<\/script|<!--/i.test(js))throw Error('Unsafe inline content '+file);
  if(file==='redesign-preview/preview.bundle.js'){
   js='((fetch)=>{\n'+js+'\n})(((assets,net)=>(input,opts)=>typeof input==="string"&&Object.hasOwn(assets,input)&&opts?.cache==="no-store"&&!opts.method?Promise.resolve(new Response(assets[input],{headers:{"Content-Type":"application/json"}})):net(input,opts))('+local+',window.fetch.bind(window)));';
  }
  return '<script>\n'+js+'\n</script>';
 });
 if(i!==scripts.length||/<script[^>]* src=|<link rel="stylesheet"/i.test(html))throw Error('Incomplete rescue page');
 return html;
};
