'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
module.exports=async function testSplashEdges(browser,width,{height=844,safeTop=0}={}){
 const page=await browser.newPage({viewport:{width,height},isMobile:true});
 try{
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   const file=u.pathname==='/ordering/'?'ordering/index.html':u.pathname.slice(1);
   if(file==='ordering/index.html')return route.fulfill({contentType:'text/html',body:require('./fixture-entry.cjs')()});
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
   el.classList.add('art-ready');
   const reveal=el.querySelector('.welcome-emblem').getAnimations()[0];
   if(reveal){reveal.pause();reveal.currentTime=2000;}
  },safeTop);
  const samples=[];
  for(const ms of [3000,3500,4900,null]){
   await page.evaluate(t=>{if(t===null)document.querySelector('#ccx-welcome').remove();else for(const a of document.getAnimations()){if(['ccx-red-out','ccx-imprint','ccx-welcome-exit'].includes(a.animationName)){a.pause();a.currentTime=t;}}},ms);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   if(ms!==null){
    const backings=await page.evaluate(()=>[document.documentElement,document.body].map(el=>getComputedStyle(el).backgroundColor));
    assert.deepEqual(backings,['rgb(168, 0, 28)','rgb(168, 0, 28)'],'native status-bar sampling backgrounds');
   }
   if(ms===4900){
    const match=await page.evaluate(async()=>{
     const art=document.querySelector('.welcome-art'),s=getComputedStyle(document.body,'::before');
     const mark=new Image();mark.src=s.backgroundImage.slice(5,-2);await Promise.all([art.decode(),mark.decode()]);
     const rect=art.getBoundingClientRect(),w=parseFloat(s.width),h=parseFloat(s.height);
     // object-fit:contain paints the square art centered in the image box.
     const size=Math.min(rect.width,rect.height);
     const delta=Math.max(Math.abs(rect.x+rect.width/2-parseFloat(s.left)),Math.abs(rect.y+rect.height/2-parseFloat(s.top)),Math.abs(size-w),Math.abs(size-h));
     const pixels=img=>{const c=document.createElement('canvas');c.width=c.height=384;const ctx=c.getContext('2d');ctx.drawImage(img,0,0,384,384);return ctx.getImageData(0,0,384,384).data;};
     const a=pixels(art),b=pixels(mark);let union=0,both=0;
     for(let i=0;i<a.length;i+=4){const x=a[i+3]>=128,y=b[i+3]>=128;if(x||y)union++;if(x&&y)both++;}
     return {delta,overlap:both/union,opacity:s.opacity};
    });
    assert.ok(match.delta<0.75 && match.overlap>0.99 && Number(match.opacity)>0 && Number(match.opacity)<=.25,'half-fade contour alignment '+JSON.stringify(match));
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
