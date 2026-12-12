/**
 * Gate and helpers for the Online store add-on: orders placed on the shop's
 * own website and the website's settings (backend: /api/online-store).
 *
 * A platform admin switches the add-on on per business. Shops without it
 * never see these screens or call /api/online-store.
 */
import { getBusinessAddons } from '@/lib/business/hospitality';

export const ONLINE_STORE_ADDON = 'online_store';
export const ONLINE_ORDERS_NAV_ITEM = Object.freeze({
  key: 'onlineOrders',
  label: 'Online orders',
  route: '/app/online-orders',
});

export const ORDER_STATUSES = Object.freeze([
  'PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED',
]);

// The same moves the server allows. The order page uses order.nextStatuses
// from the server; this is the fallback.
export const NEXT_STATUSES = Object.freeze({
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
});

export const PAYMENT_METHODS = Object.freeze(['COD', 'QR', 'ESEWA', 'KHALTI']);
export const WALLET_PROVIDERS = Object.freeze(['esewa', 'khalti']);

export function hasOnlineStoreAddon(profile) {
  if (!profile) return false;
  if (getBusinessAddons(profile).includes(ONLINE_STORE_ADDON)) return true;
  return profile.modules?.onlineStore === true;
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

// ----------------------------------------------------------------- orders ---

/** The moves staff can make from this order's status. */
export function nextStatusesFor(order) {
  if (Array.isArray(order?.nextStatuses)) return order.nextStatuses;
  return NEXT_STATUSES[String(order?.status || '').toUpperCase()] || [];
}

/** Moves that need a short reason from staff. */
export function statusNeedsNote(status) {
  return status === 'CANCELLED' || status === 'RETURNED';
}

/** Order lines that need serial numbers picked before the order is confirmed. */
export function serialLines(order) {
  return (Array.isArray(order?.items) ? order.items : []).filter((item) => item?.trackSerial && item?.productId);
}

/** True when every serial line has exactly its quantity picked. */
export function serialsComplete(order, picks = {}) {
  return serialLines(order).every((item) => (picks[item.id] || []).length === Number(item.quantity || 0));
}

/** { items: [{ itemId, serialIds }] } for the confirm call. */
export function serialPayload(order, picks = {}) {
  const items = serialLines(order)
    .map((item) => ({ itemId: item.id, serialIds: picks[item.id] || [] }))
    .filter((entry) => entry.serialIds.length);
  return items.length ? { items } : {};
}

/**
 * The body for POST /orders/:orderNumber/status. Serials go with CONFIRMED,
 * a bank with DELIVERED, a note with any move.
 */
export function statusChangeBody(order, status, { note = '', picks = {}, bankId = '' } = {}) {
  const body = { status };
  const text = String(note || '').trim();
  if (text) body.note = text.slice(0, 500);
  if (status === 'CONFIRMED') Object.assign(body, serialPayload(order, picks));
  if (status === 'DELIVERED' && bankId) body.bankId = bankId;
  return body;
}

/** Cash still to collect on delivery for a cash-on-delivery order. */
export function codDue(order) {
  if (order?.paymentMethod !== 'COD') return 0;
  const due = Number(order.grandTotal || 0) - Number(order.amountPaid || 0);
  return due > 0 ? Math.round(due * 100) / 100 : 0;
}

/** The newest wallet or QR payment (cash on delivery rows are skipped). */
export function latestPayment(order) {
  const list = Array.isArray(order?.payments) ? order.payments : [];
  return [...list]
    .filter((payment) => payment?.provider !== 'cod')
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0] || null;
}

/** The QR payment waiting for staff to look at its screenshots, if any. */
export function paymentToReview(order) {
  const payment = latestPayment(order);
  if (!payment || payment.provider !== 'qr' || payment.status !== 'PENDING') return null;
  return Array.isArray(payment.receiptUrls) && payment.receiptUrls.length ? payment : null;
}

/** "Basantapur, Kathmandu, Bagmati" from the order's delivery address; a city named like its district shows once. */
export function shippingLine(shipping = {}) {
  const parts = [shipping?.area, shipping?.city, shipping?.district, shipping?.province]
    .map((part) => String(part || '').trim())
    .filter(Boolean);
  return parts
    .filter((part, index) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index)
    .join(', ');
}

/** The list query for GET /orders from the screen's filters. */
export function orderListQuery({ tab = '', q = '', from = '', to = '', page = 1, limit = 25 } = {}) {
  const review = tab === 'review';
  return {
    status: review ? '' : tab,
    review,
    q: String(q || '').trim(),
    from,
    to,
    page,
    limit,
  };
}

