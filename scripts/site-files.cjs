'use strict';
// The public site keeps the existing relative URLs, bookmark and service-worker scope.
const fs=require('node:fs'), path=require('node:path');
const list=[
 ...require('./intro-files.cjs'),
 'assets/storefront.jpg','redesign-preview/logo.jpg',
 'index.html','current-order.json','catalog-legacy.json','count-core.js',
 ...['aliases.json','keyboard-fit.js','preview.bundle.js','preview.css'].map(x=>'redesign-preview/'+x),
 ...['index.html','firebase-config.json','manifest.webmanifest','install.js','notice-navigation.js',
 'phone-push.js','phone-service.js','release.json','assets/emblem-small.png','assets/overlay-relief-aligned.png',
 'assets/icons/apple-touch-v67.png','assets/icons/icon-192-v67.png','assets/icons/icon-512-v67.png'].map(x=>'ordering/'+x)
];
if(require.main===module){
 require('./check-site-assets.cjs').check(list);
 const out=process.argv[2];
 if(!out||fs.existsSync(out))throw Error('Provide a new staging directory');
 for(const src of list){
  const target=path.join(out,src);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.resolve(__dirname,'..',src),target,fs.constants.COPYFILE_EXCL);
 }
 fs.writeFileSync(path.join(out,'ordering/rescue.html'),require('./recovery-page.cjs')(out));
 console.log((list.length+1)+' published resources');
}
module.exports=list;
