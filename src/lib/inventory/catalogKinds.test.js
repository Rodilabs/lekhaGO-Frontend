import { describe, expect, it } from 'vitest';
import { CATALOG_KINDS, getCatalogKind, readCatalogKind, unusedSuggestions } from './catalogKinds';

describe('catalog kinds', () => {
  it('falls back to general when the shop has not picked one', () => {
    expect(readCatalogKind(undefined)).toBe('general');
    expect(readCatalogKind({ uiPreferences: { onlineCatalogKind: 'spaceships' } })).toBe('general');
    expect(readCatalogKind({ uiPreferences: { onlineCatalogKind: 'phones' } })).toBe('phones');
    expect(getCatalogKind('nope').id).toBe('general');
  });

  it('suggests sizes for clothes and storage for phones', () => {
    expect(getCatalogKind('clothing').variantOptions).toEqual(['Colour', 'Size']);
    expect(getCatalogKind('phones').variantOptions).toContain('Storage');
    for (const kind of CATALOG_KINDS) {
      expect(kind.variantOptions.length).toBeLessThanOrEqual(3);
      expect(kind.specs.length).toBeGreaterThan(0);
    }
  });

  it('hides suggestions already used, in any case', () => {
    expect(unusedSuggestions(['Colour', 'Size', 'RAM'], ['colour', ' ram '])).toEqual(['Size']);
  });
});
