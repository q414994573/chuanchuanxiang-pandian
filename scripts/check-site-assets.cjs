'use strict';
// Check the staged site's local, literal resources, including lazy views in
// the compiled JS. JS template URLs resolve against the document, not the JS.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const base='https://ccx.invalid/shop/';
function references(file,body){
 const doc=file.endsWith('.js')?'ordering/index.html':file;
 const urls=new Set();
 if(file.endsWith('.webmanifest')){
  for(const icon of JSON.parse(body).icons||[])urls.add(icon.src);
 }
 for(const m of body.matchAll(/(?:^|[\s<])(?:href|src)\s*=\s*["']([^"'<>\s]+)["']|\burl\(\s*["']?([^\s'")]+)["']?\s*\)/g)){
  const name=m[1]||m[2];
  if(!name.startsWith('#')&&!name.startsWith('data:')&&!name.includes('${')&&!name.includes('+'))urls.add(name);
 }
 if(file.endsWith('.js')){
  for(const m of body.matchAll(/["'`](\.\.?\/[\w./-]+\.(?:png|jpe?g|webp|gif|ico|svg|mp4|css|js|json|webmanifest))(?=[?#"'`])/gi))urls.add(m[1]);
 }
 const refs=new Set();
 for(const raw of urls){
  const url=new URL(raw,base+doc);
  if(url.origin!=='https://ccx.invalid')continue;
  if(!url.pathname.startsWith('/shop/'))throw Error(file+' references outside the site: '+raw);
  refs.add(decodeURIComponent(url.pathname.slice('/shop/'.length))+(url.pathname.endsWith('/')?'index.html':''));
 }
 return [...refs];
}
function check(files){
 const published=new Set(files);
 if(published.size!==files.length)throw Error('Duplicate published path');
 const videos=require('./intro-files.cjs');
 if(published.has('ordering/index.html')){
  for(const p of videos)if(!published.has(p))throw Error('Opening references unpublished resource: '+p);
 }
 for(const p of files)if((p.startsWith('ordering/intro/')||/\.mp4$/i.test(p))&&!videos.includes(p))throw Error('Unknown opening asset: '+p);
 // Generated during staging. Validate its full source set before accepting the link.
 if(files.includes('ordering/index.html')&&require('./recovery-page.cjs')(root))published.add('ordering/rescue.html');
 for(const file of files){
  const local=path.join(root,file);
  if(!fs.statSync(local).isFile()||!fs.statSync(local).size)throw Error('Empty or missing: '+file);
  if(!/\.(?:html|js|css|webmanifest)$/.test(file))continue;
  for(const ref of references(file,fs.readFileSync(local,'utf8'))){
   if(!published.has(ref))throw Error(file+' references unpublished resource: '+ref);
  }
 }
}
module.exports={check,references};
if(require.main===module)check(require('./site-files.cjs'));
