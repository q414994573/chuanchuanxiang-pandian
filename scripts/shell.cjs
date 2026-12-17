// Build after both JS bundles. Only immutable public resources below may be cached.
const fs=require('node:fs'),crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const entry='ordering/index.html';
let html=fs.readFileSync(entry,'utf8');
// The startup controller is available before any external dependency. The
// optional movies never enter the critical shell or its recovery inventory.
const videos={},hd={};
for(const file of require('./intro-files.cjs')){
 const bytes=fs.readFileSync(file),master=file.includes('/hd/');
 // Repeated WebKit blob playback can reject files at the 2 MiB boundary.
 if(bytes.length>(master?2*1024*1024-1:360*1024)||bytes.toString('ascii',4,8)!=='ftyp'||bytes.indexOf('moov')<0||
  bytes.indexOf('moov')>=bytes.indexOf('mdat'))throw Error('Check fast-start opening movie '+file);
 const row={sha:hash(bytes),size:bytes.length};
 if(master)hd[file.at(-5)]=row;
 else videos[file.replace('ordering/','./')]=row;
}
if(new Set([...Object.values(videos),...Object.values(hd)].map(v=>v.sha)).size!==10)throw Error('Missing distinct opening movies');
const source='ordering/splash.js',opening=fs.readFileSync(source,'utf8').trim()
 .replace(/^ const hdManifest=.*$/m,' const hdManifest='+JSON.stringify(hd)+';');
const slot=/<script id="ccx-opening">[\s\S]*?<\/script>/g;
if(!opening.includes(' const hdManifest='+JSON.stringify(hd))||/<\/script|<!--/i.test(opening)||html.match(slot)?.length!==1)throw Error('Review inline opening controller');
fs.writeFileSync(source,opening+'\n');
html=html.replace(slot,()=>'<script id="ccx-opening">\n'+opening+'\n</script>');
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
const worker=fs.readFileSync(file,'utf8');
if(!/^const introManifest=.*$/m.test(worker))throw Error('Missing optional media inventory');
fs.writeFileSync(file,worker.replace(/^const shellManifest=.*$/m,'const shellManifest='+manifest+';')
 .replace(/^const introManifest=.*$/m,'const introManifest='+JSON.stringify(videos)+';'));
