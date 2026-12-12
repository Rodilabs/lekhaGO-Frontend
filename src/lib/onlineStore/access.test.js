import { describe, expect, it } from 'vitest';
import {
  categoryAndChildren,
  categoryTree,
  cleanDomains,
  codDue,
  hasOnlineStoreAddon,
  nextStatusesFor,
  orderListQuery,
  paymentAccountBody,
  paymentToReview,
  serialsComplete,
  shippingLine,
  statusChangeBody,
  storeErrorText,
  storefrontFormError,
  storefrontFormToBody,
  storefrontToForm,
  withOnlineOrdersNavItem,
} from './access';
import {
  getPermissionKeyForFeature,
  getStaffPermissionUiFeatures,
  getSubscriptionFeatureKey,
} from '../accessControl';

const nav = [
  { key: 'dashboard', route: '/app' },
  { key: 'inventory', route: '/app/inventory' },
  { key: 'sales', route: '/app/sales' },
  { key: 'settings', route: '/app/settings' },
];

describe('online store add-on gate', () => {
  it('is on only for shops with the online_store add-on', () => {
    expect(hasOnlineStoreAddon(null)).toBe(false);
    expect(hasOnlineStoreAddon({ addons: [] })).toBe(false);
    expect(hasOnlineStoreAddon({ addons: ['students'] })).toBe(false);
    expect(hasOnlineStoreAddon({ addons: ['online_store'] })).toBe(true);
    expect(hasOnlineStoreAddon({ addons: [], modules: { onlineStore: true } })).toBe(true);
    expect(hasOnlineStoreAddon({ addons: [], modules: { onlineStore: false } })).toBe(false);
  });

  it('adds Online orders after Sales only when the add-on is on', () => {
    expect(withOnlineOrdersNavItem(nav, { addons: [] }).map((item) => item.key))
      .toEqual(['dashboard', 'inventory', 'sales', 'settings']);
    expect(withOnlineOrdersNavItem(nav, { addons: ['online_store'] }).map((item) => item.key))
      .toEqual(['dashboard', 'inventory', 'sales', 'onlineOrders', 'settings']);
  });

  it('drops a stale Online orders item and never adds it twice', () => {
    const withItem = [...nav, { key: 'onlineOrders', route: '/app/online-orders' }];
    expect(withOnlineOrdersNavItem(withItem, {}).some((item) => item.key === 'onlineOrders')).toBe(false);
    const twice = withOnlineOrdersNavItem(withItem, { addons: ['online_store'] });
    expect(twice.filter((item) => item.key === 'onlineOrders')).toHaveLength(1);
  });

  it('uses the Sales permission, like the server, with no permission of its own', () => {
    expect(getPermissionKeyForFeature('onlineOrders')).toBe('sales');
    expect(getSubscriptionFeatureKey('onlineOrders')).toBe('sales');
    const features = [{ key: 'sales', label: 'Sales' }, { key: 'onlineOrders', label: 'Online orders' }];
    expect(getStaffPermissionUiFeatures(features).map((f) => f.key)).toEqual(['sales']);
  });
});

