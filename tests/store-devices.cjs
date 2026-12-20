'use strict';
// Stable simulation fixtures, not measurements of staff handsets. Dimensions
// are CSS pixels; no real device IDs, accounts or production tokens are used.
const safari='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const profiles=Object.freeze([
 {id:'dawei',model:'iPhone 18 Pro Max',engine:'webkit',width:440,height:956,deviceScaleFactor:3,userAgent:safari},
 {id:'yu',model:'iPhone 14 Pro',engine:'webkit',width:393,height:852,deviceScaleFactor:3,userAgent:safari},
 {id:'boss',model:'Samsung Galaxy Z Flip',engine:'chromium',width:360,height:880,deviceScaleFactor:3,
  userAgent:'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'}
].map(Object.freeze));
function contextOptions(profile){
 const {width,height,deviceScaleFactor,userAgent}=profile;
 return {viewport:{width,height},screen:{width,height},deviceScaleFactor,userAgent,isMobile:true,hasTouch:true,locale:'zh-CN',timezoneId:'Asia/Seoul'};
}
async function launchDeviceBrowser(playwright,engine){
 if(!profiles.some(p=>p.engine===engine))throw Error('No store device for '+engine);
 // The Ubuntu release runner has stable Google Chrome. Do not silently
 // downgrade these Chrome checks to stock Chromium when it is missing.
 const stable=engine==='chromium'&&process.env.GITHUB_ACTIONS==='true';
 const browser=await playwright[engine].launch({headless:true,...(stable?{channel:'chrome'}:{})});
 console.log('Store phone simulation:',stable?'Google Chrome':engine,browser.version());
 return browser;
}
// Only emulate the OS display-mode signals. Leave other media queries native.
async function setDisplayMode(ctx,profile,standalone){
 await ctx.addInitScript(({standalone,ios})=>{
  const media=matchMedia.bind(window);
  window.matchMedia=q=>q==='(display-mode: standalone)'?media(standalone?'all':'not all'):media(q);
  if(ios)Object.defineProperty(navigator,'standalone',{value:standalone,configurable:true});
 },{standalone,ios:profile.engine==='webkit'});
}
module.exports={profiles,contextOptions,launchDeviceBrowser,setDisplayMode};
