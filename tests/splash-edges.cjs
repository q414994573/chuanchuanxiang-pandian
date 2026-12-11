'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
module.exports=async function testSplashEdges(browser,width,{height=844,safeTop=0}={}){
 const page=await browser.newPage({viewport:{width,height},isMobile:true});
 try{
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   const file=u.pathname==='/ordering/'?'ordering/index.html':u.pathname.slice(1);
   if(/\.(html|css|png)$/.test(file)&&fs.existsSync(path.join(root,file)))
    return route.fulfill({path:path.join(root,file)});
   return route.fulfill({contentType:'text/javascript',body:''});
  });
  await page.goto('https://ccx.invalid/ordering/');
  await page.evaluate(inset=>{
   document.documentElement.style.setProperty('--safe-top',inset+'px');
   const el=document.querySelector('#ccx-welcome');
   document.querySelector('#app').innerHTML='<section class="card" style="height:100vh">订货单</section>';
   window.fade=el.getAnimations().find(a=>a.animationName==='ccx-welcome-exit');
   window.fade.pause();
  },safeTop);
  const samples=[];
  for(const ms of [3000,4000,4900,null]){
   await page.evaluate(t=>{if(t===null)document.querySelector('#ccx-welcome').remove();else window.fade.currentTime=t;},ms);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   if(ms!==null){
    const backings=await page.evaluate(()=>[document.documentElement,document.body].map(el=>getComputedStyle(el).backgroundColor));
    assert.deepEqual(backings,['rgb(168, 0, 28)','rgb(168, 0, 28)'],'native status-bar sampling backgrounds');
   }
   const png=await page.screenshot();
   samples.push(await page.evaluate(async data=>{
    const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
    const canvas=document.createElement('canvas');canvas.width=im.width;canvas.height=im.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0);
    return [...[2,im.width-3,26].map(x=>ctx.getImageData(x,300,1,1).data[1]), ...ctx.getImageData(4,4,1,1).data.slice(0,3)];
   },png.toString('base64')));
  }
  for(const row of samples){const [r,g,b]=row.slice(3);assert.ok(r>130&&g<65&&b<90,'top of viewport stays red at every sampled frame: '+row);}
  for(let col=0;col<3;col++){
   const [red,mid,late,end]=samples.map(row=>row[col]);
   assert.ok(red<45&&end>200&&mid>red+65&&end-mid>65&&Math.abs(late-end)<8,
    'gutter and card must fade continuously through removal: '+JSON.stringify(samples));
  }
 }finally{await page.close();}
};
