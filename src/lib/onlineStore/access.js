/**
 * Gate and helpers for the Online store add-on: orders placed on the shop's
 * own website, its store settings and the keys the website uses.
 *
 * A platform admin switches the add-on on per business. Shops without it
 * never see the screen or call /api/online-orders.
 */
import { getBusinessAddons } from '@/lib/business/hospitality';

export const ONLINE_STORE_ADDON = 'onlinestore';
export const ONLINE_ORDERS_NAV_ITEM = Object.freeze({
  key: 'onlineOrders',
  label: 'Online orders',
  route: '/app/online-orders',
});

export const ORDER_STATUSES = Object.freeze(['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled']);

// The steps staff may take from each status (the server checks them too).
export const NEXT_STATUSES = Object.freeze({
  confirmed: ['packed', 'shipped', 'delivered'],
  packed: ['shipped', 'delivered'],
  shipped: ['delivered'],
});

export const STATUS_TONES = Object.freeze({
  pending: 'amber',
  confirmed: 'blue',
  packed: 'violet',
  shipped: 'sky',
  delivered: 'green',
  cancelled: 'rose',
});

export function hasOnlineStoreAddon(profile) {
  if (!profile) return false;
  if (getBusinessAddons(profile).includes(ONLINE_STORE_ADDON)) return true;
  return profile.modules?.onlineOrders === true;
}

/**
 * Online orders sits right after Sales when the add-on is on; any stale
 * item is dropped when it is off.
 */
export function withOnlineOrdersNavItem(navigation = [], profile) {
  const list = Array.isArray(navigation) ? navigation.filter(Boolean) : [];
  const without = list.filter((item) => item?.key !== ONLINE_ORDERS_NAV_ITEM.key);
  if (!hasOnlineStoreAddon(profile)) return without;

  const existing = list.find((item) => item?.key === ONLINE_ORDERS_NAV_ITEM.key);
  const item = { ...ONLINE_ORDERS_NAV_ITEM, ...(existing || {}) };
  const salesIndex = without.findIndex((entry) => entry?.key === 'sales');
  const at = salesIndex >= 0 ? salesIndex + 1 : Math.min(2, without.length);
  return [...without.slice(0, at), item, ...without.slice(at)];
}

/** What staff can do next with an order. */
export function orderActions(order) {
  const status = String(order?.status || '');
  return {
    canConfirm: status === 'pending',
    next: NEXT_STATUSES[status] || [],
    canCancel: status !== 'cancelled' && status !== 'delivered' && Boolean(status),
  };
}

/** Items in an order, counted by quantity. */
export function countOrderItems(order) {
  return (Array.isArray(order?.items) ? order.items : [])
    .reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0);
}

/** "Colour: Red, Size: M" from { Colour: "Red", Size: "M" }. */
export function optionsLabel(options) {
  if (!options || typeof options !== 'object') return '';
  return Object.entries(options)
    .filter(([, value]) => String(value ?? '').trim())
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ');
}

/**
 * The store settings form as text fields, and back to what the server takes.
 * Blank money fields send 0 (or null for freeDeliveryOver, meaning never free).
 */
export const STORE_TEXT_FIELDS = Object.freeze(['storeName', 'phone', 'email', 'address', 'logoUrl', 'orderNote']);

export function storeSettingsToForm(settings = {}) {
  const text = (value) => (value === null || value === undefined ? '' : String(value));
  return {
    isOpen: settings.isOpen !== false,
    codEnabled: settings.codEnabled !== false,
    ...Object.fromEntries(STORE_TEXT_FIELDS.map((field) => [field, text(settings[field])])),
    deliveryFee: text(settings.deliveryFee ?? 0),
    freeDeliveryOver: text(settings.freeDeliveryOver),
    minOrderAmount: text(settings.minOrderAmount ?? 0),
  };
}

export function storeFormToSettings(form = {}) {
  const money = (value, nullable = false) => {
    const text = String(value ?? '').replace(/,/g, '').trim();
    if (!text) return nullable ? null : 0;
    const number = Number(text);
    return Number.isFinite(number) ? number : text;
  };
  return {
    isOpen: form.isOpen !== false,
    codEnabled: form.codEnabled !== false,
    ...Object.fromEntries(STORE_TEXT_FIELDS.map((field) => [field, String(form[field] ?? '').trim() || null])),
    deliveryFee: money(form.deliveryFee),
    freeDeliveryOver: money(form.freeDeliveryOver, true),
    minOrderAmount: money(form.minOrderAmount),
  };
}
