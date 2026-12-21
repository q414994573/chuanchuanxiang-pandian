'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {client,Core,source}=require('./order-audit/fixture.cjs');
const {filterTrace}=require('../redesign-preview/trace-filter.cjs');
const {report}=require('../redesign-preview/stats-data.cjs');
const {filterRows}=require('../redesign-preview/stats-filters.cjs');
const Names=require('../redesign-preview/product-names.cjs');
const Search=require('../redesign-preview/search.cjs');
const aliases=new Map(require('../redesign-preview/aliases.json').items.map(row=>[row.id,row.aliases]));
const aliasesOf=p=>aliases.get(p.id)||[];
const outside=['芝麻酱','즈마장','탕용기(대)','탕용기(대)大汤碗','쌀국수','쌀국수米线'];
const mixed=['大葱芝麻酱','芝麻酱大葱','大葱、芝麻酱','大葱腐竹虾丸'];

for(const stage of ['draft','finalized'])test(stage+' search parses full names before filtering the current order',()=>{
 const {h}=client();
 h.ctx.testAliases=aliases;
 h.run('aliasById=testAliases;orderSearchOpen=true');
 // Keep a different scope in the unrelated local draft when viewing an order.
 if(stage==='draft')h.run("order=null;draft.scope=['kr']");
 else h.run("draft.scope=['cn'];order.snapshot=JSON.stringify({...JSON.parse(order.snapshot),scope:['kr']})");
 const before=h.run('JSON.stringify([draft,order])');
 const search=word=>{
  h.ctx.testQuery=word;
  return Array.from(h.run('query=testQuery;catalog().filter(matchesSearch).map(p=>p.id)'));
 };
 const hot=()=>Array.from(h.run('searchActivity.ranked(source.products.map(p=>p.id)).map(row=>row.id)'));
 for(const word of outside){
  assert.deepEqual(search(word),[],word);
  assert.match(h.run("screen='count';countRows()"),/不在本单范围/);
  assert.match(h.run("screen='order';recordOrderSearch();orderSearchRows()"),/不在本单范围/);
  assert.deepEqual(hot(),[]);
 }
 assert.deepEqual(search('不可能存在的商品名'),[]);
 assert.match(h.run('orderSearchRows()'),/没有匹配/);
 for(const word of mixed){
  assert.deepEqual(search(word),['kr:7'],word);
  h.run('recordOrderSearch()');
  assert.deepEqual(hot(),['kr:7']);
 }
 assert.ok(search('酱').length>1,'ordinary fragments still work');
 assert.equal(h.run('JSON.stringify([draft,order])'),before);
 assert.deepEqual(search('芝麻酱'),[]);
 if(stage==='draft')h.run("draft.scope.push('cn')");
 else h.run("order.snapshot=JSON.stringify({...JSON.parse(order.snapshot),scope:['kr','cn']})");
 assert.deepEqual(search('芝麻酱'),['cn:25']);
 assert.deepEqual(search('芝麻酱大葱'),['kr:7','cn:25']);
});

test('action history parses names using the snapshot including excluded categories',()=>{
 const d=Core.create(source,'2026-12-21','count-trace-search');
 d.scope=['kr'];
 const ids=query=>filterTrace(d,Core,{query,aliasesOf}).rows.map(row=>row.p.id);
 for(const word of outside)assert.deepEqual(ids(word),[],word);
 for(const word of mixed)assert.deepEqual(ids(word),['kr:7'],word);
});

test('online and statistics search find every maintained alias and supplemental name by product ID',()=>{
 const products=source.products,index=Search.createIndex(products,aliasesOf);
 const data=report([],products,'2026-12-21','2026-12-21');
 for(const [list,minimum] of [[aliasesOf,182],[Names.searchNames,84]]){
  const pairs=products.flatMap(p=>list(p).map(word=>[p,word]));
  assert.ok(pairs.length>=minimum);
  for(const [p,query] of pairs){
   assert.ok(index.find(query).has(p.id),'online '+p.id+' '+query);
   assert.ok(filterRows(data,null,{query},aliasesOf).some(({r})=>r.p.id===p.id),'statistics '+p.id+' '+query);
  }
 }
 const ids=cats=>filterRows(data,null,{query:'辣白菜',cats},aliasesOf).map(({r})=>r.p.id);
 assert.deepEqual(ids(['kr']),['kr:68']);
 assert.deepEqual(ids(['cn']),[]);
});
