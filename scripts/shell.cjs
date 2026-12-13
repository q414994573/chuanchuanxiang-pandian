// Build after both JS bundles. Only immutable public resources below may be cached.
const fs=require('node:fs'),crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const html=fs.readFileSync('ordering/index.html','utf8');
const files=['index.html','./assets/emblem-small.png','./assets/overlay-relief-aligned.png','./firebase-config.json','../current-order.json','../redesign-preview/aliases.json',...Array.from(html.matchAll(/(?:src|href)="((?:\.\.?\/)[^"]+\.(?:js|css)(?:\?[^"]+)?)"/g),m=>m[1])];
const digests=Object.fromEntries(files.map(path=>[path,hash(fs.readFileSync('ordering/'+path.split('?')[0]))]));
const manifest=JSON.stringify({version:hash(JSON.stringify(digests)).slice(0,16),digests});
const file='ordering/phone-service.js';
fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^const shellManifest=.*$/m,'const shellManifest='+manifest+';'));