describe('order helpers', () => {
  const order = {
    status: 'PENDING',
    paymentMethod: 'COD',
    grandTotal: 2100,
    amountPaid: 100,
    items: [
      { id: 'i1', productId: 'p1', quantity: 2, trackSerial: true },
      { id: 'i2', productId: 'p2', quantity: 1, trackSerial: false },
    ],
  };

  it('takes the next steps from the server, falling back to the same rules', () => {
    expect(nextStatusesFor({ status: 'PENDING', nextStatuses: ['CANCELLED'] })).toEqual(['CANCELLED']);
    expect(nextStatusesFor({ status: 'shipped' })).toEqual(['DELIVERED', 'RETURNED']);
    expect(nextStatusesFor({ status: 'RETURNED' })).toEqual([]);
  });

  it('needs every serial line filled before confirming', () => {
    expect(serialsComplete(order, {})).toBe(false);
    expect(serialsComplete(order, { i1: ['s1'] })).toBe(false);
    expect(serialsComplete(order, { i1: ['s1', 's2'] })).toBe(true);
  });

  it('builds the status body with serials, bank and note only where they belong', () => {
    expect(statusChangeBody(order, 'CONFIRMED', { picks: { i1: ['s1', 's2'] }, bankId: 'b1' }))
      .toEqual({ status: 'CONFIRMED', items: [{ itemId: 'i1', serialIds: ['s1', 's2'] }] });
    expect(statusChangeBody(order, 'DELIVERED', { bankId: 'b1', picks: { i1: ['s1'] } }))
      .toEqual({ status: 'DELIVERED', bankId: 'b1' });
    expect(statusChangeBody(order, 'CANCELLED', { note: '  Customer asked  ' }))
      .toEqual({ status: 'CANCELLED', note: 'Customer asked' });
    expect(statusChangeBody(order, 'SHIPPED')).toEqual({ status: 'SHIPPED' });
  });

  it('works out cash to collect and the payment waiting for review', () => {
    expect(codDue(order)).toBe(2000);
    expect(codDue({ ...order, paymentMethod: 'QR' })).toBe(0);
    const qr = { provider: 'qr', status: 'PENDING', receiptUrls: ['a.jpg'], createdAt: '2026-12-12T10:00:00Z' };
    expect(paymentToReview({ payments: [{ provider: 'cod', status: 'PENDING' }, qr] })).toBe(qr);
    expect(paymentToReview({ payments: [{ ...qr, receiptUrls: [] }] })).toBe(null);
    expect(paymentToReview({ payments: [{ ...qr, status: 'PAID' }] })).toBe(null);
  });

  it('writes the delivery address on one line', () => {
    expect(shippingLine({ area: 'Basantapur', city: 'Kathmandu', district: '', province: 'Bagmati' }))
      .toBe('Basantapur, Kathmandu, Bagmati');
    expect(shippingLine({ area: 'Chabahil-7', city: 'Kathmandu', district: 'kathmandu', province: 'Bagmati' }))
      .toBe('Chabahil-7, Kathmandu, Bagmati');
  });

  it('turns the screen filters into the list query', () => {
    expect(orderListQuery({ tab: 'review', q: ' 98 ', page: 2 }))
      .toMatchObject({ status: '', review: true, q: '98', page: 2 });
    expect(orderListQuery({ tab: 'PENDING' })).toMatchObject({ status: 'PENDING', review: false });
  });
});

