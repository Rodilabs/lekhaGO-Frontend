// Helpers for showing an item with variants as one product: its stock
// summary, price range and the option filters on its page.

// Same line the backend draws: 1 to 5 in stock is "low", 0 or less is "out".
export const LOW_STOCK_MAX = 5;

const toNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

/** 'out' | 'low' | 'ok' for a stock count. */
export function stockStatus(quantity) {
  const qty = toNumber(quantity);
  if (qty <= 0) return 'out';
  if (qty <= LOW_STOCK_MAX) return 'low';
  return 'ok';
}

/** The variants of a group detail response, in a stable order. */
export function readVariants(detail) {
  const list = Array.isArray(detail?.variants) ? detail.variants : [];
  return list.filter((variant) => variant && variant.id);
}

/** Lowest and highest of a price field across variants, or null when none is set. */
export function priceRange(variants = [], field = 'salePrice') {
  const prices = variants
    .map((variant) => variant?.[field])
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map(Number)
    .filter((value) => Number.isFinite(value));
  if (!prices.length) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

/**
 * Totals for the header of a group: stock on hand that can be sold, what the
 * online store can sell, and how many variants are low or out.
 */
export function summarizeVariants(variants = []) {
  let total = 0;
  let online = 0;
  let onlineKnown = false;
  let out = 0;
  let low = 0;
  for (const variant of variants) {
    const qty = toNumber(variant?.sellableStock);
    total += qty;
    if (variant?.onlineAvailable !== null && variant?.onlineAvailable !== undefined) {
      onlineKnown = true;
      online += toNumber(variant.onlineAvailable);
    }
    const status = stockStatus(qty);
    if (status === 'out') out += 1;
    else if (status === 'low') low += 1;
  }
  return {
    count: variants.length,
    total,
    online: onlineKnown ? online : null,
    out,
    low,
    price: priceRange(variants, 'salePrice'),
  };
}

/**
 * The options used across variants, in the order they first appear:
 * [{ name: 'Colour', values: ['Red', 'Blue'] }, ...]. Option names are matched
 * without caring about case, and the first spelling seen is kept.
 */
export function optionFacets(variants = []) {
  const facets = [];
  const byKey = new Map();
  for (const variant of variants) {
    const options = variant?.variantOptions;
    if (!options || typeof options !== 'object') continue;
    for (const [rawName, rawValue] of Object.entries(options)) {
      const name = String(rawName || '').trim();
      const value = String(rawValue ?? '').trim();
      if (!name || !value) continue;
      const key = name.toLowerCase();
      let facet = byKey.get(key);
      if (!facet) {
        facet = { name, values: [], seen: new Set() };
        byKey.set(key, facet);
        facets.push(facet);
      }
      const valueKey = value.toLowerCase();
      if (!facet.seen.has(valueKey)) {
        facet.seen.add(valueKey);
        facet.values.push(value);
      }
    }
  }
  return facets.map(({ name, values }) => ({ name, values }));
}

const optionValue = (variant, name) => {
  const options = variant?.variantOptions || {};
  const key = Object.keys(options).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key === undefined ? '' : String(options[key] ?? '').trim().toLowerCase();
};

/**
 * Variants that match the picked option values. Within one option any picked
 * value matches (Red or Blue); across options all must match (Red and L).
 * `picked` is { optionName: [values] }; empty lists are ignored.
 */
export function filterVariants(variants = [], picked = {}) {
  const active = Object.entries(picked || {}).filter(([, values]) => Array.isArray(values) && values.length);
  if (!active.length) return variants;
  return variants.filter((variant) => active.every(([name, values]) => {
    const value = optionValue(variant, name);
    return values.some((entry) => String(entry).trim().toLowerCase() === value);
  }));
}

/** Turns one option value on or off in a `picked` map, returning a new map. */
export function togglePicked(picked = {}, name, value) {
  const current = Array.isArray(picked[name]) ? picked[name] : [];
  const has = current.includes(value);
  const next = has ? current.filter((entry) => entry !== value) : [...current, value];
  const result = { ...picked, [name]: next };
  if (!next.length) delete result[name];
  return result;
}
