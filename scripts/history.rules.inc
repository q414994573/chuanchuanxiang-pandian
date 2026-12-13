  // Sealed copies: only copy the existing document, never accept a replacement.
  function oldCopy(source) {
   return member() && source.date < '2026-12-13' && request.resource.data == source;
  }
  match /preOrders/{id} {
   allow read: if member();
   allow create: if oldCopy(get(/databases/$(database)/documents/orders/$(id)).data);
   match /revisions/{rev} {
    allow read: if member();
    allow create: if oldCopy(get(/databases/$(database)/documents/orders/$(id)/revisions/$(rev)).data);
   }
  }
  match /preDrafts/{id} {
   allow read: if member();
   allow create: if oldCopy(get(/databases/$(database)/documents/sharedCounts/current/archives/$(id)).data);
  }
  match /preHeads/{id} {
   allow read: if member();
   allow create: if id == request.resource.data.mutationId && oldCopy(get(/databases/$(database)/documents/sharedCounts/current).data);
  }
  match /sharedCounts/{headId}/tracePages/{id} {
   function rollover() {
    let prior = get(/databases/$(database)/documents/sharedCounts/$(headId)).data;
    let next = getAfter(/databases/$(database)/documents/sharedCounts/$(headId)).data;
    return prior.mutationId == id && request.resource.data == prior
     && next.orderId == prior.orderId && next.revision == prior.revision + 1
     && next.updatedBy == request.auth.uid && next.updatedAt == request.time;
   }
   allow read: if member() && headId in ['current','test-current'];
   allow create: if member() && headId in ['current','test-current'] && rollover();
  }
