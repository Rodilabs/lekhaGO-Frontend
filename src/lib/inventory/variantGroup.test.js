import { describe, expect, it } from 'vitest';
import {
  filterVariants,
  optionFacets,
  priceRange,
  readVariants,
  stockStatus,
  summarizeVariants,
  togglePicked,
} from './variantGroup';

const variants = [
  { id: 'a', variantOptions: { Colour: 'Green', Size: 'M' }, salePrice: 1200, sellableStock: 8, onlineAvailable: 7 },
  { id: 'b', variantOptions: { colour: 'Blue', Size: 'M' }, salePrice: 1500, sellableStock: 3, onlineAvailable: 2 },
  { id: 'c', variantOptions: { Colour: 'Green', Size: 'L' }, salePrice: 1300, sellableStock: 0, onlineAvailable: 0 },
];

describe('stockStatus', () => {
  it('uses the backend line: 0 is out, 1 to 5 is low', () => {
    expect(stockStatus(0)).toBe('out');
    expect(stockStatus(-2)).toBe('out');
    expect(stockStatus(1)).toBe('low');
    expect(stockStatus(5)).toBe('low');
    expect(stockStatus(5.5)).toBe('ok');
    expect(stockStatus(undefined)).toBe('out');
  });
});

describe('summarizeVariants', () => {
  it('adds stock, online stock and counts low and out variants', () => {
    expect(summarizeVariants(variants)).toEqual({
      count: 3,
      total: 11,
      online: 9,
      out: 1,
      low: 1,
      price: { min: 1200, max: 1500 },
    });
  });

  it('leaves online empty when no variant has an online count', () => {
    const summary = summarizeVariants([{ id: 'x', sellableStock: 4, onlineAvailable: null }]);
    expect(summary.online).toBeNull();
    expect(summarizeVariants([]).price).toBeNull();
  });
});

describe('priceRange', () => {
  it('skips empty prices', () => {
    expect(priceRange([{ onlinePrice: null }, { onlinePrice: 900 }], 'onlinePrice')).toEqual({ min: 900, max: 900 });
    expect(priceRange([{ onlinePrice: null }], 'onlinePrice')).toBeNull();
  });
});

describe('optionFacets', () => {
  it('lists each option once, ignoring case, in first-seen order', () => {
    expect(optionFacets(variants)).toEqual([
      { name: 'Colour', values: ['Green', 'Blue'] },
      { name: 'Size', values: ['M', 'L'] },
    ]);
  });
});

describe('filterVariants', () => {
  it('matches any picked value in one option and all options together', () => {
    expect(filterVariants(variants, {}).map((v) => v.id)).toEqual(['a', 'b', 'c']);
    expect(filterVariants(variants, { Colour: ['Green'] }).map((v) => v.id)).toEqual(['a', 'c']);
    expect(filterVariants(variants, { Colour: ['Green', 'Blue'], Size: ['M'] }).map((v) => v.id)).toEqual(['a', 'b']);
    expect(filterVariants(variants, { colour: ['blue'] }).map((v) => v.id)).toEqual(['b']);
  });
});

describe('togglePicked', () => {
  it('adds and removes a value and drops empty options', () => {
    const one = togglePicked({}, 'Colour', 'Green');
    expect(one).toEqual({ Colour: ['Green'] });
    expect(togglePicked(one, 'Colour', 'Blue')).toEqual({ Colour: ['Green', 'Blue'] });
    expect(togglePicked(one, 'Colour', 'Green')).toEqual({});
  });
});

describe('readVariants', () => {
  it('returns an empty list for a normal item', () => {
    expect(readVariants({ id: 'p' })).toEqual([]);
    expect(readVariants({ variants: [{ id: 'v' }, null] })).toEqual([{ id: 'v' }]);
  });
});