// ------------------------------------------------------------- storefront ---

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

export const THEME_FIELDS = Object.freeze([
  'logoUrl', 'logoDarkUrl', 'iconUrl', 'preset', 'colorMode', 'primaryColor', 'accentColor',
  'accentColorDark', 'heroEyebrow', 'heroTitle', 'heroSubtitle', 'heroImageUrl',
]);
export const CONTACT_FIELDS = Object.freeze(['phone', 'whatsapp', 'email', 'address', 'hours', 'mapUrl']);
export const SOCIAL_FIELDS = Object.freeze(['facebook', 'instagram', 'tiktok', 'youtube', 'viber']);
export const TRACKING_FIELDS = Object.freeze(['metaPixelId', 'tiktokPixelId', 'googleAnalyticsId']);
export const QR_FIELDS = Object.freeze(['provider', 'accountName', 'accountNumber', 'note']);
export const NE_TEXT_FIELDS = Object.freeze(['heroEyebrow', 'heroTitle', 'heroSubtitle']);
export const CATALOG_KINDS = Object.freeze(['general', 'electronics', 'fashion']);
export const COLOR_MODES = Object.freeze(['', 'light', 'dark', 'system']);
export const DEFAULT_TWO_RECEIPTS_ABOVE = 100000;
export const DEFAULT_RETURN_PATH = '/order/{orderNumber}';

const text = (value) => (value === null || value === undefined ? '' : String(value));
const pick = (source, fields) => Object.fromEntries(fields.map((field) => [field, text(source?.[field])]));

/** The storefront the server returns, as form fields. */
export function storefrontToForm(storefront) {
  const settings = storefront?.settings || {};
  const payments = settings.payments || {};
  const enabled = Array.isArray(payments.enabled) && payments.enabled.length ? payments.enabled : ['COD'];
  return {
    exists: Boolean(storefront?.id),
    slug: text(storefront?.slug),
    siteUrl: text(storefront?.siteUrl),
    domains: (Array.isArray(storefront?.domains) ? storefront.domains : []).join('\n'),
    isActive: storefront ? storefront.isActive === true : false,
    theme: pick(settings.theme, THEME_FIELDS),
    contact: pick(settings.contact, CONTACT_FIELDS),
    social: pick(settings.social, SOCIAL_FIELDS),
    tracking: pick(settings.tracking, TRACKING_FIELDS),
    googleClientId: text(settings.auth?.googleClientId),
    catalogKind: text(settings.catalog?.kind) || 'general',
    flatFee: text(settings.shipping?.flatFee ?? ''),
    freeAbove: text(settings.shipping?.freeAbove ?? ''),
    payments: enabled.map((method) => String(method).toUpperCase()),
    qr: { imageUrl: text(payments.qr?.imageUrl), ...pick(payments.qr, QR_FIELDS) },
    twoReceiptsAbove: text(payments.twoReceiptsAbove ?? ''),
    returnPath: text(payments.returnPath),
    ne: pick(settings.translations?.ne, NE_TEXT_FIELDS),
  };
}

const cleanSection = (values = {}) => Object.fromEntries(
  Object.entries(values).map(([key, value]) => [key, String(value ?? '').trim() || null]),
);

const moneyOrNull = (value) => {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  if (!raw) return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : raw;
};

