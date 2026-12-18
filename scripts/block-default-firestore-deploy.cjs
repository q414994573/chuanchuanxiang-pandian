'use strict';
// Default firebase.json is the local emulator configuration, not a release
// rules approval. The Firebase CLI calls this before any Firestore deploy.
console.error('BLOCKED: firebase.json is emulator-only. Follow docs/接手维护说明.md; review the live rules and firestore.release.rules before any separately approved deployment.');
process.exitCode=1;
