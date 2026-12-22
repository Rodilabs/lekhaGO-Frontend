/**
 * Guards against price typos in the item form, like Rs 2,000 typed for a
 * Rs 2,00,000 laptop. Staff prices are in rupees; nothing here changes what
 * is saved, it only shows the amount and finds prices worth a second look.
 */

const toAmount = (value) => {
  if (value === null || value === undefined) return null;
  const raw = String(value).replace(/,/g, '').trim();
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
};

/**
 * "Rs 2,00,000" or "Rs 1,250.50" with Nepali (lakh) grouping. Empty or
 * unreadable input gives ''. Pass `paisa: true` for a box that holds paisa.
 */
export function formatRupees(value, { paisa = false } = {}) {
  let amount = toAmount(value);
  if (amount === null) return '';
  if (paisa) amount /= 100;
  const whole = Number.isInteger(Math.round(amount * 100) / 100);
  const text = Math.abs(amount).toLocaleString('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${amount < 0 ? '-' : ''}Rs\u00a0${text}`;
}

/** A new price below this share of the old one gets a warning. */
export const PRICE_DROP_SHARE = 0.1;

/**
 * Prices worth a second look before saving. Each check is
 * { field, label, before, after, compareAt?, price? }:
 * - `before`/`after` for a price that may have dropped by mistake;
 * - `compareAt`/`price` for a was-price that must be above the price.
 * Returns the problems: { kind: 'drop' | 'compareAt', field, label, before, after }.
 */
export function findPriceProblems({ drops = [], compareAt = [] } = {}) {
  const problems = [];
  for (const check of drops) {
    const before = toAmount(check.before);
    const after = toAmount(check.after);
    if (before === null || before <= 0 || after === null) continue;
    if (after < before * PRICE_DROP_SHARE) {
      problems.push({ kind: 'drop', field: check.field, label: check.label || '', before, after });
    }
  }
  for (const check of compareAt) {
    const was = toAmount(check.compareAt);
    const price = toAmount(check.price);
    if (was === null || was <= 0 || price === null) continue;
    if (was <= price) {
      problems.push({ kind: 'compareAt', field: check.field, label: check.label || '', before: was, after: price });
    }
  }
  return problems;
}

const filled = (value) => String(value ?? '').trim() !== '';
const rowLabel = (row) => (Array.isArray(row?.values) ? row.values : [])
  .map((value) => String(value ?? '').trim())
  .filter(Boolean)
  .join(' / ');

/**
 * The price problems in the item form, compared with the values it loaded.
 * - `loaded` / `onlineLoaded`: the form and online fields as loaded, or null
 *   for a new item (then only the was-price check runs).
 * - `label`: the item name, or the variant's "Black / 256GB".
 * - `variantRows`: new variant rows of a group (no previous price).
 */
export function itemFormPriceProblems({
  form = {},
  online = null,
  loaded = null,
  onlineLoaded = null,
  label = '',
  isGroup = false,
  variantRows = [],
  checkPurchasePrice = false,
} = {}) {
  const drops = [];
  const compareAt = [];
  if (!isGroup && loaded) {
    const fields = ['salePrice', 'secondarySalePrice', 'mrpPrice'];
    if (checkPurchasePrice) fields.splice(1, 0, 'purchasePrice');
    for (const field of fields) {
      drops.push({ field, label, before: loaded[field], after: form[field] });
    }
  }
  if (online) {
    if (onlineLoaded) {
      // An empty online price means "use the sale price", so only typed ones count.
      for (const field of ['onlinePrice', 'compareAtPrice']) {
        if (filled(online[field])) drops.push({ field, label, before: onlineLoaded[field], after: online[field] });
      }
    }
    if (filled(online.compareAtPrice)) {
      if (filled(online.onlinePrice)) {
        compareAt.push({ field: 'compareAtPrice', label, compareAt: online.compareAtPrice, price: online.onlinePrice });
      } else if (!isGroup) {
        compareAt.push({ field: 'compareAtPrice', label, compareAt: online.compareAtPrice, price: form.salePrice });
      } else {
        for (const row of variantRows) {
          if (!filled(row?.salePrice)) continue;
          compareAt.push({ field: 'compareAtPrice', label: rowLabel(row) || label, compareAt: online.compareAtPrice, price: row.salePrice });
        }
      }
    }
  }
  return findPriceProblems({ drops, compareAt });
}
