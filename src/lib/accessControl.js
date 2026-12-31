const PERMISSION_KEYS = [
  'dashboard',
  'inventory',
  'quickPos',
  'sales',
  'services',
  'purchases',
  'budgets',
  'quickExpenses',
  'parties',
  'tasks',
  'reports',
  'analytics',
  'settings',
  'staff',
  'banking',
  'tables',
  'orders',
  'billing',
  'kitchen',
  'frontDesk',
  'housekeeping',
  'attendance',
  'purchasePrice',
  'barcodes',
  'students',
  'studentAttendance',
  'goldLoans',
];

/**
 * Permissions only an owner (or platform admin) may give a staff member.
 * The staff editor reads `ownerOnly` from GET /api/staff/meta; this list is
 * only the fallback for when meta has not loaded or is from an older server.
 */
const DEFAULT_OWNER_ONLY_PERMISSION_KEYS = ['barcodes'];

const ACCESS_LEVELS = ['none', 'view', 'manage'];
const ACCESS_LEVEL_RANK = { none: 0, view: 1, manage: 2 };

/**
 * Modules that need at least inventory:view to function.
 * Granting any of these auto-grants inventory view; clearing inventory clears these.
 */
const INVENTORY_DEPENDENT_PERMISSION_KEYS = [
  'quickPos',
  'sales',
  'services',
  'purchases',
  'orders',
  'billing',
  'barcodes',
];

/**
 * Modules that pick or create a customer/supplier.
 * Granting manage auto-grants parties manage (create); view auto-grants parties view (select).
 */
const PARTY_DEPENDENT_PERMISSION_KEYS = [
  'quickPos',
  'sales',
  'services',
  'purchases',
  'billing',
];

const CAFE_PERMISSION_KEYS = new Set(['tables', 'orders', 'billing', 'kitchen']);
const HOTEL_PERMISSION_KEYS = new Set(['frontDesk', 'housekeeping']);
const STUDENT_PERMISSION_KEYS = new Set(['students', 'studentAttendance']);
const GOLD_LOAN_PERMISSION_KEYS = new Set(['goldLoans']);

/** Permission keys hidden from the staff permission editor unless cafe/hotel modules are on. */
const STAFF_PERMISSION_UI_HIDDEN_KEYS = new Set([
  'analytics',
  'tables',
  'orders',
  'billing',
  'kitchen',
  'frontDesk',
  'housekeeping',
  'students',
  'studentAttendance',
  'goldLoans',
]);

/** Preferred display order for the staff permission editor. */
const STAFF_PERMISSION_UI_ORDER = [
  'dashboard',
  'quickPos',
  'sales',
  'services',
  'inventory',
  'purchasePrice',
  'barcodes',
  'purchases',
  'quickExpenses',
  'parties',
  'tasks',
  'reports',
  'banking',
  'staff',
  'attendance',
  'settings',
  'tables',
  'orders',
  'billing',
  'kitchen',
  'frontDesk',
  'housekeeping',
  'students',
  'studentAttendance',
  'goldLoans',
];

export const STAFF_PERMISSION_UI_GROUPS = [
  { id: 'operations', keys: ['dashboard', 'quickPos', 'sales', 'services', 'inventory', 'purchases', 'quickExpenses', 'parties', 'tasks'] },
  { id: 'sensitive', keys: ['purchasePrice', 'barcodes'] },
  { id: 'finance', keys: ['reports', 'banking'] },
  { id: 'team', keys: ['staff', 'attendance', 'settings'] },
  { id: 'cafe', keys: ['tables', 'orders', 'billing', 'kitchen'] },
  { id: 'hotel', keys: ['frontDesk', 'housekeeping'] },
  { id: 'students', keys: ['students', 'studentAttendance'] },
  { id: 'goldLoans', keys: ['goldLoans'] },
];

const FEATURE_PERMISSION_MAP = {
  dashboard: 'dashboard',
  orders: 'orders',
  inventory: 'inventory',
  pos: 'quickPos',
  quickPos: 'quickPos',
  sales: 'sales',
  services: 'services',
  purchases: 'purchases',
  budgets: 'budgets',
  quickExpenses: 'quickExpenses',
  parties: 'parties',
  tasks: 'tasks',
  ledger: 'reports',
  reports: 'reports',
  analytics: 'reports',
  settings: 'settings',
  'general-settings': 'settings',
  categories: 'settings',
  units: 'settings',
  'order-attributes': 'settings',
  profile: 'settings',
  subscription: 'settings',
  account: 'settings',
  staff: 'staff',
  banks: 'banking',
  billing: 'billing',
  tables: 'tables',
  kitchen: 'kitchen',
  frontDesk: 'frontDesk',
  rooms: 'frontDesk',
  housekeeping: 'housekeeping',
  hotel: 'frontDesk',
  attendance: 'attendance',
  purchasePrice: 'purchasePrice',
  barcodes: 'barcodes',
  students: 'students',
  studentAttendance: 'studentAttendance',
  goldLoans: 'goldLoans',
  // Online store add-on: website orders become sales, so the server checks
  // the Sales permission for them.
  onlineOrders: 'sales',
};

