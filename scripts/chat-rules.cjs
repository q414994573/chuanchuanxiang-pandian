'use strict';
// Generate a *separate* candidate from the pinned production policy. Do not
// alter the release baseline, default emulator rules, or stricter trial rules.
const fs=require('node:fs'),path=require('node:path');
const {expected}=require('./check-live-rules.cjs');
const candidate=path.resolve(__dirname,'../firestore.chat.rules');
const addition=`  match /orders/{orderId}/messageReads/{key} {
   function received(mutation) {
    let revision=get(/databases/$(database)/documents/orders/$(orderId)/revisions/$(mutation)).data;
    return revision.orderStage == 'finalized' && revision.mutationId == mutation
      && revision.updatedBy != request.auth.uid;
   }
   function validRead() {
    let d=request.resource.data;
    return d.keys().hasOnly(['uid','name','mutationId','readAt'])
      && d.uid == request.auth.uid
      && d.mutationId is string && d.mutationId.matches('^[a-zA-Z0-9-]{10,80}$')
      && key == d.mutationId + '_' + request.auth.uid
      && d.name == get(/databases/$(database)/documents/members/$(request.auth.uid)).data.name
      && d.readAt == request.time && received(d.mutationId);
   }
   allow read: if member();
   allow create: if member() && validRead();
   allow update,delete: if false;
  }
  match /shopAssets/orderAvatars {
   allow get: if member();
   allow list,write: if false;
  }
`;
function generate(){
 const original=expected(151),marker='  match /members/{uid} {';
 if(original.split(marker).length!==2)throw Error('Review member rule anchor');
 return original.replace(marker,()=>addition+marker);
}
module.exports={generate,addition};
if(require.main===module)fs.writeFileSync(candidate,generate());
