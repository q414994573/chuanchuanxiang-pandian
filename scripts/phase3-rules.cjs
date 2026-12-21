'use strict';
// Generate only the isolated candidate. Never write to either deployment profile.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const pinned='ef73f928012c9c83e2d874d2150bf3034e51ec0a664737d7d628aa8cbe382c8d';
const candidate=path.join(root,'firestore.phase3.rules');
function generate({proof=false}={}){
 let src=read('firestore.release.rules');
 if(crypto.createHash('sha256').update(src).digest('hex')!==pinned)throw Error('Reconcile the new release rules before rebuilding the candidate');
 const replace=(from,to)=>{
  if(src.split(from).length!==2)throw Error('Unexpected release marker '+from.slice(0,58));
  src=src.replace(from,()=>to);
 };
 const {versions}=require('./generate-rules.cjs');
 const units=Object.fromEntries(versions[0].map(p=>[p.id,p.unit||'']));
 // Older catalogues are subsets. shape() checks the exact set before comparing units.
 for(const v of versions)for(const p of v)if(units[p.id]!== (p.unit||''))throw Error('Review catalogue unit '+p.id);
 // A single constant per catalogue leaves room in the per-request rule budget.
 for(const v of versions){
  const ids=v.map(p=>p.id);
  if(ids.some(id=>!/^[a-z]+:[0-9]+$/.test(id)))throw Error('Unexpected catalogue key');
  replace('d.units.keys().hasOnly('+JSON.stringify(ids)+')',"d.units.keys().hasOnly('"+ids.join(' ')+"'.split(' '))");
 }
 const helpers=`  // Korea has a fixed UTC+09 offset. Only request.time determines the window.
  function inWindow(date, opening) {
   let parts=date.split('-');
   let day=timestamp.date(int(parts[0]), int(parts[1]), int(parts[2]));
   let local=request.time+duration.value(9,'h');
   return date >= '2026-12-13' && day.year()==int(parts[0]) && day.month()==int(parts[1]) && day.day()==int(parts[2])
    && day <= local + duration.value(opening ? 7 : 0,'d') && local < day+duration.value(27,'h');
  }
  function templateUnits(u) {
   let expected=${JSON.stringify(units)};
   return u.diff(expected).changedKeys().hasOnly(['cn:45','other:11','kr:67'])
    && u.get('kr:67','박스') in ['박스','봉']
    && u['cn:45'] in ['', '박스', '봉'] && u['other:11'] in ['', '세트', '몸통만'];
  }
  function changedOrder(d, priorStage) {
   let changes=d.diff(resource.data).affectedKeys();
   return (priorStage=='finalized' ? resource.data.orderStage=='finalized' : resource.data.orderStage=='pending')
    && (d.orderStage=='pending'
      ? (priorStage=='finalized' && changes.hasOnly(['orderStage','mutationId','revision','updatedBy','updatedByName','updatedAt']))
      : (unitChange() && changes.hasOnly(['orderStage','snapshot','quantities','units','mutationId','revision','updatedBy','updatedByName','updatedAt'])));
  }
  function currentWrite(id, d, creating) {
   let prior=get(/databases/$(database)/documents/sharedCounts/$(sharedHead(id))).data;
   let next=getAfter(/databases/$(database)/documents/sharedCounts/$(sharedHead(id))).data;
   return prior.orderId==id && next.orderId==id && prior.date==d.date && next.date==d.date
    && next.revision==prior.revision+1 && next.mutationId==d.mutationId
    && (sharedHead(id)=='test-current' || inWindow(d.date,false))
    && (creating
     ? (prior.stage=='draft' && d.orderStage=='finalized' && d.get('stockEdits','')=='' && d.get('stockUnits',{})=={})
     : changedOrder(d,prior.stage))
    && (d.orderStage=='finalized'
        ? (next.stage=='finalized' && next.body==d.snapshot${proof?" && (sharedHead(id)=='test-current' || approved(next,d))":''})
        : next.stage=='draft');
  }
`;
 const approval=`  // Exercise only with an independent trusted proof issuer in the emulator.
  function approved(h,d) {
   let p=get(/databases/$(database)/documents/countChecks/$(request.auth.uid)).data;
   return p.expires > request.time && p.stage=='finalized' && p.localId==h.localId
    && p.date==h.date && p.revision==h.revision && p.mutationId==h.mutationId
    && p.body==h.body && p.quantities==d.quantities && p.units==d.units;
  }
`;
 const marker='  match /members/{uid}';
 replace(marker,(proof?approval:'')+helpers+marker);
 // The required, identical first revision checks the full unit map. Subsequent
 // writes restrict changes to the two selectable fields on the order itself.
 replace('&& request.resource.data.mutationId == mutation',
  `&& request.resource.data.mutationId == mutation
     && (group!='orders' || request.resource.data.revision!=1 || templateUnits(request.resource.data.units))`);
 // Do not run the legacy independent order path on the shared collection.
 replace("&& (request.resource.data.get('orderStage','pending') == 'pending' || sharedFinal(id))",
  "&& (group=='orders' ? currentWrite(id,request.resource.data,true) : (request.resource.data.get('orderStage','pending')=='pending' || sharedFinal(id)))");
 const start=src.indexOf("    && ((!linked(id)"),finish=src.indexOf(';',start);
 if(start<0||finish<start)throw Error('Missing sandbox rule');
 const sandbox=src.slice(start+7,finish);
 replace(src.slice(start,finish),"    && (group=='orders' ? currentWrite(id,request.resource.data,false) : "+sandbox+")");
 replace("&& d.updatedByName == get(/databases/$(database)/documents/members/$(request.auth.uid)).data.name; }",
  `&& d.updatedByName is string && d.updatedByName.size()>0 && d.updatedByName.size()<=20
    && d.updatedByName == get(/databases/$(database)/documents/members/$(request.auth.uid)).data.name; }`);
 replace('function unused() { return !exists(',`function unused() {
    return (headId=='test-current' || inWindow(request.resource.data.date,true))
     && !exists(`);
 replace('&& ((request.resource.data.localId == resource.data.localId && request.resource.data.orderId == resource.data.orderId',
  `&& request.resource.data.mutationId != resource.data.mutationId
    && ((request.resource.data.localId == resource.data.localId && request.resource.data.orderId == resource.data.orderId
      && request.resource.data.date == resource.data.date`);
 replace("return o.mutationId == d.mutationId && o.updatedAt == request.time",
  "return o.mutationId == d.mutationId && o.updatedAt == request.time && o.updatedBy == request.auth.uid && o.date == d.date");
 return src.replace(/[ \t]+$/gm,'');
}
module.exports={generate,candidate};
if(require.main===module){
 const content=generate();
 if(process.argv.length===3&&process.argv[2]==='--write')fs.writeFileSync(candidate,content);
 else if(process.argv.length!==2||fs.readFileSync(candidate,'utf8')!==content)throw Error('Phase 3 candidate differs. Review and regenerate with --write.');
}
