'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const recover=require('../scripts/recovery-page.cjs');
const read=f=>fs.readFileSync(f,'utf8');
const bridge='https://ccx-standby-414994573.pages.dev/bridge';
function build(out){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-standby-'));
 try{
  for(const file of require('../scripts/site-files.cjs')){
   fs.mkdirSync(path.dirname(path.join(tmp,file)),{recursive:true});
   fs.copyFileSync(file,path.join(tmp,file));
  }
  const write=(f,s)=>fs.writeFileSync(path.join(tmp,f),s);
  const config=JSON.parse(read('ordering/firebase-config.json'));
  if(!config.verifyFinalOrders||!config.sharedCounts||config.phonePushUrl!=='https://ccx-order-notices.q414994573.workers.dev')throw Error('Review production settings');
  const bundle=read('redesign-preview/preview.bundle.js'),validate=config.phonePushUrl+'/validate-count';
  if(bundle.split(validate).length!==2)throw Error('Review validation endpoint');
  write('redesign-preview/preview.bundle.js',bundle.replace(validate,bridge+'/validate-count'));
  write('ordering/firebase-config.json',JSON.stringify({...config,phonePushUrl:bridge}));
  write('ordering/install.js','/* Online standby. Do not install another push worker. */');
  write('ordering/phone-push.js',`(()=>{
   let account=null;
   customElements.define('ccx-phone-settings',class extends HTMLElement{
    connectedCallback(){this.textContent='备用站沿用主站已登记的通知设备，无需再次开启。未同步的本机草稿请回原入口查看。';}
   });
   window.ccxPhone={
    session(_,u){account=u;},async detach(){account=null;},
    async finalized(orderId,mutationId){
     const u=account;if(!u||!orderId||!mutationId)return;
     try{const token=await u.getIdToken();if(account!==u)return;
      await fetch('/bridge/finalized',{method:'POST',redirect:'error',credentials:'omit',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({orderId,mutationId}),signal:AbortSignal.timeout(10000)});
     }catch{/* Existing minute scan is independent. */}
    }
   };
  })();`);
  const html=recover(tmp).replace(/<p>若本站无法连接[^<]+<\/p><a id="ccx-independent"[^>]+>[^<]+<\/a>/,'').replace('这里是主站应急入口，沿用本机资料。若一直未能打开，请检查网络后重试。','这里是独立备用站。请联网后重试，或返回主站核对原有草稿。')
   .replace('<div id="app">','<details style="margin:8px 16px"><summary>备用站登录与草稿说明</summary>请用本人账号单独登录。核对日期和云端进度后再盘货。未同步输入保留在原入口，请勿清除数据。</details><div id="app">').replace('<div class="banner">川川香','<div class="banner">川川香 · 备用').replace('href="./"','href="https://q414994573.github.io/chuanchuanxiang-pandian/ordering/"').replace(/<link rel="manifest"[^>]*>/,'');
  if(!html.includes('川川香 · 备用')||!html.includes(bridge+'/validate-count')||html.includes(validate))throw Error('Standby wiring changed');
  fs.mkdirSync(out);
  function put(f,data){const name=path.join(out,f);fs.mkdirSync(path.dirname(name),{recursive:true});fs.writeFileSync(name,data);}
  for(const f of ['index.html','assets/storefront.jpg','redesign-preview/logo.jpg','catalog-legacy.json','ordering/assets/icons/apple-touch-v67.png','ordering/firebase-config.json'])put(f,fs.readFileSync(f));
  for(const f of require('../scripts/intro-files.cjs'))put(f,fs.readFileSync(f));
  put('ordering/index.html',html);
  // Mirror only the public release allowlist, never a browser's storage or request.
  const allowed=new Set(require('../scripts/site-files.cjs'));
  const manifest=JSON.parse(read('ordering/phone-service.js').match(/^const shellManifest=(.*);$/m)[1]);
  for(const [ref,sha] of Object.entries(manifest.digests)){
   const file=path.posix.join('ordering',ref.split('?')[0]);
   if(!allowed.has(file))throw Error('Not a public asset: '+file);
   const bytes=fs.readFileSync(file);
   if(!bytes.length||require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('Invalid recovery bytes: '+file);
   put('recovery/'+sha+'.bin',bytes);
  }
  put('_worker.js',read('ops/standby.mjs').replace('export async function handle','async function handle'));
  put('_routes.json',JSON.stringify({version:1,include:['/bridge/*'],exclude:[]}));
  put('_headers','/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Content-Security-Policy: frame-ancestors \'none\'; object-src \'none\'; base-uri \'none\'\n  Cache-Control: no-store\n/recovery/*\n  Access-Control-Allow-Origin: https://q414994573.github.io\n  Content-Type: application/octet-stream\n');
  put('404.html','<meta charset="utf-8"><a href="/ordering/">打开川川香备用站</a>');
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
module.exports=build;
if(require.main===module)build(process.argv[2]);
