'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const config=require('../firebase.json');
test('default Firestore deploy fails closed before touching cloud, emulator stays on original rules',()=>{
 assert.equal(config.firestore.rules,'firestore.rules');
 assert.equal(config.emulators.firestore.port,8080);
 assert.deepEqual(config.firestore.predeploy,['node scripts/block-default-firestore-deploy.cjs']);
 const r=spawnSync(process.execPath,[path.resolve(__dirname,'../scripts/block-default-firestore-deploy.cjs')],{encoding:'utf8'});
 assert.equal(r.status,1);assert.match(r.stderr,/BLOCKED.*emulator-only/);
});

// Invoke the pinned Firebase CLI's actual predeploy hook runner in a purely
// local fixture. Neither the deploy nor the Firebase network client is called.
for(const only of [undefined,'firestore','firestore:rules','firestore:indexes']){
 test('Firebase CLI default deploy hook blocks '+(only||'all targets'),async()=>{
  const {lifecycleHooks}=require('firebase-tools/lib/deploy/lifecycleHooks');
  const root=path.resolve(__dirname,'..');
  const opts={only,projectId:'demo-ccx-deploy-guard',projectRoot:root,
   config:{projectDir:root,path:x=>x,get:target=>config[target]}};
  await assert.rejects(lifecycleHooks('firestore','predeploy')({},opts),/predeploy error/);
 });
}