/** Host names from what staff typed: one per line or comma, no https:// or path. */
export function cleanDomains(value) {
  return [...new Set(String(value || '')
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase()
      .replace(/^[a-z]+:\/\//, '')
      .replace(/[/?#].*$/, '')
      .replace(/:\d+$/, ''))
    .filter(Boolean))];
}

/**
 * Form fields back to the body PUT /storefront takes. Blank text sends null,
 * which removes the key on the server.
 */
export function storefrontFormToBody(form = {}) {
  const qr = cleanSection({ ...pick(form.qr, QR_FIELDS), imageUrl: form.qr?.imageUrl });
  return {
    slug: String(form.slug || '').trim().toLowerCase(),
    siteUrl: String(form.siteUrl || '').trim() || null,
    domains: cleanDomains(form.domains),
    isActive: form.isActive === true,
    settings: {
      theme: cleanSection(pick(form.theme, THEME_FIELDS)),
      contact: cleanSection(pick(form.contact, CONTACT_FIELDS)),
      social: cleanSection(pick(form.social, SOCIAL_FIELDS)),
      tracking: cleanSection(pick(form.tracking, TRACKING_FIELDS)),
      auth: { googleClientId: String(form.googleClientId || '').trim() || null },
      catalog: { kind: CATALOG_KINDS.includes(form.catalogKind) ? form.catalogKind : 'general' },
      shipping: { flatFee: moneyOrNull(form.flatFee) ?? 0, freeAbove: moneyOrNull(form.freeAbove) },
      payments: {
        enabled: PAYMENT_METHODS.filter((method) => (form.payments || []).includes(method)),
        qr,
        twoReceiptsAbove: moneyOrNull(form.twoReceiptsAbove),
        returnPath: String(form.returnPath || '').trim() || null,
      },
      translations: { ne: cleanSection(pick(form.ne, NE_TEXT_FIELDS)) },
    },
  };
}

/**
 * Checks the form before it is sent. Returns an i18n key under
 * onlineOrders.store.errors, or '' when fine.
 */
export function storefrontFormError(form = {}) {
  const slug = String(form.slug || '').trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug)) return 'slug';
  const siteUrl = String(form.siteUrl || '').trim();
  if (siteUrl && !/^https?:\/\/[^\s/]+\.[^\s]+/i.test(siteUrl)) return 'siteUrl';
  if (cleanDomains(form.domains).length > 10) return 'tooManyDomains';
  const enabled = PAYMENT_METHODS.filter((method) => (form.payments || []).includes(method));
  if (!enabled.length) return 'noPayment';
  for (const field of ['flatFee', 'freeAbove', 'twoReceiptsAbove']) {
    const value = moneyOrNull(form[field]);
    if (value !== null && (typeof value !== 'number' || value < 0)) return 'money';
  }
  const returnPath = String(form.returnPath || '').trim();
  if (returnPath && !returnPath.startsWith('/')) return 'returnPath';
  return '';
}

const STORE_ERROR_CODES = Object.freeze([
  'SLUG_TAKEN',
  'DOMAIN_TAKEN',
  'PAYMENTS_NOT_CONFIGURED',
  'STORAGE_NOT_CONFIGURED',
]);

/**
 * The text to show for a failed store request. Codes the shop owner can act on
 * (or should not see as server text) get our own words; others keep the server's.
 */
export function storeErrorText(err, t) {
  const code = err?.payload?.code || err?.code;
  if (STORE_ERROR_CODES.includes(code)) return t(`onlineOrders.store.errors.${code}`);
  return err?.payload?.message || err?.message || '';
}

/** "my-shop" from "My Shop!" — a starting slug from the business name. */
export function slugFromName(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

// --------------------------------------------------------- payment keys ---

/** The body PUT /payment-accounts/:provider takes. An empty secret keeps the saved one. */
export function paymentAccountBody(provider, form = {}) {
  const body = {
    mode: form.mode === 'live' ? 'live' : 'test',
    isEnabled: form.isEnabled === true,
  };
  const secret = String(form.secretKey || '').trim();
  if (secret) body.secretKey = secret;
  if (provider === 'esewa') {
    const code = String(form.productCode || '').trim();
    if (code) body.productCode = code;
  }
  return body;
}

// ----------------------------------------------------------- categories ---

/**
 * Categories in menu order with their depth: parents first, each followed
 * by its children (sorted by sortOrder, then name).
 */
export function categoryTree(categories = []) {
  const list = Array.isArray(categories) ? categories : [];
  const ids = new Set(list.map((category) => String(category.id)));
  const byParent = new Map();
  for (const category of list) {
    const parent = category.parentId && ids.has(String(category.parentId)) ? String(category.parentId) : '';
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(category);
  }
  const order = (a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0)
    || String(a.name || '').localeCompare(String(b.name || ''));
  const out = [];
  const seen = new Set();
  const walk = (parent, depth) => {
    for (const category of [...(byParent.get(parent) || [])].sort(order)) {
      const id = String(category.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ ...category, depth });
      walk(id, depth + 1);
    }
  };
  walk('', 0);
  // Anything caught in a loop still shows, at the top level.
  for (const category of list) {
    if (!seen.has(String(category.id))) out.push({ ...category, depth: 0 });
  }
  return out;
}

/** Ids of a category and everything inside it (it cannot move under these). */
export function categoryAndChildren(categories = [], id) {
  const out = new Set([String(id)]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const category of categories) {
      if (category.parentId && out.has(String(category.parentId)) && !out.has(String(category.id))) {
        out.add(String(category.id));
        grew = true;
      }
    }
  }
  return out;
}