const SUBSCRIPTION_FEATURE_ALIASES = {
  quickPos: 'sales',
  pos: 'sales',
  purchasePrice: 'inventory',
  // The barcode generator is part of the Inventory menu for the client.
  barcodes: 'inventory',
  analytics: 'reports',
  ledger: 'reports',
  banking: 'banks',
  kitchen: 'orders',
  frontDesk: 'services',
  housekeeping: 'services',
  hotel: 'services',
  rooms: 'services',
  // The students add-on is switched on per business by a platform admin;
  // plans do not gate it separately.
  students: 'services',
  studentAttendance: 'services',
  // The online store add-on is switched on per business; its orders become
  // sales, so the plan's sales feature covers it.
  onlineOrders: 'sales',
  // The gold loans add-on is switched on per business by a platform admin;
  // plans do not gate it separately, it only needs the app to be usable.
  goldLoans: 'dashboard',
};

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function pickString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return '';
}

export function isElevatedAccessRole(role = '') {
  return role === 'owner' || role === 'admin' || role === 'super_admin';
}

export function normalizeAccessLevel(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return ACCESS_LEVELS.includes(normalized) ? normalized : 'none';
}

function accessLevelRank(level) {
  return ACCESS_LEVEL_RANK[normalizeAccessLevel(level)] ?? 0;
}

export function maxAccessLevel(...levels) {
  return levels.reduce((highest, level) => (
    accessLevelRank(level) > accessLevelRank(highest) ? normalizeAccessLevel(level) : highest
  ), 'none');
}

export function getInventoryDependentPermissionKeys() {
  return [...INVENTORY_DEPENDENT_PERMISSION_KEYS];
}

export function getPartyDependentPermissionKeys() {
  return [...PARTY_DEPENDENT_PERMISSION_KEYS];
}

export function hasInventoryDependentAccess(permissions) {
  const source = normalizePermissionMap(permissions);
  return INVENTORY_DEPENDENT_PERMISSION_KEYS.some(
    (key) => normalizeAccessLevel(source[key]) !== 'none'
  );
}

export function hasPartyDependentAccess(permissions) {
  const source = asObject(permissions) || {};
  return PARTY_DEPENDENT_PERMISSION_KEYS.some(
    (key) => normalizeAccessLevel(source[key]) !== 'none'
  );
}

export function getRequiredPartiesAccessLevel(permissions) {
  const source = asObject(permissions) || {};
  let required = 'none';

  for (const key of PARTY_DEPENDENT_PERMISSION_KEYS) {
    const level = normalizeAccessLevel(source[key]);
    if (level !== 'none') required = 'view';
  }

  return required;
}

/**
 * Standard staff permission rows. Cafe/hotel modules stay hidden unless those modules are on.
 */
export function getStaffPermissionUiFeatures(features = [], {
  includeCafeModules = false,
  includeHotelModules = false,
  includeStudentModules = false,
  includeGoldLoanModules = false,
} = {}) {
  const byKey = new Map();

  (Array.isArray(features) ? features : []).forEach((feature) => {
    const rawKey = String(feature?.key || '').trim();
    if (!rawKey) return;

    let permissionKey = getPermissionKeyForFeature(rawKey) || rawKey;
    if (permissionKey === 'analytics' || rawKey === 'analytics') {
      permissionKey = 'reports';
    }
    if (rawKey === 'ledger') {
      permissionKey = 'reports';
    }

    const isCafeKey = CAFE_PERMISSION_KEYS.has(permissionKey) || CAFE_PERMISSION_KEYS.has(rawKey);
    const isHotelKey = HOTEL_PERMISSION_KEYS.has(permissionKey) || HOTEL_PERMISSION_KEYS.has(rawKey);
    const isStudentKey = STUDENT_PERMISSION_KEYS.has(permissionKey) || STUDENT_PERMISSION_KEYS.has(rawKey);
    const isGoldLoanKey = GOLD_LOAN_PERMISSION_KEYS.has(permissionKey) || GOLD_LOAN_PERMISSION_KEYS.has(rawKey);
    const allowHidden = (includeCafeModules && isCafeKey)
      || (includeHotelModules && isHotelKey)
      || (includeStudentModules && isStudentKey)
      || (includeGoldLoanModules && isGoldLoanKey);
    if (
      (STAFF_PERMISSION_UI_HIDDEN_KEYS.has(permissionKey) || STAFF_PERMISSION_UI_HIDDEN_KEYS.has(rawKey))
      && !allowHidden
    ) {
      return;
    }

    if (byKey.has(permissionKey)) return;

    byKey.set(permissionKey, {
      key: permissionKey,
      label: permissionKey === 'reports'
        ? (pickString(feature.label).toLowerCase().includes('report')
          ? pickString(feature.label, 'Reports')
          : 'Reports')
        : pickString(feature.label, permissionKey),
      description: pickString(feature.description),
      ownerOnly: feature.ownerOnly === true,
    });
  });

  const ordered = STAFF_PERMISSION_UI_ORDER
    .map((key) => byKey.get(key))
    .filter(Boolean);

  const extras = [...byKey.keys()]
    .filter((key) => !STAFF_PERMISSION_UI_ORDER.includes(key))
    .map((key) => byKey.get(key))
    .filter(Boolean);

  return [...ordered, ...extras];
}

