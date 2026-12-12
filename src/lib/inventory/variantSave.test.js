import { describe, expect, it, vi } from 'vitest';
import { buildVariantPayload, saveVariantRows } from './variantSave';

const shared = {
  name: 'Yadea G5',
  companyName: 'Yadea',
  categoryId: 'cat-1',
  unitId: 'unit-1',
  primaryUnit: 'pcs',
  salePrice: 0,
  purchasePrice: 0,
  imageUrl: 'main.jpg',
  images: [{ url: 'main.jpg', sortOrder: 0 }],
  showOnline: true,
  onlinePrice: 10,
  description: 'Group text',
  slug: 'yadea-g5',
  onlineStockBuffer: 1,
  weightGrams: 80000,
  specifications: [{ name: 'Battery', value: '72V' }],
  tags: ['scooter'],
  isVariantGroup: true,
  batchNumber: 'B1',
  lowStockAlert: true,
};

const row = (key, values, extra = {}) => ({
  key,
  values,
  itemCode: '',
  salePrice: '185000',
  purchasePrice: '160000',
  openingStock: '3',
  ...extra,
});

describe('buildVariantPayload', () => {
  it('copies shared details but never the group photos, online fields or flag', () => {
    const payload = buildVariantPayload({
      shared,
      groupId: 'g1',
      groupName: 'Yadea G5',
      optionNames: ['Colour'],
      row: row('r1', ['Red']),
      sku: 'ABC123',
    });
    expect(payload).toEqual({
      name: 'Yadea G5 - Red',
      companyName: 'Yadea',
      categoryId: 'cat-1',
      unitId: 'unit-1',
      primaryUnit: 'pcs',
      lowStockAlert: true,
      sku: 'ABC123',
      salePrice: 185000,
      purchasePrice: 160000,
      openingStock: 3,
      expiryDate: null,
      isActive: true,
      parentProductId: 'g1',
      variantOptions: { Colour: 'Red' },
    });
  });

  it('leaves purchase price out for staff who may not set it', () => {
    const payload = buildVariantPayload({
      shared,
      groupId: 'g1',
      groupName: 'X',
      optionNames: ['Colour'],
      row: row('r1', ['Red']),
      includePurchasePrice: false,
    });
    expect(payload).not.toHaveProperty('purchasePrice');
  });
});

describe('saveVariantRows', () => {
  it('saves each row and keeps going after a failure', async () => {
    const createProduct = vi.fn()
      .mockResolvedValueOnce({ id: 'v1' })
      .mockRejectedValueOnce(Object.assign(new Error('bad'), { payload: { message: 'Group already has it', errorCode: 'VARIANT_EXISTS' } }))
      .mockResolvedValueOnce({ id: 'v3' });
    const result = await saveVariantRows({
      createProduct,
      groupId: 'g1',
      groupName: 'Yadea G5',
      shared,
      optionNames: ['Colour'],
      rows: [row('r1', ['Red']), row('r2', ['Black']), row('r3', ['White'], { itemCode: 'TYPED' })],
    });
    expect(createProduct).toHaveBeenCalledTimes(3);
    expect(result.saved.map((entry) => entry.rowKey)).toEqual(['r1', 'r3']);
    expect(result.failed).toEqual([{ rowKey: 'r2', message: 'Group already has it', code: 'VARIANT_EXISTS' }]);
    expect(createProduct.mock.calls[2][0].sku).toBe('TYPED');
  });

  it('retries an auto-made code once when the server says it is taken', async () => {
    const duplicate = Object.assign(new Error('dup'), { duplicate: true });
    const createProduct = vi.fn()
      .mockRejectedValueOnce(duplicate)
      .mockResolvedValueOnce({ id: 'v1' });
    const codes = ['AAA111', 'BBB222'];
    const makeCode = vi.fn(() => codes.shift());
    const result = await saveVariantRows({
      createProduct,
      groupId: 'g1',
      groupName: 'G',
      shared,
      optionNames: ['Colour'],
      rows: [row('r1', ['Red'])],
      makeCode,
      isDuplicateCodeError: (error) => error?.duplicate === true,
    });
    expect(createProduct.mock.calls.map((call) => call[0].sku)).toEqual(['AAA111', 'BBB222']);
    expect(result.saved).toHaveLength(1);
    expect(makeCode.mock.calls[1][0]).toContain('AAA111');
  });

  it('does not retry a code the person typed', async () => {
    const createProduct = vi.fn().mockRejectedValue(Object.assign(new Error('dup'), { duplicate: true }));
    const result = await saveVariantRows({
      createProduct,
      groupId: 'g1',
      groupName: 'G',
      shared,
      optionNames: ['Colour'],
      rows: [row('r1', ['Red'], { itemCode: 'MINE' })],
      makeCode: () => 'NEW',
      isDuplicateCodeError: () => true,
    });
    expect(createProduct).toHaveBeenCalledTimes(1);
    expect(result.failed[0].message).toBe('dup');
  });

  it('keeps an empty code empty when no code can be made', async () => {
    const createProduct = vi.fn().mockResolvedValue({ id: 'v1' });
    await saveVariantRows({
      createProduct,
      groupId: 'g1',
      groupName: 'G',
      shared,
      optionNames: ['Colour'],
      rows: [row('r1', ['Red'])],
    });
    expect(createProduct.mock.calls[0][0].sku).toBe('');
  });
});
