// Helpers for turning a scanned barcode into a product.
//
// A product's barcode is its item code (`sku`). Later backends may also send
// `barcode` or a `barcodes` list; those are matched too, so nothing has to
// change here when they arrive.

// Scanners can add Enter, Tab or the GS1 group separator (char 29) around the
// code. Those, and any other control characters, are never part of a code.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/** The code as the shop typed it, without stray scanner characters. */
export function cleanBarcode(value) {
  return String(value ?? '')
    .replace(CONTROL_CHARS, '')
    .trim();
}

/** The form two codes are compared in: no case, no outer spaces. */
export function barcodeKey(value) {
  return cleanBarcode(value).toUpperCase();
}

/**
 * Every spelling a code can arrive in. A UPC-A code (12 digits) is the same
 * barcode as the EAN-13 code with a leading 0, and scanners and phones do not
 * agree on which one they report.
 */
export function barcodeVariants(value) {
  const key = barcodeKey(value);
  if (!key) return [];
  const variants = new Set([key]);
  if (/^\d{12}$/.test(key)) variants.add(`0${key}`);
  if (/^0\d{12}$/.test(key)) variants.add(key.slice(1));
  return [...variants];
}

/** Whether an all-digit EAN-8, UPC-A, EAN-13 or GTIN-14 has a valid check digit. */
export function hasValidCheckDigit(value) {
  const code = cleanBarcode(value);
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop();
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** All codes a product can be scanned by, in compare form. */
export function productBarcodeKeys(product = {}) {
  const raw = [product?.sku, product?.barcode, product?.itemCode];
  if (Array.isArray(product?.barcodes)) {
    product.barcodes.forEach((entry) => {
      raw.push(typeof entry === 'string' ? entry : entry?.code);
    });
  }
  return raw.map(barcodeKey).filter(Boolean);
}

/** Which unit one scan of this code adds, when a later backend tells us. */
export function barcodeUnitType(product = {}, code = '') {
  const variants = new Set(barcodeVariants(code));
  const entry = Array.isArray(product?.barcodes)
    ? product.barcodes.find((item) => item && typeof item === 'object' && variants.has(barcodeKey(item.code)))
    : null;
  return entry?.unitType === 'secondary' ? 'secondary' : 'primary';
}

/** Whether a product carries this code. */
export function productMatchesBarcode(product, code) {
  const variants = barcodeVariants(code);
  if (!variants.length) return false;
  const keys = productBarcodeKeys(product);
  return variants.some((variant) => keys.includes(variant));
}

/** The first product in a list that carries this code, or null. */
export function findProductByBarcode(products = [], code = '') {
  if (!Array.isArray(products) || !cleanBarcode(code)) return null;
  return products.find((product) => productMatchesBarcode(product, code)) || null;
}

/**
 * A quick index from code to product, for screens that hold a long product
 * list and get scanned many times in a row.
 */
export function buildBarcodeIndex(products = []) {
  const index = new Map();
  (Array.isArray(products) ? products : []).forEach((product) => {
    productBarcodeKeys(product).forEach((key) => {
      if (!index.has(key)) index.set(key, product);
    });
  });
  return index;
}

export function findInBarcodeIndex(index, code) {
  if (!index) return null;
  for (const variant of barcodeVariants(code)) {
    const product = index.get(variant);
    if (product) return product;
  }
  return null;
}

/** Codes too short to be a real barcode are treated as normal typing. */
export const MIN_BARCODE_LENGTH = 3;

export function looksLikeBarcode(value) {
  const code = cleanBarcode(value);
  return code.length >= MIN_BARCODE_LENGTH && !/\s{2,}/.test(code);
}
