import { describe, expect, it } from 'vitest';
import {
  buildOnlineFields,
  buildVariantOptions,
  cleanOptionNames,
  cleanSlugInput,
  isOnlineSellingEnabled,
  makeEmptyOnline,
  makeVariantRow,
  moveImage,
  optionNamesFromVariants,
  productToOnline,
  readProductImages,
  validateVariantDraft,
  variantKey,
  variantLabel,
  variantProductName,
} from './onlineProduct';

describe('isOnlineSellingEnabled', () => {
  it('is off unless the business switched it on', () => {
    expect(isOnlineSellingEnabled(undefined)).toBe(false);
    expect(isOnlineSellingEnabled({})).toBe(false);
    expect(isOnlineSellingEnabled({ uiPreferences: { onlineSelling: 'true' } })).toBe(false);
    expect(isOnlineSellingEnabled({ uiPreferences: { onlineSelling: true } })).toBe(true);
  });
});

describe('readProductImages', () => {
  it('sorts by sortOrder and falls back to imageUrl', () => {
    expect(readProductImages({
      images: [{ url: 'b', sortOrder: 1 }, { url: 'a', sortOrder: 0 }],
      imageUrl: 'a',
    })).toEqual(['a', 'b']);
    expect(readProductImages({ imageUrl: 'only' })).toEqual(['only']);
    expect(readProductImages({})).toEqual([]);
  });
});

describe('buildOnlineFields', () => {
  it('keeps imageUrl as the first photo', () => {
    const fields = buildOnlineFields({ ...makeEmptyOnline(), images: ['x', 'y'] });
    expect(fields.imageUrl).toBe('x');
    expect(fields.images).toEqual([{ url: 'x', sortOrder: 0 }, { url: 'y', sortOrder: 1 }]);
  });

  it('turns blanks into null and cleans numbers', () => {
    expect(buildOnlineFields(makeEmptyOnline())).toEqual({
      showOnline: false,
      onlinePrice: null,
      description: null,
      images: [],
      imageUrl: null,
      slug: null,
      onlineStockBuffer: 0,
      weightGrams: null,
    });
    const fields = buildOnlineFields({
      showOnline: true,
      onlinePrice: '1,85,000',
      description: '  Fast  ',
      images: [],
      slug: 'Yadea G5-',
      onlineStockBuffer: '2',
      weightGrams: '85000',
    });
    expect(fields.onlinePrice).toBe(185000);
    expect(fields.description).toBe('Fast');
    expect(fields.slug).toBe('yadea-g5');
    expect(fields.onlineStockBuffer).toBe(2);
    expect(fields.weightGrams).toBe(85000);
  });

  it('round-trips through productToOnline', () => {
    const product = {
      showOnline: true,
      onlinePrice: 99,
      description: 'd',
      images: [{ url: 'p', sortOrder: 0 }],
      imageUrl: 'p',
      slug: 'item',
      onlineStockBuffer: 1,
      weightGrams: null,
    };
    const fields = buildOnlineFields(productToOnline(product));
    expect(fields).toMatchObject({
      showOnline: true,
      onlinePrice: 99,
      description: 'd',
      imageUrl: 'p',
      slug: 'item',
      onlineStockBuffer: 1,
      weightGrams: null,
    });
  });
});

describe('cleanSlugInput', () => {
  it('keeps a trailing hyphen only while typing', () => {
    expect(cleanSlugInput('Red ')).toBe('red-');
    expect(cleanSlugInput('Red ', { final: true })).toBe('red');
    expect(cleanSlugInput('--Café  Latte!!')).toBe('cafe-latte-');
    expect(cleanSlugInput('नेपाली', { final: true })).toBe('');
  });
});

describe('moveImage', () => {
  it('moves a photo and ignores bad positions', () => {
    expect(moveImage(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveImage(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});

describe('variant names', () => {
  it('builds options, labels and names', () => {
    const options = buildVariantOptions(['Colour', 'Size'], [' Red ', 'L']);
    expect(options).toEqual({ Colour: 'Red', Size: 'L' });
    expect(variantLabel(options)).toBe('Red / L');
    expect(variantProductName('Yadea G5', options)).toBe('Yadea G5 - Red / L');
    expect(variantProductName('Yadea G5', {})).toBe('Yadea G5');
  });

  it('treats the same options in another order or case as one variant', () => {
    expect(variantKey({ Colour: 'Red', Size: 'L' })).toBe(variantKey({ size: 'l', colour: 'RED' }));
  });

  it('drops empty and repeated option names, keeping at most three', () => {
    expect(cleanOptionNames([' Colour ', '', 'colour', 'Size', 'Model', 'Year'])).toEqual(['Colour', 'Size', 'Model']);
  });

  it('reads option names from saved variants', () => {
    expect(optionNamesFromVariants([
      { variantOptions: { Colour: 'Red' } },
      { variantOptions: { colour: 'Blue', Size: 'L' } },
    ])).toEqual(['Colour', 'Size']);
  });
});

describe('validateVariantDraft', () => {
  const row = (values) => ({ ...makeVariantRow(), values });

  it('needs an option name and at least one variant', () => {
    expect(validateVariantDraft({ optionNames: [''], rows: [row(['Red'])] }).formError).toBe('needOptionName');
    expect(validateVariantDraft({ optionNames: ['Colour'], rows: [] }).formError).toBe('needVariant');
  });

  it('flags rows with a missing value or a repeat', () => {
    const red = row(['Red']);
    const empty = row(['']);
    const again = row(['red']);
    const result = validateVariantDraft({ optionNames: ['Colour'], rows: [red, empty, again] });
    expect(result.ok).toBe(false);
    expect(result.rowErrors).toEqual({ [empty.key]: 'missingValue', [again.key]: 'duplicate' });
  });

  it('checks new rows against variants already saved', () => {
    const black = row(['Black']);
    const result = validateVariantDraft({
      optionNames: ['Colour'],
      rows: [black],
      existing: [{ variantOptions: { Colour: 'black' } }],
    });
    expect(result.rowErrors[black.key]).toBe('duplicate');
  });

  it('passes good rows', () => {
    expect(validateVariantDraft({ optionNames: ['Colour'], rows: [row(['Red']), row(['Black'])] }).ok).toBe(true);
  });
});
