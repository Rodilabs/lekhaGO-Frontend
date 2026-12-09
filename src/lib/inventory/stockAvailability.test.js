import { describe, expect, it } from 'vitest';
import {
  findOverStockedLines,
  getRemainingUnitQuantity,
  getSellableQuantity,
  getUsedPrimaryQuantity,
  toPrimaryQuantity,
  getStockAvailabilityMessage,
  isAllStockExpired,
  isExpiryDateExpired,
  isExpiryDateNear,
} from './stockAvailability';

describe('stockAvailability', () => {
  it('treats dates before today as expired', () => {
    expect(isExpiryDateExpired('2026-08-01', '2026-08-23')).toBe(true);
    expect(isExpiryDateExpired('2026-08-23', '2026-08-23')).toBe(false);
    expect(isExpiryDateExpired('', '2026-08-23')).toBe(false);
  });

  it('treats lots expiring within 3 months as near expiry', () => {
    expect(isExpiryDateNear('2026-11-20', '2026-08-23')).toBe(true);
    expect(isExpiryDateNear('2026-11-21', '2026-08-23')).toBe(true);
    expect(isExpiryDateNear('2026-11-22', '2026-08-23')).toBe(false);
    expect(isExpiryDateNear('2026-08-20', '2026-08-23')).toBe(false);
    expect(isExpiryDateNear('2026-10-01', '2026-08-23', 45)).toBe(true);
    expect(isExpiryDateNear('2026-11-01', '2026-08-23', 45)).toBe(false);
    expect(isExpiryDateNear('', '2026-08-23')).toBe(false);
  });

  it('prefers sellableQuantity from the API', () => {
    expect(getSellableQuantity({ stockOnHand: 10, sellableQuantity: 4 })).toBe(4);
  });

  it('detects when every remaining unit is expired', () => {
    expect(isAllStockExpired({
      stockOnHand: 8,
      sellableQuantity: 0,
      expiredQuantity: 8,
      hasExpiredStock: true,
    })).toBe(true);
    expect(isAllStockExpired({ stockOnHand: 0, sellableQuantity: 0 })).toBe(false);
  });

  it('maps backend expiry codes to user-facing copy', () => {
    const t = (key) => key;
    expect(getStockAvailabilityMessage(
      { payload: { code: 'ALL_STOCK_EXPIRED' } },
      t,
    )).toBe('sales.allStockExpired');
    expect(getStockAvailabilityMessage(
      { payload: { code: 'ALL_STOCK_EXPIRED', productName: 'Milk' } },
      t,
      'Milk',
    )).toBe('sales.allStockExpiredNamed');
  });

  describe('same product on several lines (one per unit)', () => {
    // 1 Box = 12 Pieces, 2 Boxes in stock = 24 Pieces.
    const product = {
      id: 'p1',
      name: 'Biscuit',
      stockOnHand: 2,
      primaryUnit: 'Box',
      secondaryUnit: 'Piece',
      conversionRate: 12,
    };
    const getProduct = (id) => (String(id) === 'p1' ? product : null);

    it('turns pieces into boxes', () => {
      expect(toPrimaryQuantity(6, 'secondary', 12)).toBe(0.5);
      expect(toPrimaryQuantity(2, 'primary', 12)).toBe(2);
      expect(toPrimaryQuantity(3, 'secondary', 0)).toBe(3);
    });

    it('counts every line of the product against one stock', () => {
      const lines = [
        { productId: 'p1', unitType: 'primary', quantity: 1 },
        { productId: 'p1', unitType: 'secondary', quantity: 6 },
        { productId: 'p2', unitType: 'primary', quantity: 9 },
      ];
      expect(getUsedPrimaryQuantity(lines, 'p1', 12)).toBe(1.5);
      expect(getRemainingUnitQuantity(product, lines, {
        unitType: 'secondary',
        skip: (_, index) => index === 1,
      })).toBe(12);
      expect(getRemainingUnitQuantity(product, lines, { unitType: 'primary' })).toBe(0.5);
    });

    it('flags a product only when all its lines together go over stock', () => {
      const fits = [
        { productId: 'p1', unitType: 'primary', quantity: 1 },
        { productId: 'p1', unitType: 'secondary', quantity: 12 },
      ];
      const over = [
        { productId: 'p1', unitType: 'primary', quantity: 2 },
        { productId: 'p1', unitType: 'secondary', quantity: 1 },
      ];
      expect(findOverStockedLines(fits, getProduct)).toHaveLength(0);
      expect(findOverStockedLines(over, getProduct)).toHaveLength(1);
    });
  });
});
