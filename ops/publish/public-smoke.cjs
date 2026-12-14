'use strict';
const {primary,standby,smoke}=require('./gate.cjs');
async function probeBoth(check=smoke,pause=()=>new Promise(resolve=>setTimeout(resolve,10000))){
 return Promise.all([primary,standby].map(async url=>{
  for(let attempt=1;attempt<=2;attempt++){
   try{await check(url);return {url,attempt,ok:true}}
   catch(e){
    if(attempt===2)return {url,attempt,ok:false,error:e.message.split('\n')[0]};
    await pause();
   }
  }
 }));
}
module.exports={probeBoth};
if(require.main===module)probeBoth().then(results=>{
 for(const result of results){
  console.log(new Date().toISOString(),JSON.stringify(result));
  if(!result.ok)process.exitCode=1;
 }
});
