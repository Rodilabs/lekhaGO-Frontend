import { describe, expect, it } from 'vitest';
import {
  CODE128_PATTERNS,
  barcodeSvg,
  barcodeSymbology,
  canPrintBarcode,
  code128Values,
  code128Widths,
  ean13Modules,
} from './barcodeSvg';

describe('Code 128 patterns', () => {
  it('has all 107 symbols, each 11 modules wide (stop is 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    CODE128_PATTERNS.forEach((pattern, value) => {
      const width = pattern.split('').reduce((sum, digit) => sum + Number(digit), 0);
      expect(width).toBe(value === 106 ? 13 : 11);
    });
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
  });

  it('encodes text in set B with the right checksum', () => {
    // 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879; 879 mod 103 = 55.
    expect(code128Values('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });

  it('uses the compact digit set for even-length numbers', () => {
    expect(code128Values('123456')[0]).toBe(105);
    expect(code128Values('123456').slice(1, 4)).toEqual([12, 34, 56]);
    expect(code128Values('12345')[0]).toBe(104);
  });

  it('gives a barcode of the expected width', () => {
    const modules = code128Widths('ITEM-001').reduce((sum, width) => sum + width, 0);
    // start + 8 characters + checksum = 10 symbols of 11, plus a 13-module stop.
    expect(modules).toBe(10 * 11 + 13);
  });
});

describe('EAN-13', () => {
  it('is 95 modules with guard bars', () => {
    const bits = ean13Modules('4006381333931');
    expect(bits).toHaveLength(95);
    expect(bits.startsWith('101')).toBe(true);
    expect(bits.slice(45, 50)).toBe('01010');
    expect(bits.endsWith('101')).toBe(true);
  });

  it('refuses a wrong check digit', () => {
    expect(() => ean13Modules('4006381333932')).toThrow();
  });
});

describe('barcodeSymbology', () => {
  it('picks EAN-13 for valid retail numbers and Code 128 otherwise', () => {
    expect(barcodeSymbology('4006381333931')).toEqual({ type: 'ean13', value: '4006381333931' });
    expect(barcodeSymbology('036000291452')).toEqual({ type: 'ean13', value: '0036000291452' });
    expect(barcodeSymbology('4006381333932')).toEqual({ type: 'code128', value: '4006381333932' });
    expect(barcodeSymbology(' ITEM-001 ')).toEqual({ type: 'code128', value: 'ITEM-001' });
  });

  it("can't print empty codes or non-ASCII text", () => {
    expect(canPrintBarcode('')).toBe(false);
    expect(canPrintBarcode('सामान')).toBe(false);
  });
});

describe('barcodeSvg', () => {
  it('draws black bars on white with quiet zones', () => {
    const svg = barcodeSvg('ITEM-001');
    expect(svg).toContain('viewBox="0 0 143 1"');
    expect(svg).toContain('fill="#fff"');
    expect(svg).toContain('<rect x="10" ');
  });

  it('returns nothing for a code it cannot draw', () => {
    expect(barcodeSvg('')).toBe('');
  });
});
