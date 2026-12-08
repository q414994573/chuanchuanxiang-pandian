'use strict';

// This controller owns only device feedback. It never reads or writes orders.
// Start speech inside the accepted user gesture; do not await a voice download,
// queue old taps, or let delayed platform callbacks block quantity editing.
const START_TIMEOUT_MS=6000;
const SPEAK_TIMEOUT_MS=10000;
const MAX_NAME_LENGTH=160;

function languageOf(text){
 const script=String(text).match(/[\p{Script=Han}\p{Script=Hangul}]/u)?.[0];
 if(script)return /\p{Script=Hangul}/u.test(script)?'ko-KR':'zh-CN';
 return /[A-Za-z]/.test(text)?'en-US':'zh-CN';
}
function voiceFor(voices,lang){
 let best=null,score=-1;
 for(const voice of voices){
  try{
   const code=String(voice.lang||'').replaceAll('_','-').toLowerCase();
   const family=lang.slice(0,2);
   // Mandarin names should not acquire a Cantonese voice just because both
   // languages are sometimes advertised with the broad "zh" prefix.
   const match=family==='zh'?(/^(zh|cmn)(?:-|$)/.test(code)&&!/^zh-(hk|mo)(?:-|$)/.test(code)):
    code===family||code.startsWith(family+'-');
   if(!match)continue;
   const value=(voice.localService===true?100:0)+(code===lang.toLowerCase()?20:0)+(voice.default===true?1:0);
   if(value>score){best=voice;score=value;}
  }catch(e){}
 }
 return best;
}

