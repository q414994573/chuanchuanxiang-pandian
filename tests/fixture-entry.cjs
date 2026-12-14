'use strict';
// Isolated notice and splash tests intentionally serve synthetic JS. Pin the
// bytes actually served by those fixtures. Production hashes are exercised
// separately by shipped-bundle and critical-recovery.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
module.exports=function fixtureEntry(bundle=''){
 return fs.readFileSync(path.join(__dirname,'../ordering/index.html'),'utf8')
  .replace(/<[^>]+ integrity="sha256-[^"]+"[^>]*>/g,tag=>{
   const bytes=tag.includes('preview.bundle.js')?bundle:'';
   return tag.replace(/sha256-[^"]+/,'sha256-'+createHash('sha256').update(bytes).digest('base64'));
  });
};
