import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getGoldLoanAccess,
  hasGoldLoansAddon,
  markGoldLoansAddonGone,
  resetGoldLoansAddonGone,
  withGoldLoansNavItem,
} from './access.js';
import {
  estimateItemValue,
  formatTolaLal,
  gramsToTolaLal,
  loanToValuePercent,
  principalLeft,
  voidableTransactionId,
} from './format.js';
import { previewSplit } from '../../components/goldLoans/useLoanQuote.js';
import { addMonthsISO } from '../../components/goldLoans/LoanActionDialogs.jsx';
import { getNavigationForBusinessType } from '../business/businessTypeConfig.js';
import { moneyEntryPath } from '../accounts/billPayments.js';
import {
  getFeatureAccessLevel,
  getStaffPermissionUiFeatures,
  normalizePermissionMap,
  omitGoldLoanPermissions,
} from '../accessControl.js';
import { api, clearApiCache, invalidateApiCache } from '../api.js';
import { setBusinessId, setToken } from '../storage.js';

const NAV = [
  { key: 'dashboard', label: 'Dashboard', route: '/app' },
  { key: 'inventory', label: 'Items', route: '/app/inventory' },
  { key: 'parties', label: 'Parties', route: '/app/parties' },
  { key: 'reports', label: 'Reports', route: '/app/reports' },
  { key: 'settings', label: 'Settings', route: '/app/settings' },
];
const GOLD_ITEM = { key: 'goldLoans', label: 'Gold loans', route: '/app/gold-loans' };
const withAddon = { type: 'jewellery', modules: { goldLoans: true }, addons: ['gold_loan'] };
const withoutAddon = { type: 'jewellery', modules: { students: false }, addons: [] };

afterEach(() => resetGoldLoansAddonGone());

describe('gold loans add-on gate', () => {
  it('is off unless the profile has the goldLoans module', () => {
    expect(hasGoldLoansAddon(null)).toBe(false);
    expect(hasGoldLoansAddon(withoutAddon)).toBe(false);
    expect(hasGoldLoansAddon({ addons: ['gold_loan'], modules: {} })).toBe(false);
    expect(hasGoldLoansAddon(withAddon)).toBe(true);
  });

  it('stays hidden after ADDON_REQUIRED until the profile loads again', () => {
    const profile = { ...withAddon };
    markGoldLoansAddonGone(profile);
    expect(hasGoldLoansAddon(profile)).toBe(false);
    // The same profile read back from the cache is still hidden.
    expect(hasGoldLoansAddon(JSON.parse(JSON.stringify(profile)))).toBe(false);
    // A freshly loaded profile that differs decides again.
    expect(hasGoldLoansAddon({ ...withAddon, updatedAt: 'later' })).toBe(true);
  });

  it('leaves the menu of a shop without the add-on exactly as it was', () => {
    const before = getNavigationForBusinessType(NAV, withoutAddon);
    expect(before.some((item) => item.key === 'goldLoans')).toBe(false);
    // A stale item from an old profile is dropped too.
    const stale = getNavigationForBusinessType([...NAV.slice(0, 4), GOLD_ITEM, NAV[4]], withoutAddon);
    expect(stale.map((item) => item.key)).toEqual(before.map((item) => item.key));
  });

  it('puts the item just before Settings when the add-on is on', () => {
    const keys = withGoldLoansNavItem(NAV, withAddon).map((item) => item.key);
    expect(keys.slice(-2)).toEqual(['goldLoans', 'settings']);
    // The server's own item is kept, not doubled.
    const fromServer = [...NAV.slice(0, 4), GOLD_ITEM, NAV[4]];
    expect(withGoldLoansNavItem(fromServer, withAddon)).toEqual(fromServer);
  });

  it('gives view-only staff no manage rights', () => {
    const levels = { goldLoans: 'view' };
    const canView = (key) => Boolean(levels[key]);
    const canManage = (key) => levels[key] === 'manage';
    expect(getGoldLoanAccess(canView, canManage)).toEqual({ canView: true, canManage: false });
    expect(getGoldLoanAccess(() => true, () => true)).toEqual({ canView: true, canManage: true });
    expect(getGoldLoanAccess(() => false, () => true)).toEqual({ canView: false, canManage: false });
  });
});