describe('store settings form', () => {
  const saved = {
    id: 's1',
    slug: 'kangaroo',
    siteUrl: 'https://kangaroo.com.np',
    domains: ['kangaroo.com.np', 'www.kangaroo.com.np'],
    isActive: true,
    settings: {
      theme: { heroTitle: 'Phones', primaryColor: '#e50012' },
      contact: { phone: '9800000000' },
      shipping: { flatFee: 150, freeAbove: 5000 },
      payments: { enabled: ['COD', 'QR'], qr: { accountName: 'Kangaroo', imageUrl: 'https://cdn/qr.png' } },
      translations: { ne: { heroTitle: 'फोन' } },
      catalog: { kind: 'electronics' },
      auth: { googleClientId: 'abc.apps.googleusercontent.com' },
    },
  };

  it('reads saved settings into the form', () => {
    const form = storefrontToForm(saved);
    expect(form).toMatchObject({
      exists: true,
      slug: 'kangaroo',
      domains: 'kangaroo.com.np\nwww.kangaroo.com.np',
      isActive: true,
      catalogKind: 'electronics',
      flatFee: '150',
      freeAbove: '5000',
      payments: ['COD', 'QR'],
      googleClientId: 'abc.apps.googleusercontent.com',
    });
    expect(form.theme.heroTitle).toBe('Phones');
    expect(form.theme.logoUrl).toBe('');
    expect(form.qr.imageUrl).toBe('https://cdn/qr.png');
    expect(form.ne.heroTitle).toBe('फोन');
  });

  it('starts a new shop closed with cash on delivery', () => {
    expect(storefrontToForm(null)).toMatchObject({ exists: false, isActive: false, payments: ['COD'], catalogKind: 'general' });
  });

  it('sends clean values back, blank text as null so the server removes it', () => {
    const form = storefrontToForm(saved);
    form.theme.heroTitle = '  ';
    form.domains = 'https://Shop.example.com/path\nshop.example.com, www.example.com:443';
    const body = storefrontFormToBody(form);
    expect(body.domains).toEqual(['shop.example.com', 'www.example.com']);
    expect(body.settings.theme.heroTitle).toBe(null);
    expect(body.settings.theme.primaryColor).toBe('#e50012');
    expect(body.settings.shipping).toEqual({ flatFee: 150, freeAbove: 5000 });
    expect(body.settings.payments.enabled).toEqual(['COD', 'QR']);
    expect(body.settings.payments.qr.imageUrl).toBe('https://cdn/qr.png');
    expect(body.settings.payments.returnPath).toBe(null);
    expect(body.settings.translations.ne.heroTitle).toBe('फोन');
    expect(body.settings.auth.googleClientId).toBe('abc.apps.googleusercontent.com');
  });

  it('catches mistakes before saving', () => {
    const good = storefrontToForm(saved);
    expect(storefrontFormError(good)).toBe('');
    expect(storefrontFormError({ ...good, slug: 'a' })).toBe('slug');
    expect(storefrontFormError({ ...good, siteUrl: 'kangaroo' })).toBe('siteUrl');
    expect(storefrontFormError({ ...good, payments: [] })).toBe('noPayment');
    expect(storefrontFormError({ ...good, flatFee: '-5' })).toBe('money');
    expect(storefrontFormError({ ...good, flatFee: 'abc' })).toBe('money');
    expect(storefrontFormError({ ...good, returnPath: 'order' })).toBe('returnPath');
    expect(cleanDomains(Array.from({ length: 11 }, (_, i) => `s${i}.com`).join(' '))).toHaveLength(11);
  });

  it('shows our own words for server set-up problems', () => {
    const t = (key) => `t:${key}`;
    const failed = (code, message) => Object.assign(new Error(message), { payload: { code, message } });
    expect(storeErrorText(failed('PAYMENTS_NOT_CONFIGURED', 'PAYMENT_KEYS_SECRET is not set'), t))
      .toBe('t:onlineOrders.store.errors.PAYMENTS_NOT_CONFIGURED');
    expect(storeErrorText(failed('STORAGE_NOT_CONFIGURED', 'File storage is not set up'), t))
      .toBe('t:onlineOrders.store.errors.STORAGE_NOT_CONFIGURED');
    expect(storeErrorText(failed('INVALID_FIELD', 'name is too long'), t)).toBe('name is too long');
    expect(storeErrorText(new Error('Network down'), t)).toBe('Network down');
  });
});

describe('payment keys and categories', () => {
  it('keeps the saved secret when the field is left empty', () => {
    expect(paymentAccountBody('esewa', { mode: 'live', isEnabled: true, productCode: ' EPAY ', secretKey: '' }))
      .toEqual({ mode: 'live', isEnabled: true, productCode: 'EPAY' });
    expect(paymentAccountBody('khalti', { mode: 'test', isEnabled: false, secretKey: 'k123', productCode: 'x' }))
      .toEqual({ mode: 'test', isEnabled: false, secretKey: 'k123' });
  });

  it('orders the category menu with children under parents', () => {
    const list = [
      { id: 'c', name: 'Covers', parentId: 'a', sortOrder: 0 },
      { id: 'a', name: 'Accessories', parentId: null, sortOrder: 2 },
      { id: 'p', name: 'Phones', parentId: null, sortOrder: 1 },
      { id: 'x', name: 'Lost', parentId: 'gone', sortOrder: 0 },
    ];
    expect(categoryTree(list).map((row) => `${row.depth}:${row.id}`)).toEqual(['0:x', '0:p', '0:a', '1:c']);
    expect([...categoryAndChildren(list, 'a')].sort()).toEqual(['a', 'c']);
  });
});
