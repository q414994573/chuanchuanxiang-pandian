// Run from any directory: node tests/order-audit/v100-independent.cjs [case-id]
// No network, credentials, browser session or database is used.
'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const Core = require(path.join(root, 'count-core.js'));
const Shared = require(path.join(root, 'redesign-preview/shared-draft.cjs'));
const Auto = require(path.join(root, 'redesign-preview/order-autosave.cjs'));
const Flow = require(path.join(root, 'redesign-preview/count-flow.cjs'));
const catalog = require(path.join(root, 'current-order.json')).products;
const selected = process.argv[2];
const counters = {};
let failures = 0;
function check(group, coordinates, fn) {
  const id = [group, ...coordinates].join('/');
  if (selected && selected !== id) return;
  counters[group] = (counters[group] || 0) + 1;
  try { fn(); } catch (error) {
    if (++failures <= 12) console.error(id, error.message);
  }
}
const clone = structuredClone;
const orders = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const drinks = catalog.filter(p => ['other:18','other:19'].includes(p.id));
assert.equal(drinks.length, 2);
const base = Core.create({products: drinks}, '2026-12-09', 'count-local-test');
base.scope = ['drinks'];
base.seen = {};
base.deferred = {};
// A gesture is either no edit, hold, skip, or one of three positive quantities.
const gestures = ['none','hold','skip','0.001','1.05','12'];
function apply(draft, id, gesture) {
  if (gesture === 'none') return;
  const row = draft.items[id];
  const positive = !['hold','skip'].includes(gesture);
  row.quantity = positive ? gesture : '';
  row.decision = positive ? 'order' : gesture === 'hold' ? 'pending' : 'skip';
  draft.seen[id] = gesture !== 'hold';
  if (gesture === 'hold') draft.deferred[id] = true;
}
function readDecision(draft, id) {
  const row = draft.items[id];
  if (draft.deferred[id]) {
    assert.equal(row.quantity, ''); assert.ok(!draft.seen[id]); return 'hold';
  }
  if (row.decision === 'pending') {
    assert.ok(!draft.seen[id]); assert.equal(row.quantity, ''); return 'none';
  }
  assert.equal(draft.seen[id], true);
  if (row.decision === 'skip') { assert.equal(row.quantity, ''); return 'skip'; }
  assert.equal(row.decision, 'order'); return row.quantity;
}
// Each employee starts from the same original, including after a rejected delivery.
// The oracle remembers the first accepted non-empty intent per product.
for (const a of gestures) for (const b of gestures) for (const c of gestures) {
  for (const split of [false,true]) for (const sequence of orders) {
    const actions = [a,b,c];
    check('relay',[...actions,Number(split),sequence.join('')],()=>{
      let shared = clone(base);
      const ledger = {};
      for (const who of sequence) {
        const id = drinks[split && who === 1 ? 1 : 0].id;
        const intent = actions[who];
        const local = clone(base); apply(local,id,intent);
        const before = clone(shared);
        const deliver = () => Shared.merge(base,local,shared);
        if (intent !== 'none' && ledger[id] && ledger[id] !== intent) {
          assert.throws(deliver,e=>e.code === 'shared/conflict' && e.fields.some(f=>f.startsWith(id+':')));
          assert.deepEqual(shared,before);
        } else {
          shared = deliver();
          if (intent !== 'none') ledger[id] = intent;
        }
        for (const p of drinks) assert.equal(readDecision(shared,p.id),ledger[p.id] || 'none');
      }
    });
  }
}
const keys = ['kr:8','cn:9','other:20'];
const amounts = ['','0.001','1.05','9'];
for (const a of amounts) for (const b of amounts) for (const c of amounts) {
  const values = [a,b,c];
  for (const remoteMode of ['reordered','one-changed','unit-changed'])
  for (const history of ['same','new-revision','new-snapshot'])
  for (const locked of [false,true]) for (const typing of [false,true]) {
    check('reopen',[...values.map(x=>x||'blank'),remoteMode,history,+locked,+typing],()=>{
      const draft = {id:'test-slip',revision:4,snapshot:'base',orderStage:'pending',
        quantities:Object.fromEntries(keys.map((id,i)=>[id,values[i]])),
        units:Object.fromEntries(keys.map(id=>[id,'봉'])),stockEdits:{},stockUnits:{}};
      const local = clone(draft);
      const remote = clone(draft);
      remote.quantities = Object.fromEntries(Object.entries(remote.quantities).reverse());
      if (remoteMode === 'one-changed') remote.quantities[keys[1]] = '17';
      if (remoteMode === 'unit-changed') remote.units[keys[2]] = '박스';
      if (history === 'new-revision') remote.revision++;
      if (history === 'new-snapshot') remote.snapshot = 'replacement';
      if (locked) remote.orderStage = 'finalized';
      const editor = typing ? {id:keys[0],field:'qty',raw:'1.'} : null;
      const persisted = JSON.parse(JSON.stringify(Auto.record(draft,local,editor)));
      const expected = remoteMode === 'reordered' && !typing ? 'saved'
        : locked || history !== 'same' ? 'conflict' : 'restore';
      assert.equal(Auto.choice(persisted,remote),expected);
      assert.deepEqual(persisted.editor,editor);
    });
  }
}
const categories = ['kr','cn','other','drinks'];
const regular = categories.slice(0,3).map(cat=>catalog.find(p=>p.cat===cat && !['other:18','other:19','other:20','other:21','other:22'].includes(p.id)));
const rows = [...regular,...drinks];
const owner = new Map(rows.map((p,i)=>[p.id,categories[Math.min(i,3)]]));
for (const reversed of [false,true]) for (let mask=0;mask<32;mask++)
for (let active=-1;active<5;active++) for (const cat of [null,...categories]) {
  check('visibility',[+reversed,mask,active,cat||'all'],()=>{
    const view = reversed ? [...rows].reverse() : rows;
    const hits = new Set(rows.filter((_,i)=>mask & (1<<i)).map(p=>p.id));
    const isHit = p => hits.has(p.id);
    const kept = Flow.visibleCountIndexes(view,cat,isHit,active);
    const expected = view.filter((p,i)=>(cat===null || owner.get(p.id)===cat) && (isHit(p)||i===active));
    assert.deepEqual(kept.map(i=>view[i].id),expected.map(p=>p.id));
    const counts = Flow.searchHitCounts(view,isHit);
    for (const name of categories) assert.equal(counts[name],[...hits].filter(id=>owner.get(id)===name).length);
  });
}
if (!selected) assert.deepEqual(counters,{relay:2592,reopen:2304,visibility:1920});
if (!Object.keys(counters).length) throw Error('Unknown case ID');
console.log(JSON.stringify({cases:counters,total:Object.values(counters).reduce((a,b)=>a+b,0),failures}));
if (failures) process.exitCode=1;
