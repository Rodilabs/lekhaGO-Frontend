import { describe, expect, it } from 'vitest';
import { baseFontSizesMm, fitBarcode, mmToDots } from './labelRaster';
import { barcodeModules } from '../inventory/barcodeSvg';

describe('mmToDots', () => {
  it('turns millimetres into printer dots', () => {
    expect(mmToDots(50, 203)).toBe(400);
    expect(mmToDots(25, 203)).toBe(200);
    expect(mmToDots(50, 300)).toBe(591);
  });
});

describe('fitBarcode', () => {
  it('makes every bar a whole number of dots and centres the code', () => {
    const modules = barcodeModules('ITEM-001').length;
    const fit = fitBarcode(modules, 394, 203);
    expect(Number.isInteger(fit.moduleDots)).toBe(true);
    expect(fit.moduleDots).toBeGreaterThanOrEqual(2);
    expect(fit.left * 2 + fit.barsWidth).toBeLessThanOrEqual(394);
    expect(fit.tooTight).toBe(false);
  });

  it('warns when a long code only gets 1-dot bars', () => {
    const modules = barcodeModules('ABCDEFGHIJKLMNOP-1234').length;
    const fit = fitBarcode(modules, 230, 203);
    expect(fit.moduleDots).toBe(1);
    expect(fit.tooTight).toBe(true);
  });

  it('gives up quiet zone before failing', () => {
    const fit = fitBarcode(200, 210, 203);
    expect(fit.moduleDots).toBe(1);
    expect(fit.quiet).toBe(5);
    expect(fit.fits).toBe(true);
  });
});

describe('baseFontSizesMm', () => {
  it('grows with the label but stays readable and capped', () => {
    const small = baseFontSizesMm(15);
    const big = baseFontSizesMm(50);
    const price = baseFontSizesMm(25);
    expect(small.name).toBeGreaterThanOrEqual(2.1);
    expect(big.name).toBe(4);
    // A 25 mm label keeps the price large enough to read at arm's length.
    expect(price.price).toBeGreaterThanOrEqual(6);
    expect(baseFontSizesMm(25, 1.22).price).toBeGreaterThan(price.price);
  });
});
