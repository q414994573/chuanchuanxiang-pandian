'use strict';

// Feedback is a device preference, never an order field or a save confirmation.
// WebKit does not expose the Vibration API:
// https://w3c.github.io/vibration/reports/implementation.html
// Start/resume audio only from a trusted gesture. Never await it before an action:
// https://webaudio.github.io/web-audio-api/#dom-audiocontext-resume
const GAP_MS=40;
const SOUND_SECONDS=0.03;
const RESUME_RETRY_MS=350;
const {rate,clips}=require('./keypad-clips.cjs');

function create(win,options={}){
 const key=options.key||'ccx-interaction-feedback-v1';
 let Audio=null,nav=null,storage=null,canVibrate=false;
 try{Audio=win?.AudioContext||win?.webkitAudioContext;}catch(e){}
 try{nav=win?.navigator;}catch(e){}
 try{canVibrate=typeof nav?.vibrate==='function';}catch(e){}
 try{storage=win?.localStorage;}catch(e){}
 const available={sound:typeof Audio==='function',vibration:canVibrate};
 let digits=true;
 try{digits=storage?.getItem(key+':digits')!=='off';}catch(e){}
 const buffers=new Map();
 let keypadNode=null;
 function setDigits(on){
  digits=on===true;
  if(!digits&&keypadNode?.name!=='del')stopKeypad();
  try{storage?.setItem(key+':digits',digits?'on':'off');}catch(e){}
 }
 let prefs={sound:false,vibration:false};
 try{
  const saved=JSON.parse(storage?.getItem(key)||'null');
  prefs={sound:available.sound&&saved?.sound===true,vibration:available.vibration&&saved?.vibration===true};
 }catch(e){}

 let context=null,resuming=null,generation=0,lastAt=-Infinity,vibrationStarted=false;
 const active=new Set(),events=new WeakSet();
 const support=()=>({...available});
 const settings=()=>({...prefs});
 function visible(){
  try{return !!win?.document&&win.document.visibilityState!=='hidden'&&win.document.hidden!==true;}catch(e){return false;}
 }
 function now(){
  try{const n=win?.performance?.now();if(Number.isFinite(n))return n;}catch(e){}
  return Date.now();
 }
 function ignorePromise(value){
  try{if(value&&typeof value.then==='function')Promise.resolve(value).catch(()=>{});}catch(e){}
 }
 function release(node){
  active.delete(node);
  if(keypadNode===node)keypadNode=null;
  try{node.osc.onended=null;}catch(e){}
  try{node.osc.disconnect();}catch(e){}
  try{node.gain.disconnect();}catch(e){}
 }
 function stopSound(){
  generation++;resuming=null;
  buffers.clear();
  for(const node of [...active]){
   try{node.osc.stop();}catch(e){}
   release(node);
  }
  const old=context;context=null;
  try{if(old&&old.state!=='closed')ignorePromise(old.close());}catch(e){}
 }
 function duckSound(){
  // Product narration briefly takes priority. Keep the reusable audio context
  // and the stored preference intact; vibration remains an independent channel.
  for(const node of [...active]){
   try{node.osc.stop();}catch(e){}
   release(node);
  }
 }
 function stopKeypad(){
  if(!keypadNode)return;
  const old=keypadNode;
  try{old.osc.stop();}catch(e){}
  release(old);
 }
 function soundMuted(){
  try{return options.soundMuted?.()===true;}catch(e){return false;}
 }
 function stopVibration(){
  if(vibrationStarted){try{nav.vibrate(0);}catch(e){}vibrationStarted=false;}
 }
 function stop(){stopSound();stopVibration();lastAt=-Infinity;}
 function set(kind,on){
  if(kind!=='sound'&&kind!=='vibration')return settings();
  prefs[kind]=available[kind]&&on===true;
  if(!prefs[kind]){if(kind==='sound')stopSound();else stopVibration();}
  // A storage failure must not prevent the user's immediate setting or action.
  try{storage?.setItem(key,JSON.stringify(prefs));}catch(e){}
  return settings();
 }
 function resume(ctx){
  if(resuming?.context===ctx)return;
  const flight={context:ctx,generation,at:now()};
  try{
   const result=ctx.resume();
   if(result&&typeof result.then==='function'){
    resuming=flight;
    // Deliberately no playback continuation. A delayed resume can only enable
    // a later, fresh tap; it must never replay an old click after 10–20 seconds.
    Promise.resolve(result).then(()=>{if(resuming===flight)resuming=null;},()=>{
     if(resuming===flight&&context===ctx&&generation===flight.generation)stopSound();
    });
   }
  }catch(e){if(context===ctx)stopSound();}
 }
 function audioContext(recover=false){
  if(context?.state==='closed')stopSound();
  // A pending resume can be stranded by an iOS interruption; replace that
  // context only on a fresh, visible user gesture, and never replay an old key.
  if(context&&(recover||context.state==='interrupted')&&context.state!=='running'&&resuming?.context===context&&now()-resuming.at>=RESUME_RETRY_MS)stopSound();
  if(!context)context=new Audio({latencyHint:'interactive'});
  const ctx=context;
  if(ctx.state!=='running')resume(ctx);
  return context===ctx?ctx:null;
 }
 function prepareKeypad(event){
  // Give the first touch that opens the pad a chance to unlock Web Audio,
  // including when the name announcement has suppressed its normal click.
  if(event?.isTrusted!==true||!prefs.sound||!visible())return;
  if(event.type==='pointerdown'&&event.pointerType==='touch'&&nav?.userActivation?.isActive===false)return;
  try{audioContext(true);}catch(e){}
 }
 function bufferFor(ctx,name){
  if(buffers.has(name))return buffers.get(name);
  // The same integrity-checked app bundle supplies all twelve recordings.
  // Decode just this short key on first use. No fetch or delayed callback.
  const bytes=win.atob(clips[name]);
  if(!bytes.length||bytes.length%2)throw Error('Invalid keypad recording');
  const buffer=ctx.createBuffer(1,bytes.length/2,rate);
  const data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++){
   const value=bytes.charCodeAt(2*i)|(bytes.charCodeAt(2*i+1)<<8);
   data[i]=((value<<16)>>16)/32768;
  }
  buffers.set(name,buffer);
  return buffer;
 }
 function keypadSound(ctx,name){
  let node;
  try{
   const buffer=bufferFor(ctx,name);
   node={osc:ctx.createBufferSource(),gain:ctx.createGain(),name};
   node.osc.buffer=buffer;
   node.gain.gain.setValueAtTime(name==='del'?2.3:1.65,ctx.currentTime);
   node.osc.connect(node.gain);node.gain.connect(ctx.destination);
   node.osc.onended=()=>release(node);
   duckSound();
   options.interruptSpeech?.();
   active.add(node);keypadNode=node;
   node.osc.start(ctx.currentTime);
   return true;
  }catch(e){
   if(node)release(node);
   return false;
  }
 }
 function sound(name){
  let ctx,node;
  try{
   ctx=audioContext(!!name);
   if(!ctx)return false;
   // Pending/interrupted audio is skipped, not queued. The underlying app
   // action continues immediately even if the browser never permits audio.
   if(ctx.state!=='running')return true;
   if(name){
    if(keypadSound(ctx,name))return true;
    // On older engines fall back to the normal click, respecting narration.
    if(soundMuted())return false;
   }
   if(active.size>=2)return false;
   node={osc:ctx.createOscillator(),gain:ctx.createGain()};
   active.add(node);
   const t=ctx.currentTime;
   node.osc.type='sine';node.osc.frequency.setValueAtTime(900,t);
   node.gain.gain.setValueAtTime(0,t);
   node.gain.gain.linearRampToValueAtTime(0.055,t+0.003);
   node.gain.gain.linearRampToValueAtTime(0,t+SOUND_SECONDS);
   node.osc.connect(node.gain);node.gain.connect(ctx.destination);
   node.osc.onended=()=>release(node);
   node.osc.start(t);node.osc.stop(t+SOUND_SECONDS);
   return true;
  }catch(e){
   if(node){try{node.osc.stop();}catch(e){}release(node);}
   if(context===ctx)stopSound();
   return false;
  }
 }
 function play(event,keyName){
  try{
   if(!event||event.isTrusted!==true)return false;
   if(!visible()){stop();return false;}
   if((!prefs.sound&&!prefs.vibration)||events.has(event))return false;
   const pad=typeof keyName==='string'&&Object.prototype.hasOwnProperty.call(clips,keyName);
   const name=pad&&(digits||keyName==='del')?keyName:null;
   stopKeypad();
   const at=now();
   // Accepted distinct key events must not be folded into one another.
   if(!pad&&at>=lastAt&&at-lastAt<GAP_MS)return false;
   lastAt=at;events.add(event);
   let attempted=false;
   if(prefs.vibration){try{nav.vibrate(8);vibrationStarted=true;attempted=true;}catch(e){}}
   if(prefs.sound&&(name||!soundMuted()))attempted=sound(name)||attempted;
   return attempted;
  }catch(e){return false;}
 }
 return {support,settings,set,play,stop,duckSound,stopKeypad,prepareKeypad,
  digitsEnabled:()=>digits,setDigits};
}

module.exports={create};