describe('goldLoans staff permission', () => {
  it('reads the level a staff member was given; owners have everything', () => {
    const staff = { role: 'staff', permissions: normalizePermissionMap({ goldLoans: 'view', dashboard: 'view' }) };
    expect(getFeatureAccessLevel(staff, 'goldLoans', 'staff')).toBe('view');
    const none = { role: 'staff', permissions: normalizePermissionMap({ dashboard: 'view' }) };
    expect(getFeatureAccessLevel(none, 'goldLoans', 'staff')).toBe('none');
    expect(getFeatureAccessLevel(null, 'goldLoans', 'owner')).toBe('manage');
  });

  it('is hidden from the staff editor and left out of the save without the add-on', () => {
    const features = [{ key: 'dashboard', label: 'Dashboard' }, { key: 'goldLoans', label: 'Gold loans' }];
    expect(getStaffPermissionUiFeatures(features).map((f) => f.key)).toEqual(['dashboard']);
    expect(getStaffPermissionUiFeatures(features, { includeGoldLoanModules: true }).map((f) => f.key))
      .toEqual(['dashboard', 'goldLoans']);
    const map = normalizePermissionMap({ sales: 'manage' });
    expect(map.goldLoans).toBe('none');
    expect(omitGoldLoanPermissions(map)).not.toHaveProperty('goldLoans');
  });
});

describe('weights and display', () => {
  it('shows grams as tola and lal (1 tola = 11.6638 g = 100 lal)', () => {
    expect(gramsToTolaLal(23.3276)).toEqual({ tola: 2, lal: 0 });
    expect(gramsToTolaLal(11.6638 * 1.25)).toEqual({ tola: 1, lal: 25 });
    expect(formatTolaLal(5.8319)).toBe('50 lal');
    expect(formatTolaLal(11.6638)).toBe('1 tola');
  });

  it('estimates a piece’s value from net weight × rate per tola, as the server does', () => {
    expect(estimateItemValue(23.3276076, 150000)).toBe(300000);
    expect(estimateItemValue(23.3276, 150000)).toBe(299999.9);
    expect(estimateItemValue('', 150000)).toBe(0);
    expect(loanToValuePercent(100000, 300000)).toBe(33.3);
    expect(loanToValuePercent(100000, 0)).toBeNull();
  });

  it('principal left is principal plus renewed interest', () => {
    expect(principalLeft({ principal: 70000, capitalised: 0 })).toBe(70000);
    expect(principalLeft({ principal: 70000, capitalised: 1400.5 })).toBe(71400.5);
    expect(principalLeft(null)).toBe(0);
  });

  it('only the newest entry that is not void can be voided', () => {
    const rows = [
      { id: 'a', txDate: '2026-10-16', createdAt: '2026-10-16T05:00:00Z' },
      { id: 'b', txDate: '2026-11-30', createdAt: '2026-11-30T05:00:00Z' },
      { id: 'c', txDate: '2026-12-30', createdAt: '2026-12-30T05:00:00Z', voidedAt: '2026-12-30T06:00:00Z' },
    ];
    expect(voidableTransactionId(rows)).toBe('b');
    expect(voidableTransactionId([])).toBeNull();
  });

  it('a renewal’s new due date is the same day the server picks', () => {
    expect(addMonthsISO('2026-12-30', 12)).toBe('2027-12-30');
    expect(addMonthsISO('2027-01-31', 1)).toBe('2027-02-28');
  });
});

describe('the worked example', () => {
  // 1,00,000 given 75 days back at 2%/month; quote on day 45 shows 3,000 interest.
  const dayFortyFive = { asOf: '2026-11-30', interestDue: 3000, capitalised: 0, principal: 100000, totalDue: 103000 };

  it('a 33,000 payment pays 3,000 interest and 30,000 principal', () => {
    expect(previewSplit(dayFortyFive, 33000)).toEqual({ interestPart: 3000, capitalisedPart: 0, principalPart: 30000, over: 0 });
  });

  it('pays renewed interest before principal, and interest only stops at the interest', () => {
    const renewed = { interestDue: 500, capitalised: 1000, principal: 10000, totalDue: 11500 };
    expect(previewSplit(renewed, 2000)).toEqual({ interestPart: 500, capitalisedPart: 1000, principalPart: 500, over: 0 });
    expect(previewSplit(renewed, 400, true)).toEqual({ interestPart: 400, capitalisedPart: 0, principalPart: 0, over: 0 });
    expect(previewSplit(renewed, 0)).toBeNull();
  });
});