export function groupStaffPermissionUiFeatures(features = []) {
  const remaining = new Map((features || []).map((feature) => [feature.key, feature]));
  const groups = STAFF_PERMISSION_UI_GROUPS
    .map((group) => ({
      id: group.id,
      features: group.keys.map((key) => remaining.get(key)).filter(Boolean),
    }))
    .filter((group) => group.features.length);

  groups.forEach((group) => {
    group.features.forEach((feature) => remaining.delete(feature.key));
  });

  const extras = [...remaining.values()];
  if (extras.length) {
    groups.push({ id: 'more', features: extras });
  }

  return groups;
}

/**
 * Keep permission maps consistent with inventory and party dependencies.
 * Any sales/POS/services/purchases/billing access ⇒ inventory view and parties access.
 */
export function enforcePermissionDependencies(permissions) {
  const next = normalizePermissionMap(permissions);

  if (hasInventoryDependentAccess(next) && normalizeAccessLevel(next.inventory) === 'none') {
    next.inventory = 'view';
  }

  const requiredParties = getRequiredPartiesAccessLevel(next);
  if (accessLevelRank(next.parties) < accessLevelRank(requiredParties)) {
    next.parties = requiredParties;
  }

  return next;
}

/**
 * Apply a single permission change, then re-enforce inventory and party dependencies.
 * Clearing inventory or parties explicitly also clears dependent modules.
 */
export function applyPermissionChange(permissions, permissionKey, level) {
  const key = String(permissionKey || '').trim();
  const next = {
    ...normalizePermissionMap(permissions),
  };

  if (!PERMISSION_KEYS.includes(key)) {
    return enforcePermissionDependencies(next);
  }

  next[key] = normalizeAccessLevel(level);

  if (key === 'reports') {
    next.analytics = next.reports;
  }
  if (key === 'analytics') {
    next.reports = next.analytics;
  }

  if (key === 'inventory' && next.inventory === 'none') {
    INVENTORY_DEPENDENT_PERMISSION_KEYS.forEach((dependentKey) => {
      next[dependentKey] = 'none';
    });
    return enforcePermissionDependencies(next);
  }

  if (key === 'parties' && next.parties === 'none') {
    PARTY_DEPENDENT_PERMISSION_KEYS.forEach((dependentKey) => {
      next[dependentKey] = 'none';
    });
    return enforcePermissionDependencies(next);
  }

  return enforcePermissionDependencies(next);
}

