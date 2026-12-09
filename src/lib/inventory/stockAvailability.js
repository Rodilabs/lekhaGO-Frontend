export const ALL_STOCK_EXPIRED_CODE = 'ALL_STOCK_EXPIRED';
export const INSUFFICIENT_SELLABLE_STOCK_CODE = 'INSUFFICIENT_SELLABLE_STOCK';
export const NEAR_EXPIRY_DAYS = 90;

export function todayYmd(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isExpiryDateExpired(expiryDate, asOf = todayYmd()) {
  const match = String(expiryDate || '').match(/^\d{4}-\d{2}-\d{2}/);
  if (!match) return false;
  return match[0] < asOf;
}

export function ymdPlusDays(ymd, days) {
  const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setDate(date.getDate() + Number(days));
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isExpiryDateNear(
  expiryDate,
  asOf = todayYmd(),
  days = NEAR_EXPIRY_DAYS,
) {
  const match = String(expiryDate || '').match(/^\d{4}-\d{2}-\d{2}/);
  if (!match) return false;
  const expiry = match[0];
  if (expiry < asOf) return false;
  const horizon = ymdPlusDays(asOf, days);
  return Boolean(horizon) && expiry <= horizon;
}

export function getTotalStockQuantity(product = {}) {
  return Number(
    product?.stockOnHand ??
      product?.openingStock ??
      product?.quantityOnHand ??
      0,
  );
}

export function getSellableQuantity(product = {}) {
  if (product?.sellableQuantity != null && product.sellableQuantity !== '') {
    const sellable = Number(product.sellableQuantity);
    return Number.isFinite(sellable) ? Math.max(0, sellable) : 0;
  }

  const total = getTotalStockQuantity(product);
  if (product?.expiredQuantity != null && product.expiredQuantity !== '') {
    return Math.max(0, total - Number(product.expiredQuantity || 0));
  }

  if (isExpiryDateExpired(product?.expiryDate) && Number(product?.batchCount || 0) <= 1) {
    return 0;
  }

  return Math.max(0, total);
}

export function isAllStockExpired(product = {}) {
  const total = getTotalStockQuantity(product);
  if (total <= 0) return false;
  if (product?.hasExpiredStock && getSellableQuantity(product) <= 0) return true;
  return getSellableQuantity(product) <= 0 && (
    Number(product?.expiredQuantity || 0) > 0 || isExpiryDateExpired(product?.expiryDate)
  );
}

export function toAvailableUnitQuantity(product = {}, unitType = 'primary', fallback = {}) {
  const source = product?.id ? product : fallback;
  const sellable = getSellableQuantity(source) || getSellableQuantity(fallback);
  const conversionRate = Number(source?.conversionRate || fallback?.conversionRate || 0);
  const secondaryUnit = source?.secondaryUnit || fallback?.secondaryUnit || '';

  if (unitType === 'secondary' && secondaryUnit && conversionRate > 0) {
    return sellable * conversionRate;
  }

  return sellable;
}

/**
 * A quantity in the line's unit, turned into the product's primary unit.
 * Without a usable conversion rate the quantity is already primary.
 */
export function toPrimaryQuantity(quantity, unitType = 'primary', conversionRate = 0) {
  const qty = Number(quantity || 0);
  const rate = Number(conversionRate || 0);
  if (!Number.isFinite(qty)) return 0;
  if (unitType === 'secondary' && rate > 0) return qty / rate;
  return qty;
}

/**
 * How much of a product the other bill lines already use, in primary units.
 * One product can sit on a bill more than once (for example 1 Box and
 * 3 Pieces), so every line of that product counts against the same stock.
 * `skip(line, index)` leaves out the line being changed.
 */
export function getUsedPrimaryQuantity(lines = [], productId, conversionRate = 0, skip = null) {
  return (lines || []).reduce((sum, line, index) => {
    if (!line || String(line.productId) !== String(productId)) return sum;
    if (typeof skip === 'function' && skip(line, index)) return sum;
    const rate = Number(line.conversionRate || conversionRate || 0);
    return sum + toPrimaryQuantity(line.quantity, line.unitType || 'primary', rate);
  }, 0);
}

/**
 * Stock still free for one line, in that line's unit, after the other lines
 * of the same product have taken their share.
 */
export function getRemainingUnitQuantity(product, lines = [], { unitType = 'primary', skip = null, fallback = {} } = {}) {
  const source = product?.id ? product : fallback;
  const rate = Number(source?.conversionRate || fallback?.conversionRate || 0);
  const productId = source?.id ?? fallback?.productId;
  const availablePrimary = toAvailableUnitQuantity(product, 'primary', fallback);
  const usedPrimary = getUsedPrimaryQuantity(lines, productId, rate, skip);
  const remainingPrimary = Math.max(0, availablePrimary - usedPrimary);
  const secondaryUnit = source?.secondaryUnit || fallback?.secondaryUnit || '';
  if (unitType === 'secondary' && secondaryUnit && rate > 0) {
    return remainingPrimary * rate;
  }
  return remainingPrimary;
}

/**
 * Lines whose product, counted over all its lines, needs more than the stock
 * on hand. Small float slack keeps 1/3-style conversions from failing.
 */
export function findOverStockedLines(lines = [], getProduct) {
  const usedByProduct = new Map();
  (lines || []).forEach((line) => {
    if (!line?.productId) return;
    const key = String(line.productId);
    const product = getProduct(line.productId) || null;
    const rate = Number(line.conversionRate || product?.conversionRate || 0);
    const entry = usedByProduct.get(key) || { used: 0, product, line };
    entry.used += toPrimaryQuantity(line.quantity, line.unitType || 'primary', rate);
    usedByProduct.set(key, entry);
  });

  const over = [];
  usedByProduct.forEach(({ used, product, line }) => {
    const available = toAvailableUnitQuantity(product, 'primary', product || line);
    if (used > available + 1e-6) over.push(line);
  });
  return over;
}

export function getStockAvailabilityMessage(error, t, productName = '') {
  const payload = error?.payload || {};
  const code = payload.code || error?.code;
  const name = productName || payload.productName || '';
  const message = String(error?.message || payload.message || '');

  if (code === ALL_STOCK_EXPIRED_CODE || /all stock is expired/i.test(message)) {
    return name
      ? (t('sales.allStockExpiredNamed', { name }) || `All stock of ${name} is expired`)
      : (t('sales.allStockExpired') || 'All stock is expired');
  }

  if (code === INSUFFICIENT_SELLABLE_STOCK_CODE || /insufficient sellable stock/i.test(message)) {
    return name
      ? (t('sales.insufficientSellableStockNamed', { name }) || `Not enough sellable stock for ${name}`)
      : (t('sales.insufficientSellableStock') || 'Not enough sellable stock. Some lots are expired.');
  }

  return message || t('sales.insufficientStock');
}
