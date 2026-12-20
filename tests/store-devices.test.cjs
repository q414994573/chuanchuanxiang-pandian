'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {profiles,contextOptions,launchDeviceBrowser}=require('./store-devices.cjs');
const split=require('../scripts/mobile-parts.cjs');
test('the store retains its two iPhone profiles and one Galaxy Chrome profile',()=>{
 assert.deepEqual(profiles.map(p=>[p.id,p.model,p.engine]),[
  ['dawei','iPhone 18 Pro Max','webkit'],['yu','iPhone 14 Pro','webkit'],['boss','Samsung Galaxy Z Flip','chromium']
 ]);
 for(const p of profiles){
  const opts=contextOptions(p);
  assert.ok(opts.hasTouch&&opts.isMobile&&opts.deviceScaleFactor>1);
  assert.ok(opts.viewport.height>opts.viewport.width&&opts.viewport.width>=320);
  assert.equal(opts.timezoneId,'Asia/Seoul');
  assert.match(opts.userAgent,p.id==='boss'?/Android.+Chrome\/.+Mobile/:/iPhone.+Mobile.+Safari/);
  assert.doesNotMatch(opts.userAgent,/SamsungBrowser/);
 }
 assert.notDeepEqual(contextOptions(profiles[0]).viewport,contextOptions(profiles[1]).viewport);
});
test('a full release must run the fixed device suites in both engines exactly once',()=>{
 const workflow=fs.readFileSync('.github/workflows/reliability.yml','utf8');
 const runner=fs.readFileSync('scripts/release-check.cjs','utf8');
 const parts=workflow.match(/part: \[(.+)\]/)[1].split(', ');
 assert.match(workflow,/engine: \[chromium, webkit\]/);
 assert.match(workflow,/needs: \[checks, mobile\]/);
 assert.match(runner,/endsWith\('\.browser\.cjs'\)/);
 const all=fs.readdirSync('tests').filter(f=>f.endsWith('.browser.cjs'));
 const picked=parts.flatMap(name=>split(all,name));
 for(const suite of ['entry','audio','workflow']){
  const file='store-device-'+suite+'.browser.cjs';
  assert.equal(picked.filter(f=>f===file).length,1,file);
  assert.ok(!require('../scripts/site-files.cjs').includes('tests/'+file));
 }
 assert.ok(fs.existsSync('tests/store-device-notices.test.cjs'));
 assert.match(require('../package.json').scripts.test,/tests\/\*\.test\.cjs/);
});
test('Chrome device gate on GitHub Actions must request installed Chrome and fail if missing',async()=>{
 const old=process.env.GITHUB_ACTIONS;
 try{
  process.env.GITHUB_ACTIONS='true';
  const calls=[];
  const pw={chromium:{launch:opts=>{calls.push(opts);throw Error('missing browser');}}};
  await assert.rejects(launchDeviceBrowser(pw,'chromium'),/missing browser/);
  assert.deepEqual(calls,[{headless:true,channel:'chrome'}]);
 }finally{if(old==null)delete process.env.GITHUB_ACTIONS;else process.env.GITHUB_ACTIONS=old;}
});
