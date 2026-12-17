'use strict';
const assert=require('node:assert/strict');
// Test the painted surface and transition, independently of H.264 availability
// in a Linux test engine. Real files run separately on a loopback server.
module.exports=async function measure(page,width,height,id){
 const box=await page.locator('#ccx-welcome').boundingBox();
 assert.ok(box&&Math.abs(box.x)<.5&&Math.abs(box.y)<.5&&Math.abs(box.width-width)<1&&Math.abs(box.height-height)<1,'full bleed '+JSON.stringify(box));
 const data=await page.evaluate(()=>{
  const el=document.getElementById('ccx-welcome'),v=el.querySelector('video');
  const bounds=el.querySelector('.film').getBoundingClientRect(),skip=el.querySelector('.skip span').getBoundingClientRect();
  const sound=el.querySelector('.sound').getBoundingClientRect();
  return {id:el.dataset.film,x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,
   ratio:bounds.width/bounds.height,skip:skip.bottom,sound:sound.bottom,visible:!el.querySelector('.sound').hidden,
   modal:el.getAttribute('aria-modal'),title:!!el.querySelector('.welcome-title'),
   entry:getComputedStyle(v).animationName,theme:document.querySelector('[name=theme-color]').content,
   base:getComputedStyle(el).getPropertyValue('--base').trim(),muted:v.muted,inline:v.playsInline,src:v.getAttribute('src')};
 });
 assert.equal(data.id,id);
 assert.ok(Math.abs(data.x-width/2)<1&&Math.abs(data.y-height/2)<1,'emblem centered');
 assert.ok(data.ratio>=.406&&data.ratio<=.61,'keep original emblem and fan in view');
 assert.ok(data.visible&&data.skip<=height-10&&data.sound<=height-5);
 assert.equal(data.modal,'true');assert.equal(data.title,false);assert.equal(data.inline,true);assert.equal(data.muted,false);
 assert.equal(data.theme,data.base);assert.equal(data.src,'./intro/'+id+'.mp4');
 assert.equal(data.entry,['ink-in','ember-in','fan-in','broth-in','silk-in']['abcde'.indexOf(id)]);
 await page.evaluate(()=>{
   const v=document.querySelector('#ccx-welcome video');
   v.dispatchEvent(new AnimationEvent('animationend',{bubbles:true,animationName:'child'}));
   if(!v.isConnected)throw Error('a child event removed the scene');
   v.dispatchEvent(new Event('ended'));
 });
 const out=await page.locator('#ccx-welcome .film-field').evaluate(el=>getComputedStyle(el).animationName);
 assert.equal(out,['ink-out','ember-out','fan-out','steam-out','silk-out']['abcde'.indexOf(id)]);
 await page.waitForSelector('#ccx-welcome',{state:'detached',timeout:2500});
 assert.equal(await page.locator('[name=theme-color]').getAttribute('content'),'#bb1827');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
};
