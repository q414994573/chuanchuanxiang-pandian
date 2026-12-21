'use strict';

// Run separately after the full regression: node tests/supplier-copies.audit.cjs
// Derive expected supplier slips directly from catalog rows and the store's
// supplier assignments, without calling the application's grouping or formatter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('../count-core.js');
const Cloud = require('../cloud/core.cjs');
const current = require('../current-order.json');

const fixture = fs.readFileSync(require.resolve('./redesign-interactions.test.cjs'), 'utf8');
const harnessBody = fixture.slice(fixture.indexOf('function harness('), fixture.indexOf("test('production mode"));
const harness = Function('require', 'Core', 'source',
  "const fs = require('node:fs'), vm = require('node:vm');" + harnessBody + ';return harness;'
)(require, Core, current);

const catalogs = ['catalog-legacy.json', 'catalog-v137.json', 'catalog-v138.json',
  'catalog-v142.json', 'catalog-v144.json', 'catalog-v146.json','catalog-v147.json','catalog-v149.json','catalog-v150.json','catalog-v151.json', 'current-order.json'];
const drinkIds = new Set(['other:18', 'other:19', 'other:20', 'other:21', 'other:22']);
const quantities = ['0.001', '0.125', '1', '2.5', '42', '999999.999', '1000000'];
const patterns = [
  {name: 'empty', include: () => false},
  {name: 'all', include: () => true},
  {name: 'even', include: (_, index) => index % 2 === 0},
  {name: 'odd', include: (_, index) => index % 2 === 1},
  {name: 'ends-and-drinks', include: (p, index, last) => index === 0 || index === last || drinkIds.has(p.id)}
];

async function checkOrder(source, role, patternIndex, totals) {
  const pattern = patterns[patternIndex];
  const id = 'count-audit-' + source.products.length + '-' + pattern.name + '-' + role;
  const draft = Core.create(source, '2026-11-29', id);
  const expected = {kr: [], cn: [], other: [], drinks: []};

  for (const [index, product] of source.products.entries()) {
    const supplier = drinkIds.has(product.id) ? 'drinks' : product.cat;
    const quantity = quantities[(index + patternIndex) % quantities.length];
    let unit = product.unit;
    if (product.id === 'cn:45') unit = patternIndex % 2 ? '봉' : '박스';
    if (product.id === 'other:11') unit = patternIndex % 2 ? '세트' : '몸통만';
    if (!product.unit) Core.edit(draft, product.id, 'unit', unit);

    if (pattern.include(product, index, source.products.length - 1)) {
      Core.edit(draft, product.id, 'quantity', quantity);
      if (product.hasStock) Core.edit(draft, product.id, 'stock', '0');
      Core.finish(draft, product.id);
      const name = product.id === 'kr:59' ? '고추장(1kg)' : product.name;
      expected[supplier].push(name + ' ' + quantity + unit);
    } else {
      Core.finish(draft, product.id, true);
    }
  }
  draft.status = 'reviewed';
  draft.reviewedAt = new Date().toISOString();
  const payload = Cloud.submission(draft, Core, current);
  const h = harness(true);
  const clipboard = [];
  h.ctx.navigator = {onLine: true, clipboard: {writeText: async text => clipboard.push(text)}};
  h.ctx.testOrder = {...payload, id, orderStage: 'finalized', revision: 11, mutationId: 'round-final'};
  h.ctx.testRole = role;
  h.run(`member = {role: testRole};
    peerEnabled = true;
    peerViewing = true;
    peerLatest = {orderId: testOrder.id, stage: 'finalized', mutationId: 'round-final', revision: 33};
    acceptOrder(testOrder);
    query = 'no matching item';
    yellowOnly = true;`);
  const before = h.run('JSON.stringify(order)');

  for (const category of ['drinks', 'cn', 'other', 'kr']) {
    const expectedText = '11/29 천천향 주문\n' + (expected[category].join('\n') || '这次不订');
    h.ctx.auditCategory = category;
    const writes = clipboard.length;
    if (patternIndex % 2 === 0) {
      h.run('supplierPreview(auditCategory)');
      await h.run('deliverPrepared(false)');
    } else {
      await h.run('supplierExport(auditCategory)');
    }
    assert.equal(clipboard.length, writes + 1, id + ' / ' + category + ' write count');
    assert.equal(clipboard.at(-1), expectedText, id + ' / ' + category + ' contents');
    totals.copies++;
    totals.positiveLines += expected[category].length;
    if (expected[category].length === 0) totals.emptyCategories++;
  }
  assert.equal(h.run('JSON.stringify(order)'), before, id + ' changed after copy');
  totals.orders++;
}

async function main() {
  const totals = {orders: 0, copies: 0, positiveLines: 0, emptyCategories: 0, versions: []};
  for (const filename of catalogs) {
    const source = JSON.parse(fs.readFileSync(path.join(__dirname, '..', filename), 'utf8'));
    totals.versions.push(source.products.length);
    for (const index of patterns.keys()) {
      for (const role of ['owner', 'editor']) await checkOrder(source, role, index, totals);
    }
  }
  console.log(JSON.stringify({...totals, mismatches: 0}));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
