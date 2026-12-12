'use strict';
const CATS = [
  ['kr', '韩国', '韩国食品'],
  ['cn', '中国', '中国食品'],
  ['other', '其他', '其他商品'],
  ['drinks', '饮料', '饮料']
];
const NAMES = Object.fromEntries(CATS.map(([id, , name]) => [id, name]));
// Supplier grouping is a view over stable product IDs. Keep the original catalog
// intact so saved drafts, finalized snapshots and history still validate.
const DRINK_IDS = new Set(['other:18', 'other:19', 'other:20', 'other:21', 'other:22']);
function catOf(product) {
  return DRINK_IDS.has(product?.id) ? 'drinks' : product?.cat;
}

module.exports = { CATS, NAMES, catOf };