function create(win,options={}){
 const key=options.key||'ccx-product-speech-v1';
 let synth=null,Utterance=null,storage=null,available=false;
 try{synth=win?.speechSynthesis;Utterance=win?.SpeechSynthesisUtterance;
  available=typeof Utterance==='function'&&typeof synth?.speak==='function'&&typeof synth?.cancel==='function';
 }catch(e){}
 try{storage=win?.localStorage;}catch(e){}
 let enabled=false;
 try{enabled=available&&JSON.parse(storage?.getItem(key)||'null')?.enabled===true;}catch(e){}
 let hold=false,bag=[],last='';
 try{hold=available&&storage?.getItem(key+':hold')==='on';}catch(e){}
 function setHold(on){hold=available&&on===true;if(!hold)stopHold();try{storage?.setItem(key+':hold',hold?'on':'off');}catch(e){}}
 function stopHold(){if(flight?.hold)stop();}
 function speakHold(event,after){
  if(!hold||!event?.isTrusted||!visible()||events.has(event))return false;
  if(!bag.length){
   bag=['这项先待定','稍后再核对','留着回头定','这项待会儿看'];
   for(let i=3;i>0;i--){const j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
   if(bag[3]===last)[bag[0],bag[3]]=[bag[3],bag[0]];
  }
  const line=bag.at(-1);
  if(!speak(line,event,true,after))return false;
  last=bag.pop();return true;
 }
 let flight=null,generation=0;
 const events=new WeakSet();
 const support=()=>available;
 const settings=()=>({enabled});
 const active=()=>flight!==null;
 function visible(){
  try{return !!win?.document&&win.document.visibilityState!=='hidden'&&win.document.hidden!==true;}catch(e){return false;}
 }
 function notify(on){try{options.onActiveChange?.(on);}catch(e){}}
 function clearTimer(timer){
  if(timer===null)return;
  try{if(typeof win?.clearTimeout==='function')win.clearTimeout(timer);else clearTimeout(timer);}catch(e){}
 }
 function timer(fn,ms){
  const id=typeof win?.setTimeout==='function'?win.setTimeout(fn,ms):setTimeout(fn,ms);
  // Avoid keeping command-line validation alive; browser timer IDs are numbers.
  try{id?.unref?.();}catch(e){}
  return id;
 }
 function clearFlight(item){
  clearTimer(item.startTimer);clearTimer(item.endTimer);
  item.startTimer=null;item.endTimer=null;
  try{item.utterance.onstart=null;item.utterance.onend=null;item.utterance.onerror=null;}catch(e){}
 }
 function cancelEngine(){try{synth?.cancel();}catch(e){}}
 function finish(item,cancel=false){
  if(flight!==item)return;
  flight=null;generation++;clearFlight(item);
  // Invalidate the old callbacks before cancel(), which can fire synchronously.
  if(cancel)cancelEngine();
  // A callback from a hostile/broken engine must not unmute a newer utterance.
  if(flight===null)notify(false);
 }
 function stop(){
  if(flight)finish(flight,true);
 }
 function watchCompletion(item){
  if(flight!==item)return;
  if(!(item.hold?hold:enabled)||!visible()){finish(item,true);return;}
  if(item.started)return;
  item.started=true;
  clearTimer(item.startTimer);item.startTimer=null;
  clearTimer(item.endTimer);item.endTimer=null;
  try{item.endTimer=timer(()=>finish(item,true),SPEAK_TIMEOUT_MS);}catch(e){finish(item,true);}
 }
 function set(on){
  enabled=available&&on===true;
  if(!enabled)stop();
  try{storage?.setItem(key,JSON.stringify({enabled}));}catch(e){}
  return settings();
 }
 function speak(name,event,isHold=false,after=null){
  const allowed=()=>isHold?hold:enabled;
  try{
   if(!available||!allowed()||!event||event.isTrusted!==true)return false;
   if(!visible()){stop();return false;}
   if(typeof name!=='string')return false;
   const text=name.trim();
   if(!text||text.length>MAX_NAME_LENGTH||/[\u0000-\u001f\u007f]/.test(text)||/[\ud800-\udfff]/u.test(text))return false;
   if(events.has(event))return false;
   events.add(event);
   stop();
   // stop() may notify the host, so recheck a preference changed by that hook.
   if(flight||!allowed()||!visible())return false;
   const utterance=new Utterance(text),lang=languageOf(text);
   utterance.lang=lang;utterance.rate=1;utterance.pitch=1;utterance.volume=1;
   let voices=[];
   try{const list=synth.getVoices?.();if(Array.isArray(list))voices=list.slice(0,4096);}catch(e){}
   const voice=voiceFor(voices,lang);if(voice)utterance.voice=voice;
   // Empty/later-loaded voice lists are valid: explicit lang lets the platform
   // choose. Re-read voices on the next tap; never replay a tap on voiceschanged.
   const item={hold:isHold,id:++generation,utterance,started:false,startTimer:null,endTimer:null};
   flight=item;
   utterance.onstart=()=>watchCompletion(item);
   utterance.onend=()=>{if(flight!==item)return;finish(item);if(isHold&&hold&&enabled&&visible()&&!flight&&after){try{const name=after();if(name){events.delete(event);speak(name,event);}}catch(e){}}};
   utterance.onerror=()=>finish(item);
   notify(true);
   if(flight!==item||!allowed()||!visible()){if(flight===item)finish(item,true);return false;}
   try{
    item.startTimer=timer(()=>{
     if(flight!==item||item.started)return;
     // A delayed/missing start event need not mean silent playback. Honor a
     // playing engine once, then retain a hard bound if it never finishes.
     let speaking=false;
     try{speaking=synth.speaking===true;}catch(e){}
     if(flight!==item||item.started)return;
     if(speaking)watchCompletion(item);else finish(item,true);
    },START_TIMEOUT_MS);
    synth.speak(utterance);
    // cancel() and speak() need not clear a platform's paused state. Recover
    // only this fresh visible gesture, after its utterance has been queued.
    try{
     if(flight===item&&allowed()&&visible()&&synth.paused===true){
      const resume=synth.resume;
      if(typeof resume==='function'&&flight===item&&allowed()&&visible())resume.call(synth);
     }
    }catch(e){}
    return true;
   }catch(e){finish(item,true);return false;}
  }catch(e){stop();return false;}
 }
 // Lifecycle cleanup belongs to feedback, independent of whether the page is
 // currently editing a row. Events never cause speech to start or resume.
 try{win?.document?.addEventListener?.('visibilitychange',()=>{if(!visible())stop();});}catch(e){}
 try{win?.addEventListener?.('pagehide',stop);}catch(e){}
 return {support,settings,set,speak,stop,active,speakHold,setHold,stopHold,holdEnabled:()=>hold};
}

module.exports={create,languageOf,voiceFor,START_TIMEOUT_MS,SPEAK_TIMEOUT_MS,MAX_NAME_LENGTH};