describe('Day Book and bank rows from gold loans', () => {
  it('open the loan by its number; other rows open as before', () => {
    expect(moneyEntryPath({ source: 'gold_loan', sourceId: 'tx-1', invoiceNo: 'GL-0007' })).toBe('/app/gold-loans?loanNo=GL-0007');
    expect(moneyEntryPath({ source: 'gold_loan', sourceId: 'tx-1', loanId: 'loan-1', invoiceNo: 'GL-0007' })).toBe('/app/gold-loans/loan-1');
    expect(moneyEntryPath({ source: 'gold_loan', sourceId: 'tx-1' })).toBeNull();
    expect(moneyEntryPath({ source: 'sale', sourceId: 's-1' })).toBe('/app/bills/sale/s-1?tab=payments');
    expect(moneyEntryPath({ source: 'staff', sourceId: 'r-1' })).toBeNull();
  });
});

function jsonResponse(body, status = 200) {
  return { ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body };
}

describe('gold loan API calls', () => {
  beforeEach(() => {
    clearApiCache();
    localStorage.clear();
    setToken('t');
    setBusinessId('b');
  });

  it('sends the Idempotency-Key and saves a double-clicked payment once', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    globalThis.fetch = vi.fn(async () => {
      await gate;
      return jsonResponse({ split: { amount: 33000 } }, 201);
    });
    const body = { amount: 33000, date: '2026-11-30', paymentMethod: 'bank', bankId: 'bank-1', interestOnly: false };
    const first = api.payGoldLoan('loan-1', body, { idempotencyKey: 'key-12345678' });
    const second = api.payGoldLoan('loan-1', { ...body }, { idempotencyKey: 'key-12345678' });
    release();
    await Promise.all([first, second]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = globalThis.fetch.mock.calls[0];
    expect(url).toMatch(/\/api\/gold-loans\/loan-1\/payments$/);
    expect(options.method).toBe('POST');
    expect(options.headers['Idempotency-Key']).toBe('key-12345678');
    expect(options.headers['x-business-id']).toBe('b');
    expect(options.headers.Authorization).toBe('Bearer t');
  });

  it('every money save sends a key', async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({}, 201));
    await api.createGoldLoan({ amount: 1 }, { idempotencyKey: 'k-create-1' });
    await api.topUpGoldLoan('l', { amount: 1 }, { idempotencyKey: 'k-topup-1' });
    await api.renewGoldLoan('l', { termMonths: 12 }, { idempotencyKey: 'k-renew-1' });
    await api.closeGoldLoan('l', { amount: 1 }, { idempotencyKey: 'k-close-1' });
    await api.voidGoldLoanEntry('l', 'tx', { reason: 'typo' }, { idempotencyKey: 'k-void-1' });
    const keys = globalThis.fetch.mock.calls.map(([, options]) => options.headers['Idempotency-Key']);
    expect(keys).toEqual(['k-create-1', 'k-topup-1', 'k-renew-1', 'k-close-1', 'k-void-1']);
  });

  it('a loan payment makes the Day Book, banks, dashboard and reports load fresh', async () => {
    globalThis.fetch = vi.fn(async (url) => jsonResponse({ url }));
    await api.dayBookReport({ from: '2026-12-30', to: '2026-12-30' });
    await api.dayBookReport({ from: '2026-12-30', to: '2026-12-30' });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    await api.payGoldLoan('loan-1', { amount: 10 }, { idempotencyKey: 'k-pay-2' });
    await api.dayBookReport({ from: '2026-12-30', to: '2026-12-30' });
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    invalidateApiCache(['day-book']);
  });
});
