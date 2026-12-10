const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const publicFiles=fs.readdirSync(root).filter(f=>/^catalog-.*\.json$/.test(f)).concat('current-order.json');
const archiveDir=path.join(root,'order-archives');
for(const file of fs.readdirSync(archiveDir).filter(f=>f!=='index.json'))publicFiles.push('order-archives/'+file);
function check(products){
  assert.ok(products.length>0);
  for(const product of products){
    assert.ok(product.id && product.name);
    assert.ok(product.stock==null && product.order==null,product.id);
  }
}
for(const file of publicFiles)test('metadata only in public '+file,()=>check(JSON.parse(fs.readFileSync(path.join(root,file))).products));
for(const dir of ['archive','backups']){
  for(const file of fs.readdirSync(path.join(root,dir),{recursive:true}).filter(f=>f.endsWith('.html.txt'))){
    test('historical page has no embedded business quantities '+file,()=>{
      const text=fs.readFileSync(path.join(root,dir,file),'utf8');
      const data=text.match(/<script id="embedded-data" type="application\/json">([\s\S]*?)<\/script>/);
      if(data)check(JSON.parse(data[1]).products);
      else assert.match(text,/已移入私有归档/);
    });
  }
}
test('old signed-in drafts still validate against the metadata-only catalogue',()=>{
  const core=require('../count-core'),catalogue=require('../current-order.json');
  const legacy=structuredClone(catalogue);
  legacy.products.forEach((p,i)=>{p.stock=i%3;p.order=i%5;});
  const draft=core.create(legacy,'2026-02-01','count-fixture');
  const saved=JSON.stringify(draft);
  assert.ok(core.validate(draft,catalogue));
  assert.equal(JSON.stringify(draft),saved);
});
test('both legacy history panels render authenticated data and clear it for signed-out views',()=>{
  const {h}=require('./order-audit/fixture.cjs').client();
  h.run("source.date='2026-10-18';archives=[{date:source.date,products:[{name:'Fixture apple',order:17,unit:'箱'}]}]");
  for(const pane of ['archive','history']){
    h.ctx.panel=pane;
    h.run("morePane=panel;member={role:'editor'}");
    assert.match(h.run('morePaneHtml()'),/17箱/);
    h.run('member=null');
    assert.doesNotMatch(h.run('morePaneHtml()'),/17箱/);
    assert.match(h.run('morePaneHtml()'),/登录/);
  }
});

test('private baseline restores the quantity warning on a new draft without changing its snapshot',()=>{
  const {h}=require('./order-audit/fixture.cjs').client();
  const snapshot=h.run('order.snapshot');
  h.run("order.quantities['kr:7']=12000;archiveAmounts=null");
  assert.equal(h.run("warnings().some(p=>p.id==='kr:7')"),false);
  h.run("archiveAmounts={'kr:7':[null,120]}");
  assert.ok(h.run("warnings().some(p=>p.id==='kr:7')"));
  assert.equal(h.run("referenceQuantity({id:'kr:7',referenceOrder:6})"),6);
  assert.equal(h.run('order.snapshot'),snapshot);
  h.run('member=null');
  assert.equal(h.run("warnings().some(p=>p.id==='kr:7')"),false);
});
