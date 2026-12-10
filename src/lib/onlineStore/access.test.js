import { describe, expect, it } from 'vitest';
import {
  countOrderItems,
  hasOnlineStoreAddon,
  optionsLabel,
  orderActions,
  storeFormToSettings,
  storeSettingsToForm,
  withOnlineOrdersNavItem,
} from './access';
import { getStaffPermissionUiFeatures, getSubscriptionFeatureKey } from '../accessControl';

const nav = [
  { key: 'dashboard', route: '/app' },
  { key: 'inventory', route: '/app/inventory' },
  { key: 'sales', route: '/app/sales' },
  { key: 'settings', route: '/app/settings' },
];

describe('online store add-on gate', () => {
  it('is off for shops without the add-on', () => {
    expect(hasOnlineStoreAddon(null)).toBe(false);
    expect(hasOnlineStoreAddon({ addons: ['students'] })).toBe(false);
    expect(hasOnlineStoreAddon({ addons: ['onlineStore'] })).toBe(true);
    expect(hasOnlineStoreAddon({ addons: { onlineStore: true } })).toBe(true);
  });

  it('adds Online orders after Sales only when the add-on is on', () => {
    expect(withOnlineOrdersNavItem(nav, { addons: [] }).map((item) => item.key))
      .toEqual(['dashboard', 'inventory', 'sales', 'settings']);
    expect(withOnlineOrdersNavItem(nav, { addons: ['onlineStore'] }).map((item) => item.key))
      .toEqual(['dashboard', 'inventory', 'sales', 'onlineOrders', 'settings']);
  });

  it('drops a stale Online orders item and never adds it twice', () => {
    const withItem = [...nav, { key: 'onlineOrders', route: '/app/online-orders' }];
    expect(withOnlineOrdersNavItem(withItem, {}).some((item) => item.key === 'onlineOrders')).toBe(false);
    const twice = withOnlineOrdersNavItem(withItem, { addons: ['onlineStore'] });
    expect(twice.filter((item) => item.key === 'onlineOrders')).toHaveLength(1);
  });

  it('shows the staff permission only with the add-on, and plans treat it as sales', () => {
    const features = [{ key: 'sales', label: 'Sales' }, { key: 'onlineOrders', label: 'Online orders' }];
    expect(getStaffPermissionUiFeatures(features).map((f) => f.key)).toEqual(['sales']);
    expect(getStaffPermissionUiFeatures(features, { includeOnlineStoreModules: true }).map((f) => f.key))
      .toEqual(['sales', 'onlineOrders']);
    expect(getSubscriptionFeatureKey('onlineOrders')).toBe('sales');
  });
});

describe('order helpers', () => {
  it('offers the right next steps', () => {
    expect(orderActions({ status: 'pending' })).toEqual({ canConfirm: true, next: [], canCancel: true });
    expect(orderActions({ status: 'confirmed' }).next).toEqual(['packed', 'shipped', 'delivered']);
    expect(orderActions({ status: 'shipped' }).next).toEqual(['delivered']);
    expect(orderActions({ status: 'delivered' })).toEqual({ canConfirm: false, next: [], canCancel: false });
    expect(orderActions({ status: 'cancelled' }).canCancel).toBe(false);
  });

  it('counts items and labels variant options', () => {
    expect(countOrderItems({ items: [{ quantity: 2 }, { quantity: 1 }] })).toBe(3);
    expect(countOrderItems({})).toBe(0);
    expect(optionsLabel({ Colour: 'Red', Size: 'M', Empty: '' })).toBe('Colour: Red, Size: M');
    expect(optionsLabel(null)).toBe('');
  });
});

describe('store settings form', () => {
  it('fills the form from defaults and sends clean values back', () => {
    const form = storeSettingsToForm({ isOpen: true, deliveryFee: 100, freeDeliveryOver: null, storeName: 'Hamro Pasal' });
    expect(form).toMatchObject({ isOpen: true, codEnabled: true, deliveryFee: '100', freeDeliveryOver: '', storeName: 'Hamro Pasal', phone: '' });
    expect(storeFormToSettings({ ...form, phone: '  98000  ', minOrderAmount: '' })).toMatchObject({
      isOpen: true,
      codEnabled: true,
      storeName: 'Hamro Pasal',
      phone: '98000',
      email: null,
      deliveryFee: 100,
      freeDeliveryOver: null,
      minOrderAmount: 0,
    });
  });
});
