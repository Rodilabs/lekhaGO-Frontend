import { describe, expect, it } from 'vitest';
import { buildProductPayload, makeEmptyItem } from './productPayload';

// Shops that do not sell online must keep sending exactly this request.
// If this test changes, a live counter-only shop's item save changed too.
describe('buildProductPayload (shops without "Sell online")', () => {
  const form = {
    ...makeEmptyItem(),
    name: 'Brake pad',
    companyName: 'Bosch',
    categoryId: 'cat-1',
    unitId: 'unit-1',
    itemCode: ' BP-01 ',
    primaryUnit: 'pcs',
    salePrice: '1,200',
    purchasePrice: '900',
    openingStock: '5',
    imageUrl: 'https://cdn/x.jpg',
    expiryDate: '2027-01-01',
    batchNumber: ' L1 ',
  };

  it('sends the same keys on create as before', () => {
    const payload = buildProductPayload(form, {
      includePurchasePrice: true,
      includeLotFields: true,
      includeIsActive: true,
      includeStockMode: false,
    });
    expect(Object.keys(payload).sort()).toEqual([
      'batchNumber', 'categoryId', 'companyName', 'conversionRate', 'expiryDate',
      'imageUrl', 'isActive', 'itemType', 'lowStockAlert', 'metalType',
      'minWholesaleQuantity', 'mrpPrice', 'name', 'openingStock', 'primaryUnit',
      'purchasePrice', 'purity', 'salePrice', 'secondarySalePrice', 'secondaryUnit',
      'sku', 'unitId', 'wholesalePrice',
    ]);
    expect(payload).toMatchObject({
      sku: 'BP-01',
      salePrice: 1200,
      purchasePrice: 900,
      openingStock: 5,
      imageUrl: 'https://cdn/x.jpg',
      batchNumber: 'L1',
      isActive: true,
    });
  });

  it('never carries online or variant fields', () => {
    const payload = buildProductPayload(form, { includeLotFields: false });
    for (const key of ['showOnline', 'onlinePrice', 'description', 'images', 'slug',
      'onlineStockBuffer', 'weightGrams', 'isVariantGroup', 'parentProductId', 'variantOptions']) {
      expect(payload).not.toHaveProperty(key);
    }
  });
});
