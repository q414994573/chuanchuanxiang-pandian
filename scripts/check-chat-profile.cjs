'use strict';
// Read-only prerequisite for a separately reviewed Firestore migration.
// This checks the retained blocks, not the rest of the policy or its deployment.
const fs=require('node:fs');
const {addition}=require('./chat-rules.cjs');
function check(rules){
 if(rules.split(addition).length!==2)throw Error('Missing or changed order message receipts or shop avatars. Review and test both before migration.');
}
if(require.main===module){
 if(process.argv.length!==3)throw Error('Supply exactly one reviewed local rules file.');
 check(fs.readFileSync(process.argv[2],'utf8'));
 console.log('Retained the reviewed receipt and avatar blocks. Emulator checks and separate release approval still required.');
}
module.exports=check;
