'use strict';
const MAX_ROLLBACK=1000,MAX_AGE=21600000;
const koreaDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
function verifiedDay(anchor,epoch,tick,wall,shift=0){
 if(!anchor||anchor.epoch!==epoch)return '';
 const age=tick-anchor.tick;
 if(!Number.isFinite(age)||age<0||age>MAX_AGE)return '';
 const low=anchor.ms+age-shift,high=low+anchor.slack;
 return koreaDay(low)===koreaDay(high)?koreaDay(low):'';
}
function recoveryDelay(anchor,epoch,tick){
 if(!anchor||anchor.epoch!==epoch)return 0;
 const age=tick-anchor.tick;
 return Number.isFinite(age)&&age<0&&age>=-MAX_ROLLBACK?Math.ceil(-age)+1:0;
}
module.exports={verifiedDay,recoveryDelay,MAX_ROLLBACK};
