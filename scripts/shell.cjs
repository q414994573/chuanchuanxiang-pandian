// Build after both JS bundles. Only immutable public resources below may be cached.
const fs=require('node:fs'),crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const entry='ordering/index.html';
let html=fs.readFileSync(entry,'utf8');
for(const file of ['../count-core.js','../redesign-preview/preview.bundle.js']){
 const data=fs.readFileSync('ordering/'+file);
 if(!data.length)throw Error('Empty script '+file);
 const digest=hash(data),integrity='sha256-'+Buffer.from(digest,'hex').toString('base64');
 const ref=file+'?v='+digest.slice(0,16);
 const tag=html.split('\n').find(line=>line.startsWith('<script defer src="'+file+'?'));
 if(!tag)throw Error('Missing script '+file);
 html=html.replace(tag,'<script defer src="'+ref+'" integrity="'+integrity+'"></script>');
 if(file.endsWith('bundle.js'))html=html.replace(/<link rel="preload" as="script"[^>]+>/,'<link rel="preload" as="script" href="'+ref+'" integrity="'+integrity+'">');
}
// A new layout and its JS must travel together, including the first load
// before the service worker controls the page.
const sheet='../redesign-preview/preview.css';
const styles=fs.readFileSync('ordering/'+sheet);
const ref=/href="\.\.\/redesign-preview\/preview\.css\?v=[^"]+"/;
if(!styles.length||!ref.test(html))throw Error('Check stylesheet reference');
html=html.replace(ref,'href="'+sheet+'?v='+hash(styles).slice(0,16)+'"');
fs.writeFileSync(entry,html);
const files=['index.html','./assets/emblem-small.png','./assets/overlay-relief-aligned.png','./firebase-config.json','../current-order.json','../redesign-preview/aliases.json',...Array.from(html.matchAll(/(?:src|href)="((?:\.\.?\/)[^"]+\.(?:js|css)(?:\?[^"]+)?)"/g),m=>m[1])];
const digests=Object.fromEntries(files.map(path=>[path,hash(fs.readFileSync('ordering/'+path.split('?')[0]))]));
const manifest=JSON.stringify({version:hash(JSON.stringify(digests)).slice(0,16),digests});
const file='ordering/phone-service.js';
fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/^const shellManifest=.*$/m,'const shellManifest='+manifest+';'));
