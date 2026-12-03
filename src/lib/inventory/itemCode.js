// Short item codes for new inventory items.
//
// The old code counted ITEM-001, ITEM-002 from whatever products were on the
// current page. A shop with that code already saved — on another page, or
// added by someone else — could not create the item. A random code from a
// large set does not collide, and the save still checks the server.

import { barcodeKey } from './barcode.js';

// No 0/O, 1/I or L, so a code read off a label is hard to mistype.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ITEM_CODE_LENGTH = 6;

function nextUnit(random) {
  if (typeof random === 'function') return random();
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

/** One new code, e.g. K7NP3A. `random` returns 0–1 and is for tests. */
export function randomItemCode(random) {
  let code = '';
  for (let i = 0; i < ITEM_CODE_LENGTH; i += 1) {
    const unit = nextUnit(random);
    const index = Math.min(ALPHABET.length - 1, Math.floor(unit * ALPHABET.length));
    code += ALPHABET[index];
  }
  return code;
}

/** A code that is not in `taken` (item codes already on the list). */
export function generateUniqueItemCode(taken = [], random) {
  const blocked = new Set((Array.isArray(taken) ? taken : []).map(barcodeKey).filter(Boolean));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const code = randomItemCode(random);
    if (!blocked.has(code)) return code;
  }
  return `${randomItemCode(random)}${randomItemCode(random).slice(0, 2)}`;
}

/**
 * The code to save for a new item.
 * A code the person typed is left as-is when it is free, and reported as a
 * conflict when it is not. A code we suggested is replaced until one is free.
 * `isTaken` may return a product (truthy) or null. It may also throw.
 */
export async function resolveNewItemCode(code, { taken = [], isTaken, suggested = false } = {}) {
  const blocked = new Set((Array.isArray(taken) ? taken : []).map(barcodeKey).filter(Boolean));
  const original = String(code || '').trim();
  let current = original || generateUniqueItemCode([...blocked]);
  const mayReplace = suggested || !original;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const key = barcodeKey(current);
    let owner = null;
    if (blocked.has(key)) owner = { name: '' };
    else if (typeof isTaken === 'function') owner = await isTaken(current);
    if (!owner) return { code: current, replaced: current !== original };
    if (!mayReplace) {
      return { code: current, conflict: true, ownerName: owner?.name || '' };
    }
    if (key) blocked.add(key);
    current = generateUniqueItemCode([...blocked]);
  }
  return { code: current, replaced: true };
}

/** Whether a failed save is "this item code is already used". */
export function isDuplicateItemCodeError(error) {
  const status = Number(error?.status);
  if (status !== 400 && status !== 409 && status !== 422) return false;
  const payload = error?.payload && typeof error.payload === 'object' ? error.payload : {};
  const errors = payload.errors;
  const text = [
    error?.message,
    payload.message,
    payload.error,
    payload.errorCode,
    typeof errors === 'string' ? errors : JSON.stringify(errors || ''),
  ].join(' ').toLowerCase();
  const duplicate = /already|duplicate|exists|taken|unique|conflict/.test(text);
  if (!duplicate) return false;
  if (status === 409) return true;
  return /sku|code|barcode|item/.test(text);
}

/**
 * Why POST /api/products/codes/next was refused, or null when it was not a 403.
 * "featureDisabled": the Inventory menu is switched off for this client.
 * "noAccess": this person lacks Barcode generator (manage) access.
 */
export function codeGeneratorDenial(error) {
  if (Number(error?.status) !== 403) return null;
  const payload = error?.payload && typeof error.payload === 'object' ? error.payload : {};
  const code = String(payload.code || payload.errorCode || '').toUpperCase();
  if (code === 'FEATURE_DISABLED') return 'featureDisabled';
  return 'noAccess';
}