export function normalizePermissionMap(permissions) {
  const source = asObject(permissions) || {};

  const normalized = PERMISSION_KEYS.reduce((accumulator, key) => {
    accumulator[key] = normalizeAccessLevel(source[key]);
    return accumulator;
  }, {});

  const sourceHasAnyPermission = Object.keys(source).some((key) => (
    PERMISSION_KEYS.includes(key) || key === 'analytics'
  ));

  if (sourceHasAnyPermission) {
    if (!Object.prototype.hasOwnProperty.call(source, 'quickPos')) {
      normalized.quickPos = maxAccessLevel(source.sales, source.billing);
    }
    if (!Object.prototype.hasOwnProperty.call(source, 'attendance')) {
      normalized.attendance = 'manage';
    }
    if (!Object.prototype.hasOwnProperty.call(source, 'purchasePrice')) {
      const sourceInventory = Object.prototype.hasOwnProperty.call(source, 'inventory')
        ? normalizeAccessLevel(source.inventory)
        : 'none';
      const sourcePurchases = Object.prototype.hasOwnProperty.call(source, 'purchases')
        ? normalizeAccessLevel(source.purchases)
        : 'none';
      if (sourceInventory === 'manage' || sourcePurchases === 'manage') {
        normalized.purchasePrice = 'manage';
      } else if (sourceInventory !== 'none' || sourcePurchases !== 'none') {
        normalized.purchasePrice = 'view';
      } else {
        normalized.purchasePrice = 'none';
      }
    }
  }

  // Reports is the single permission. Legacy analytics-only maps inherit reports.
  // If reports is present, it wins so owners can turn reports off.
  if (Object.prototype.hasOwnProperty.call(source, 'reports')) {
    normalized.analytics = normalized.reports;
  } else if (Object.prototype.hasOwnProperty.call(source, 'analytics')) {
    normalized.reports = maxAccessLevel(normalized.reports, source.analytics);
    normalized.analytics = normalized.reports;
  } else {
    normalized.analytics = normalized.reports;
  }
  return normalized;
}

export function buildEmptyPermissionMap() {
  return normalizePermissionMap({});
}

export function normalizeAccessControl(accessControl, fallback = {}) {
  const source = asObject(accessControl);
  const fallbackSource = asObject(fallback);

  if (!source && !fallbackSource) return null;

  const categorySource = asObject(source?.category) || asObject(fallbackSource?.category);

  return {
    membershipId: pickString(source?.membershipId, fallbackSource?.membershipId) || null,
    businessId: pickString(source?.businessId, fallbackSource?.businessId) || null,
    role: pickString(source?.role, fallbackSource?.role) || null,
    joinedAt: pickString(source?.joinedAt, fallbackSource?.joinedAt) || null,
    updatedAt: pickString(source?.updatedAt, fallbackSource?.updatedAt) || null,
    staffCategory: pickString(source?.staffCategory, fallbackSource?.staffCategory) || null,
    category: categorySource
      ? {
        key: pickString(categorySource.key) || null,
        label: pickString(categorySource.label) || null,
        description: pickString(categorySource.description) || null,
      }
      : null,
    jobTitle: pickString(source?.jobTitle, fallbackSource?.jobTitle) || null,
    permissions: enforcePermissionDependencies(
      source?.permissions ?? fallbackSource?.permissions ?? null
    ),
  };
}

export function getPermissionKeyForFeature(featureKey = '') {
  return FEATURE_PERMISSION_MAP[featureKey] || null;
}

export function getSubscriptionFeatureKey(featureKey = '') {
  const permissionKey = getPermissionKeyForFeature(featureKey) || String(featureKey || '').trim();
  return SUBSCRIPTION_FEATURE_ALIASES[permissionKey] || permissionKey;
}

export function getNavItemPermissionKey(item = {}) {
  const route = String(item?.route || '');
  if (route.includes('/pos')) return 'quickPos';
  if (item?.key === 'sales' && route.includes('/billing')) return 'billing';
  if (item?.key === 'profile' || route.includes('/profile')) return 'profile';
  return getPermissionKeyForFeature(item?.key) || item?.key || '';
}

export function isOwnStaffMembership(accessControl, membershipId) {
  const ownId = String(accessControl?.membershipId || '').trim();
  const requested = String(membershipId || '').trim();
  return Boolean(ownId && requested && ownId === requested);
}

export function withOwnProfileNavItem(items = [], { role, membershipId, label = 'Profile' } = {}) {
  if (role !== 'staff' || !String(membershipId || '').trim()) {
    return Array.isArray(items) ? [...items] : [];
  }

  const next = (Array.isArray(items) ? items : []).filter(
    (item) => item?.key !== 'profile' && item?.key !== 'staff-salary',
  );
  const profileItem = { key: 'profile', label, route: '/app/profile' };
  const settingsIdx = next.findIndex((item) => item?.key === 'settings');
  if (settingsIdx >= 0) next.splice(settingsIdx, 0, profileItem);
  else next.push(profileItem);
  return next;
}

