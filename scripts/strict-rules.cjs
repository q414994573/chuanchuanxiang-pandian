// Separate rollout profile. Never activate before the validator and all clients are ready.
const {generateRules,versions}=require('./generate-rules.cjs');
function strict(){
 return generateRules(versions).replace(/[ \t]+$/gm,'')
 .replace('  match /members/',`  function verified(d) {
   let p=get(/databases/$(database)/documents/countChecks/$(request.auth.uid)).data;
   return p.expires>request.time && p.body==d.body && p.localId==d.localId && p.date==d.date
    && p.revision==d.revision && p.mutationId==d.mutationId && p.stage==d.stage;
  }
  function confirmed(id,d) {
   let h=getAfter(/databases/$(database)/documents/sharedCounts/current).data;
   let p=get(/databases/$(database)/documents/countChecks/$(request.auth.uid)).data;
   return sharedFinal(id) && h.updatedBy==request.auth.uid && h.date==d.date && p.mutationId==d.mutationId
    && p.quantities==d.quantities && p.units==d.units;
  }
  match /members/`)
 .replace('&& d.body is string','&& (headId != "current" || d.stage != "finalized" || verified(d)) && d.body is string')
 .replace("&& (request.resource.data.get('orderStage','pending') == 'pending' || sharedFinal(id))",
 `&& (group=='sandboxOrders' || id.matches('^test-.*') ? (request.resource.data.get('orderStage','pending')=='pending'||sharedFinal(id)) : confirmed(id,request.resource.data))`)
 .replace('&& request.resource.data.revision == resource.data.revision + 1 && audit()',`&& (group!='orders' || id.matches('^test-.*') || (linked(id) && (request.resource.data.orderStage=='pending' || confirmed(id,request.resource.data))))
    && request.resource.data.revision == resource.data.revision + 1 && audit()`);
}
module.exports=strict;
if(require.main===module)require('fs').writeFileSync('firestore.strict.rules',strict());
