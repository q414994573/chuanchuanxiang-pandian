'use strict';
// Balance long-running device checks. New tests always land in general.
const assigned = {
 'speech-navigation': 'navigation',
 'multi-search': 'search',
 'scoped-count-next': 'search',
 'input-speech': 'input',
 'search-progress': 'input',
 'search-hub': 'input',
 'splash': 'opening',
 'catalog-expansion': 'opening'
};
module.exports = (files,part)=>{
 if(!part)return files;
 const selected=files.filter(file=>(assigned[file.replace(/\.browser\.cjs$/,'')]||'general')===part);
 if(!selected.length)throw Error('Unknown or empty mobile test group '+part);
 return selected;
};
