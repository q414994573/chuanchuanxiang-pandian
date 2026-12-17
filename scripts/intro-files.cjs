'use strict';
// Five fast first-use clips and their five optional HD masters. Nothing else.
module.exports=Object.freeze(['','hd/'].flatMap(dir=>[...'abcde'].map(id=>'ordering/intro/'+dir+id+'.mp4')));
