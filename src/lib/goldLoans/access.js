/**
 * Gate for the Gold loans add-on (`gold_loan`).
 *
 * A platform admin switches it on per business; the business profile then
 * carries `modules.goldLoans: true` and a `goldLoans` nav item. Shops without
 * it must never see a gold-loan screen, tab or setting, nor call
 * /api/gold-loans.
 */

export const GOLD_LOANS_MODULE = 'goldLoans';
export const GOLD_LOANS_PERMISSION = 'goldLoans';
export const GOLD_LOANS_NAV_ITEM = Object.freeze({
  key: 'goldLoans',
  label: 'Gold loans',
  route: '/app/gold-loans',
});

// A 403 ADDON_REQUIRED means the add-on was switched off while the app was
// open. Hide everything until the business profile loads again: the profile
// object seen at that moment is remembered, and the add-on counts as off
// while the profile still looks exactly like it.
let addonGoneSignature = null;
let addonGoneVersion = 0;
const listeners = new Set();

function profileSignature(profile) {
  try {
    return JSON.stringify(profile ?? null);
  } catch {
    return String(Date.now());
  }
}

export function markGoldLoansAddonGone(profile) {
  addonGoneSignature = profileSignature(profile);
  addonGoneVersion += 1;
  listeners.forEach((listener) => listener());
}

/** Changes each time the add-on is found switched off, for memo keys. */
export function getGoldLoansAddonVersion() {
  return addonGoneVersion;
}

export function subscribeGoldLoansAddon(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Only for tests. */
export function resetGoldLoansAddonGone() {
  addonGoneSignature = null;
  addonGoneVersion += 1;
  listeners.forEach((listener) => listener());
}

export function hasGoldLoansAddon(profile) {
  if (!profile) return false;
  if (profile.modules?.[GOLD_LOANS_MODULE] !== true) return false;
  if (addonGoneSignature !== null && addonGoneSignature === profileSignature(profile)) return false;
  return true;
}

/**
 * Add the Gold loans nav item just before Settings when the add-on is on,
 * and drop any stale one when it is off.
 */
export function withGoldLoansNavItem(navigation = [], profile) {
  const list = Array.isArray(navigation) ? navigation.filter(Boolean) : [];
  const without = list.filter((item) => item?.key !== GOLD_LOANS_NAV_ITEM.key);
  if (!hasGoldLoansAddon(profile)) return without;
  // Nothing to change when the server already sent the item.
  if (without.length !== list.length) return list;

  const settingsIndex = without.findIndex((entry) => entry?.key === 'settings');
  const item = { ...GOLD_LOANS_NAV_ITEM };
  if (settingsIndex < 0) return [...without, item];
  return [...without.slice(0, settingsIndex), item, ...without.slice(settingsIndex)];
}

/** What the signed-in person may do. `canView` / `canManage` come from useAuth(). */
export function getGoldLoanAccess(canView, canManage) {
  const view = Boolean(canView?.(GOLD_LOANS_PERMISSION));
  const manage = view && Boolean(canManage?.(GOLD_LOANS_PERMISSION));
  return { canView: view, canManage: manage };
}

export function isAddonRequiredError(error) {
  return error?.status === 403 && error?.payload?.code === 'ADDON_REQUIRED';
}

/** The backend's own words for 400/403/404/409, as they are. */
export function goldLoanErrorText(error, fallback = 'Request failed') {
  const message = error?.payload?.message || error?.message || fallback;
  return String(message || fallback);
}
