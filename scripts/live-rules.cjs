// Keep the deployed 149-item predicate intact. The current generator is for the
// separate catalogue candidate. Apply this addition to the verified live base.
const fs=require('node:fs'),crypto=require('node:crypto');
const src=fs.readFileSync(process.argv[2],'utf8');
if(crypto.createHash('sha256').update(src).digest('hex')!=='24c6ba6d539992c18ad7c51f5741c29a621fc3ed4c699a14b385b84e99b33dc8')throw Error('Check the published base before applying the archive rules');
const marker='  match /{draftGroup}/{uid} {';
const extra=fs.readFileSync(require('node:path').join(__dirname,'history.rules.inc'),'utf8');
const change="   allow update: if permitted() && shape(request.resource.data,group)";
if(src.split(change).length!==2)throw Error('Unexpected order update block');
process.stdout.write(src.replace(marker,extra+marker).replace(change,change+"\n    && (group != 'orders' || resource.data.date >= '2026-12-13' && request.resource.data.date >= '2026-12-13')"));
