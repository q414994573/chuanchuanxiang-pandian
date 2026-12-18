'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {expectations,run}=require('../check-sites.cjs');
const primary='https://q414994573.github.io/chuanchuanxiang-pandian/ordering/';
const standby='https://ccx-standby-414994573.pages.dev/ordering/';
async function smoke(url){
 const {chromium}=require('playwright-core');
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  await p.route('**/*',route=>{
   const req=route.request();
   return new URL(req.url()).origin===new URL(url).origin&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
  });
  await p.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
  if(p.url()!==url)throw Error('Unexpected navigation '+p.url());
  await p.locator('#ccx-welcome').waitFor({state:'detached',timeout:20000});
  await p.locator('#login input[name=account]').waitFor({state:'visible',timeout:20000});
  await p.locator('#login input[type=password]').waitFor({state:'visible',timeout:10000});
  await p.locator('#login button[type=submit]').waitFor({state:'visible',timeout:10000});
  if(p.url()!==url)throw Error('Fallback instead of requested page');
  if(url===standby&&!await p.locator('.banner').innerText().then(s=>s.includes('备用')))throw Error('Wrong site');
  console.log('Login form verified',url);
 }finally{await browser.close();}
}
async function gate(rows,after,probe=run){
 const count=rows.length;
 if(!count)throw Error('Missing checks');
 const failed=await probe(rows);
 if(failed.length)throw Error(failed.join('\n'));
 console.log('Verified',count,'resources');
 await after();
}
async function verify(mode,out){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ccx-primary-'));
 try{
  const main=path.join(tmp,'main');
  execFileSync(process.execPath,['scripts/site-files.cjs',main]);
  if(mode==='prepare')require('../standby.cjs')(out);
  const rows=expectations(main,out);
  if(mode==='prepare')await gate(rows.filter(r=>r.url.startsWith(new URL(primary).origin+'/')),()=>smoke(primary));
  else if(mode==='verify')await gate(rows,()=>smoke(standby));
  else throw Error('Invalid stage');
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
module.exports={gate,verify,smoke,primary,standby};
if(require.main===module)verify(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
