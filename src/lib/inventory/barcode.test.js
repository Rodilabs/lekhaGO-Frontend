import { describe, expect, it } from 'vitest';
import {
  barcodeKey,
  barcodeUnitType,
  barcodeVariants,
  buildBarcodeIndex,
  cleanBarcode,
  findInBarcodeIndex,
  findProductByBarcode,
  hasValidCheckDigit,
} from './barcode';

const products = [
  { id: '1', name: 'Brake pad', sku: 'ITEM-001' },
  { id: '2', name: 'Tyre 10 inch', sku: '8901234567892' },
  { id: '3', name: 'Charger', sku: '', barcode: '036000291452' },
  {
    id: '4',
    name: 'Bolt',
    sku: 'BOLT',
    barcodes: [{ code: 'BOLT-BOX', unitType: 'secondary' }, 'BOLT-ALT'],
  },
];

describe('cleanBarcode', () => {
  it('drops Enter, Tab and GS1 separators a scanner adds', () => {
    expect(cleanBarcode(' 8901234567892\r\n')).toBe('8901234567892');
    expect(cleanBarcode('\u001d0101234\t')).toBe('0101234');
    expect(cleanBarcode(null)).toBe('');
  });

  it('compares codes without case', () => {
    expect(barcodeKey(' item-001 ')).toBe('ITEM-001');
  });
});

describe('barcodeVariants', () => {
  it('treats UPC-A and EAN-13 with a leading 0 as the same code', () => {
    expect(barcodeVariants('036000291452')).toEqual(['036000291452', '0036000291452']);
    expect(barcodeVariants('0036000291452')).toEqual(['0036000291452', '036000291452']);
  });
});

describe('hasValidCheckDigit', () => {
  it('checks EAN-13, UPC-A and EAN-8 check digits', () => {
    expect(hasValidCheckDigit('4006381333931')).toBe(true);
    expect(hasValidCheckDigit('4006381333932')).toBe(false);
    expect(hasValidCheckDigit('036000291452')).toBe(true);
    expect(hasValidCheckDigit('96385074')).toBe(true);
    expect(hasValidCheckDigit('ITEM-001')).toBe(false);
  });
});

describe('findProductByBarcode', () => {
  it('finds a product by its item code, ignoring case', () => {
    expect(findProductByBarcode(products, 'item-001')?.id).toBe('1');
    expect(findProductByBarcode(products, '8901234567892')?.id).toBe('2');
  });

  it('matches a barcode field and the EAN-13 spelling of a UPC', () => {
    expect(findProductByBarcode(products, '0036000291452')?.id).toBe('3');
  });

  it('matches extra barcodes from newer backends', () => {
    expect(findProductByBarcode(products, 'bolt-box')?.id).toBe('4');
    expect(findProductByBarcode(products, 'BOLT-ALT')?.id).toBe('4');
  });

  it('never matches part of a code or an empty code', () => {
    expect(findProductByBarcode(products, 'ITEM-00')).toBeNull();
    expect(findProductByBarcode(products, '')).toBeNull();
    expect(findProductByBarcode([{ id: '9', sku: '' }], '')).toBeNull();
  });
});

describe('barcode index', () => {
  it('finds the same products as a list search', () => {
    const index = buildBarcodeIndex(products);
    expect(findInBarcodeIndex(index, 'ITEM-001')?.id).toBe('1');
    expect(findInBarcodeIndex(index, '0036000291452')?.id).toBe('3');
    expect(findInBarcodeIndex(index, 'NOPE')).toBeNull();
  });
});

describe('barcodeUnitType', () => {
  it('uses the unit a box barcode is tied to', () => {
    expect(barcodeUnitType(products[3], 'BOLT-BOX')).toBe('secondary');
    expect(barcodeUnitType(products[3], 'BOLT')).toBe('primary');
    expect(barcodeUnitType(products[0], 'ITEM-001')).toBe('primary');
  });
});
