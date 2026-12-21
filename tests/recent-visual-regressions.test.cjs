'use strict';
const scopePins=require('./v84-scope-pins.json');
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p));
const v77Approved=new Set(['redesign-preview/preview.js','redesign-preview/preview.bundle.js']);
for(const [file,hash] of Object.entries(require('./v76-preserved-files.json'))){
 if(file==='ordering/splash.js'){
  test('the five new openings replace the v76 controller in the actual production entry',()=>{
   const source=read(file).toString().trim();
   const html=read('ordering/index.html').toString();
   const scripts=[...html.matchAll(/<script id="ccx-opening">([\s\S]*?)<\/script>/g)];
   a.equal(scripts.length,1);
   a.equal(scripts[0][1].trim(),source);
   a.match(source,/\.\/intro\//);
   a.doesNotMatch(html,/<script[^>]*src="\.\/splash\.js/);
  });
  continue;
 }
 if(file==='current-order.json'){
  test('archived 147-item catalogue keeps its reviewed metadata exactly',()=>a.equal(crypto.createHash('sha256').update(read('catalog-v147.json')).digest('hex'),'6ecd8210e30bd2d9d867ff0bc528c898daed976d507d8c4a4324c3760af2f74d'));
  continue;
 }
 if(file==='firestore.rules'){
  // Preserve the historical digest, the only authorized addition, and its exact location.
  test('pin the reviewed 149-, 150- and 151-item rules including atomic order amendments',()=>{
   const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
   const {generateRules,versions}=require('../scripts/generate-rules.cjs');
   const rules=read(file).toString(),delta=read('scripts/history.rules.inc').toString();
   const marker='  match /{draftGroup}/{uid} {';
   a.equal(sha(delta),'2bbf8961e9f199bded7701ff9a33d2962e7c21555a36b4c669c5efcff913924e');
   a.equal(rules.split(delta+marker).length,2);
   a.equal(sha(generateRules(versions.slice(1)).replace('data.pos < 152','data.pos < 151')),'1ac03eee4fe2882665639f209cf0bbb20b44ef779c238b8abf9b884d7f305f62');
   a.equal(sha(generateRules(versions.slice(2)).replace('data.pos < 152','data.pos < 150').replace(delta+marker,marker)),'99236df7d36c075721e5988c6c79f53db908b36c81240609ef807e4a674ea282');
   // Reconstruct the old profile from the catalogue archive. The original
   // pre-history digest still protects every line of its 149-item contract.
   a.deepEqual(versions.map(v=>v.length),[152,151,150,149,147,146,144,142,138,137,129]);
   a.equal(rules,generateRules(versions));
   const previous=generateRules(versions.slice(3)).replace('data.pos < 152','data.pos < 149');
   a.equal(sha(previous.replace(delta+marker,marker)),'aa2e7bfb8da6fc562dbe25fde3ff179fa2680e1f268a59cbbb9944859e349272');
  });
  continue;
 }
 if(file==='count-core.js'){
  // Reconstruct the pinned pre-box version, preserving every unrelated line.
  test('count core changes only for the new catalogue size, kimchi and the historic bag unit',()=>{
   const src=read(file).toString();
   const line="  if(p.id==='kr:67'&&p.unit==='박스'&&d.catalog.some(x=>x.id===p.id&&x.unit==='봉'))return {...p,unit:'봉'};\n";
   a.equal(src.split(line).length,2);
   const previous=src.replace('149,150,151,152];','149,150,151];').replace(" if(count<152)excluded.add('kr:68');\n",'');
   a.equal(crypto.createHash('sha256').update(previous).digest('hex'),'d12aa5b55a21ce5786b856829974f1e4aad819e5c50c3493d95258fb4ca4b39c');
   a.equal(crypto.createHash('sha256').update(previous.replace(line,'')).digest('hex'),scopePins[file]||hash);
  });
  continue;
 }
 if(v77Approved.has(file))continue; // These two files are intentionally changed by v77.
 test('v76 preserve unrelated production file '+file,()=>a.equal(crypto.createHash('sha256').update(read(file)).digest('hex'),scopePins[file]||hash));
}
test('v77 intentional production source changes retain approved scope',()=>{
 const js=read('redesign-preview/preview.js').toString();
 const bundle=read('redesign-preview/preview.bundle.js').toString();
 a.match(js,/moduleScroll\[departing\]=leavingY/);
 a.match(js,/当前账号无权查看历史归档/);
 a.match(js,/ResizeObserver\(syncBanner\)/);
 a.match(bundle,/\.banner|banner|loadArchives/);
});
for(const dir of ['ordering','redesign-preview'])test('desktop entry and safe-area contract '+dir,()=>{
 const html=read(dir+'/index.html').toString(),m=JSON.parse(read(dir+'/manifest.webmanifest'));
 a.match(html,/viewport-fit=cover/);a.doesNotMatch(html,/apple-mobile-web-app-status-bar-style/);
 a.equal(m.start_url,'./');a.equal(m.scope,'./');a.equal(m.display,'standalone');
 for(const icon of m.icons){const png=read(path.posix.join(dir,icon.src));const [w,h]=icon.sizes.split('x').map(Number);a.equal(png.readUInt32BE(16),w);a.equal(png.readUInt32BE(20),h);}
});
test('opening keeps the skip affordance and avoids a repeated title or feature slogans',()=>{
 const html=read('ordering/index.html').toString();
 const start=html.search(/<[^>]+\bid="ccx-welcome"/),end=html.indexOf('<script id="ccx-opening">');
 a.ok(start>=0&&end>start);
 const opening=html.slice(start,end).replace(/<[^>]+>/g,'');
 a.doesNotMatch(opening,/川川香|订货总控台|共同盘货|实时同步|welcome-title/);
 a.match(opening,/跳过/);
 a.doesNotMatch(html,/<link[^>]+(?:as="video"|href="\.\/intro\/)/);
});
test('full browser runner includes every available suite instead of a manually incomplete list',()=>{
 const runner=read('scripts/run-browser-regression.py').toString();a.match(runner,/glob\('\*\.browser\.cjs'\)/);
 const footer=read('tests/footer-relief.browser.cjs').toString();a.match(footer,/footer-report\.json/);
});