export function expandNavigationForPermissions(items = [], canView) {
  const navigation = Array.isArray(items) ? [...items] : [];
  const hasPos = navigation.some((item) => String(item?.route || '').includes('/pos'));
  const hasSalesList = navigation.some((item) => {
    const route = String(item?.route || '');
    return route.includes('/sales') && !route.includes('/pos');
  });

  if (!hasPos && canView('quickPos')) {
    const salesIndex = navigation.findIndex((item) => item?.key === 'sales');
    const posItem = { key: 'quickPos', label: 'Quick POS', route: '/app/pos' };
    if (salesIndex >= 0) navigation.splice(salesIndex, 0, posItem);
    else navigation.push(posItem);
  }

  if (!hasSalesList && canView('sales')) {
    const posIndex = navigation.findIndex((item) => String(item?.route || '').includes('/pos'));
    const salesItem = { key: 'sales', label: 'Sales', route: '/app/sales' };
    if (posIndex >= 0) navigation.splice(posIndex + 1, 0, salesItem);
    else navigation.push(salesItem);
  }

  return navigation;
}

export function getFeatureAccessLevel(accessControl, featureKey, fallbackRole = '') {
  if (isElevatedAccessRole(fallbackRole) || isElevatedAccessRole(accessControl?.role)) {
    return 'manage';
  }

  const permissionKey = getPermissionKeyForFeature(featureKey);
  if (!permissionKey) return null;

  const permissions = accessControl?.permissions;
  if (!permissions || typeof permissions !== 'object') return null;

  const level = normalizeAccessLevel(permissions[permissionKey]);

  // Sales/POS/services (and related) cannot work without inventory view.
  if (
    level !== 'none'
    && INVENTORY_DEPENDENT_PERMISSION_KEYS.includes(permissionKey)
    && normalizeAccessLevel(permissions.inventory) === 'none'
  ) {
    return 'none';
  }

  // Sales/POS/services/purchases cannot look up or create a party without parties access.
  if (
    level !== 'none'
    && PARTY_DEPENDENT_PERMISSION_KEYS.includes(permissionKey)
    && normalizeAccessLevel(permissions.parties) === 'none'
  ) {
    return 'none';
  }

  return level;
}

export function canViewFeature(accessControl, featureKey, fallbackRole = '') {
  const level = getFeatureAccessLevel(accessControl, featureKey, fallbackRole);
  return level === null ? null : level !== 'none';
}

export function canManageFeature(accessControl, featureKey, fallbackRole = '') {
  const level = getFeatureAccessLevel(accessControl, featureKey, fallbackRole);
  return level === null ? null : level === 'manage';
}

/** Drop the students add-on keys, so shops without it send the same payload as before. */
export function omitStudentPermissions(permissions) {
  const source = asObject(permissions);
  if (!source) return permissions;
  const next = { ...source };
  STUDENT_PERMISSION_KEYS.forEach((key) => { delete next[key]; });
  return next;
}

/** Drop the gold loans add-on key, so shops without it send the same payload as before. */
export function omitGoldLoanPermissions(permissions) {
  const source = asObject(permissions);
  if (!source) return permissions;
  const next = { ...source };
  GOLD_LOAN_PERMISSION_KEYS.forEach((key) => { delete next[key]; });
  return next;
}

/**
 * Permission keys only an owner may change. Uses `ownerOnly` from
 * /api/staff/meta features; falls back to the known list when meta has none.
 */
export function getOwnerOnlyPermissionKeys(features) {
  const list = Array.isArray(features) ? features : [];
  const fromMeta = list
    .filter((feature) => feature?.ownerOnly === true && feature?.key)
    .map((feature) => getPermissionKeyForFeature(feature.key) || String(feature.key));
  return [...new Set([...fromMeta, ...DEFAULT_OWNER_ONLY_PERMISSION_KEYS])];
}

/** Whether this role may change owner-only permissions (owner or platform admin). */
export function canGrantOwnerOnlyPermissions(role = '') {
  return isElevatedAccessRole(role);
}

/** Set owner-only permissions to none, e.g. in a staff category preset. */
export function clearOwnerOnlyPermissions(permissions, ownerOnlyKeys = DEFAULT_OWNER_ONLY_PERMISSION_KEYS) {
  const source = asObject(permissions);
  if (!source) return permissions;
  const next = { ...source };
  ownerOnlyKeys.forEach((key) => { next[key] = 'none'; });
  return next;
}

/** Drop owner-only permissions from a payload a non-owner sends; the server keeps the old value. */
export function omitOwnerOnlyPermissions(permissions, ownerOnlyKeys = DEFAULT_OWNER_ONLY_PERMISSION_KEYS) {
  const source = asObject(permissions);
  if (!source) return permissions;
  const next = { ...source };
  ownerOnlyKeys.forEach((key) => { delete next[key]; });
  return next;
}

export function isOwnerOnlyPermissionKey(key) {
  return DEFAULT_OWNER_ONLY_PERMISSION_KEYS.includes(String(key || ''));
}

export function getManagedFeatureKeys() {
  return [...PERMISSION_KEYS];
}
