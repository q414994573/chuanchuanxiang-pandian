'use strict';
const ProductNames = require('./product-names.cjs');

const NUM = /^\d+(?:\.\d{1,3})?$/;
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

function isNumericQty(text) {
  const s = String(text ?? '').trim();
  if (!NUM.test(s)) return false;
  const n = Number(s);
  return n > 0 && n <= 1000000;
}

function showsOnOrder(text) {
  const s = String(text ?? '').trim();
  if (!s) return false;
  if (NUM.test(s)) return Number(s) > 0;
  return true;
}

function numericFragment(text) {
  return /^\d*\.?\d*$/.test(String(text ?? ''));
}

function advance(catalog, index) {
  const cur = catalog[index];
  const next = catalog[index + 1];
  const cat = cur ? catOf(cur) : null;
  if (!cur || !next || catOf(next) !== cat) {
    const at = CATS.findIndex(([id]) => id === cat);
    const nextCat = at >= 0 ? CATS[at + 1]?.[0] || null : null;
    return {stay: true, cat, nextCat};
  }
  return {stay: false, index: index + 1, cat, nextCat: null};
}

function endLabel(cat) {
  const name = NAMES[cat] || '这一类';
  const at = CATS.findIndex(([id]) => id === cat);
  const next = at >= 0 ? CATS[at + 1] : null;
  if (next) return `${name}盘完了 · 去${next[2]}`;
  return `${name}盘完了 · 看今日订单`;
}

function textOrderIds(draft, numberFn) {
  if (!draft) return [];
  return draft.catalog.filter(p => {
    const r = draft.items[p.id];
    return r && r.decision === 'order' && String(r.quantity || '').trim() && numberFn(r.quantity) === null;
  }).map(p => p.id);
}

function parkTextStocks(draft, core) {
  draft.stockText = draft.stockText && typeof draft.stockText === 'object' ? draft.stockText : {};
  for (const p of draft.catalog) {
    const s = draft.items[p.id].stock;
    if (s && core.number(s) === null) {
      draft.stockText[p.id] = s;
      core.edit(draft, p.id, 'stock', '');
    } else if (draft.stockText[p.id]) delete draft.stockText[p.id];
  }
}

function largeName(p) {
  return ProductNames.large(p);
}

function smallName(p) {
  return ProductNames.small(p);
}

function sheetRows(products) {
  const rows = [];
  for (const [cat] of CATS) {
    for (const p of products) {
      if (catOf(p) !== cat) continue;
      rows.push({
        n: rows.length + 1,
        block: NAMES[cat],
        large: largeName(p),
        small: smallName(p),
        unit: p.unit == null ? '' : String(p.unit)
      });
    }
  }
  return rows;
}

// Reuse the original count-workflow progress rule in every view. Quantities,
// inventory status and finalization are separate facts, not substitutes for seen.
function progressSeen(record, id) {
  if(record?.scope){const r=record.items?.[id];return !!r&&!record.deferred?.[id]&&(r.decision==="skip"||r.decision==="order"&&isNumericQty(r.quantity)&&!!r.unit);}
  return !!(record && record.seen && record.seen[id] && !record.deferred?.[id]);
}

function progressDotHtml(id, done, esc) {
  const e = esc || (s => String(s ?? ''));
  return `<i class="dot" data-progress-id="${e(id)}" data-progress="${done ? 'seen' : 'unseen'}" role="img" aria-label="${done ? '已盘' : '未盘'}"></i>`;
}

function progressNameHtml(p, done, esc) {
  const e = esc || (s => String(s ?? ''));
  return `<b>${progressDotHtml(p?.id, done, e)}${e(largeName(p))}</b>`;
}

function countTitleHtml(p, esc, done = false) {
  const e = esc || (s => String(s ?? ''));
  const small = smallName(p);
  const name = progressNameHtml(p, done, e);
  if (p?.hideUnit) return `${name}${small ? `<small>${e(small)}</small>` : ''}`;
  const unit = p && p.unit ? String(p.unit) : '单位未定';
  return `${name}<small>${small ? e(small) + ' · ' : ''}${e(unit)}</small>`;
}

function boldName(p, esc) {
  const e = esc || (s => String(s ?? ''));
  return `<b>${e(largeName(p))}</b>`;
}

function stripe(index) {
  return index % 2 ? 'band' : '';
}

function countFields(product) {
  return product && product.hasStock ? ['stock', 'qty'] : ['qty'];
}

function indexById(catalog, id) {
  if (!catalog || id == null || id === '') return -1;
  return catalog.findIndex(p => p && p.id === id);
}

function visibleCountIndexes(catalog, cat, matches, activeIndex) {
  const out = [];
  (catalog || []).forEach((p, i) => {
    if (!p || (cat != null && catOf(p) !== cat)) return;
    if (i !== activeIndex && !(typeof matches === 'function' && matches(p))) return;
    out.push(i);
  });
  return out;
}

const SEARCH_CATS = CATS.map(([id]) => id);

function searchHitCounts(catalog, matches) {
  const counts = Object.fromEntries(SEARCH_CATS.map(id => [id, 0]));
  (catalog || []).forEach(p => {
    const cat = catOf(p);
    if (!p || counts[cat] == null || typeof matches !== 'function' || !matches(p)) return;
    counts[cat]++;
  });
  return counts;
}

function searchCatChoice(counts, current) {
  const here = counts && counts[current] || 0;
  if (here > 0) return current;
  let best = current;
  let bestN = 0;
  for (const cat of SEARCH_CATS) {
    const n = counts && counts[cat] || 0;
    if (n > bestN) {
      best = cat;
      bestN = n;
    }
  }
  return bestN > 0 ? best : current;
}

module.exports = {
  isNumericQty, showsOnOrder, numericFragment, advance, endLabel, textOrderIds, parkTextStocks, NAMES, CATS, catOf,
  largeName, smallName, sheetRows, countTitleHtml, boldName, stripe, countFields, indexById, visibleCountIndexes,
  searchHitCounts, searchCatChoice, progressSeen, progressDotHtml, progressNameHtml
};
