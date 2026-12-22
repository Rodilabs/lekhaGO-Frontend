import { describe, expect, it } from 'vitest';
import { findPriceProblems, formatRupees, itemFormPriceProblems } from './priceCheck.js';

describe('formatRupees', () => {
  it('groups like Nepal (lakh) and keeps paisa only when there are some', () => {
    expect(formatRupees('200000')).toBe('Rs\u00a02,00,000');
    expect(formatRupees('1250.5')).toBe('Rs\u00a01,250.50');
    expect(formatRupees(2000)).toBe('Rs\u00a02,000');
    expect(formatRupees('12345678')).toBe('Rs\u00a01,23,45,678');
  });

  it('shows nothing for an empty or unreadable box', () => {
    expect(formatRupees('')).toBe('');
    expect(formatRupees(null)).toBe('');
    expect(formatRupees('abc')).toBe('');
  });

  it('divides paisa by 100', () => {
    expect(formatRupees(20000000, { paisa: true })).toBe('Rs\u00a02,00,000');
  });
});

describe('findPriceProblems', () => {
  it('flags a price under 10% of the old one', () => {
    const problems = findPriceProblems({ drops: [{ field: 'salePrice', label: 'Black / 256GB', before: '200000', after: '2000' }] });
    expect(problems).toEqual([{ kind: 'drop', field: 'salePrice', label: 'Black / 256GB', before: 200000, after: 2000 }]);
  });

  it('lets a normal discount through', () => {
    expect(findPriceProblems({ drops: [{ field: 'salePrice', before: 200000, after: 150000 }] })).toEqual([]);
    expect(findPriceProblems({ drops: [{ field: 'salePrice', before: 200000, after: 20000 }] })).toEqual([]);
  });

  it('skips prices with no previous amount', () => {
    expect(findPriceProblems({ drops: [{ field: 'salePrice', before: '0', after: '5' }] })).toEqual([]);
    expect(findPriceProblems({ drops: [{ field: 'salePrice', before: '', after: '5' }] })).toEqual([]);
  });

  it('flags a was-price that is not above the price', () => {
    expect(findPriceProblems({ compareAt: [{ field: 'compareAtPrice', compareAt: '1000', price: '1000' }] })).toHaveLength(1);
    expect(findPriceProblems({ compareAt: [{ field: 'compareAtPrice', compareAt: '900', price: '1000' }] })).toHaveLength(1);
    expect(findPriceProblems({ compareAt: [{ field: 'compareAtPrice', compareAt: '1200', price: '1000' }] })).toEqual([]);
    expect(findPriceProblems({ compareAt: [{ field: 'compareAtPrice', compareAt: '', price: '1000' }] })).toEqual([]);
  });
});

describe('itemFormPriceProblems', () => {
  const loaded = { salePrice: '200000', purchasePrice: '180000', secondarySalePrice: '0', mrpPrice: '0' };

  it('compares an edited item with what the form loaded', () => {
    const problems = itemFormPriceProblems({
      form: { ...loaded, salePrice: '2000' },
      loaded,
      label: 'Laptop',
    });
    expect(problems.map((problem) => problem.field)).toEqual(['salePrice']);
  });

  it('checks purchase price only when it can be changed', () => {
    const form = { ...loaded, purchasePrice: '1800' };
    expect(itemFormPriceProblems({ form, loaded })).toEqual([]);
    expect(itemFormPriceProblems({ form, loaded, checkPurchasePrice: true })).toHaveLength(1);
  });

  it('runs only the was-price check for a new item', () => {
    const problems = itemFormPriceProblems({
      form: { salePrice: '2000' },
      online: { onlinePrice: '', compareAtPrice: '1500' },
      label: 'Kurta',
    });
    expect(problems).toEqual([{ kind: 'compareAt', field: 'compareAtPrice', label: 'Kurta', before: 1500, after: 2000 }]);
  });

  it('compares the was-price with the online price when one is typed', () => {
    const problems = itemFormPriceProblems({
      form: { salePrice: '2000' },
      online: { onlinePrice: '1800', compareAtPrice: '1900' },
    });
    expect(problems).toEqual([]);
  });

  it('checks a group\'s was-price against each new variant row', () => {
    const problems = itemFormPriceProblems({
      form: {},
      online: { onlinePrice: '', compareAtPrice: '1500' },
      isGroup: true,
      variantRows: [
        { values: ['Black', 'L'], salePrice: '1600' },
        { values: ['Red', 'M'], salePrice: '1200' },
      ],
    });
    expect(problems).toEqual([{ kind: 'compareAt', field: 'compareAtPrice', label: 'Black / L', before: 1500, after: 1600 }]);
  });

  it('ignores a cleared online price (it falls back to the sale price)', () => {
    const problems = itemFormPriceProblems({
      form: loaded,
      loaded,
      online: { onlinePrice: '', compareAtPrice: '' },
      onlineLoaded: { onlinePrice: '210000', compareAtPrice: '' },
    });
    expect(problems).toEqual([]);
  });
});
