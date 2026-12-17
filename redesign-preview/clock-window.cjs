'use strict';
// Performance clocks should be monotonic. Some engines/virtual-time hosts can
// briefly report a tick before the anchor. Never move a verified day backwards:
// only use a bounded interval confirmed by a consistent wall-clock delta.
const MAX_ROLLBACK=1000,MAX_AGE=21600000;
const koreaDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
function verifiedDay(anchor,epoch,tick,wall,shift=0){
 if(!anchor||anchor.epoch!==epoch)return '';
 const age=tick-anchor.tick;
 if(!Number.isFinite(age)||age>MAX_AGE)return '';
 let low=anchor.ms+age-shift,high=low+anchor.slack;
 if(age<0){
  const wallAge=wall-anchor.wall;
  // Do not treat a large rollback, missing wall sample, or disagreeing clocks
  // as evidence. Widen BOTH ends across the anchor instead of clamping high
  // backwards; midnight and the shifted 03:00 boundary remain fail-closed.
  if(age< -MAX_ROLLBACK||!Number.isFinite(wallAge)||Math.abs(wallAge)>MAX_ROLLBACK)return '';
  low=anchor.ms-MAX_ROLLBACK-shift;
  high=anchor.ms+anchor.slack+MAX_ROLLBACK-shift;
 }
 return koreaDay(low)===koreaDay(high)?koreaDay(low):'';
}
module.exports={verifiedDay,MAX_ROLLBACK};
