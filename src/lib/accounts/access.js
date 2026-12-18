import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../auth.jsx';

export const COST_HIDDEN = 'COST_HIDDEN';
export const FEATURE_DISABLED = 'FEATURE_DISABLED';

export function getReportErrorCode(error) {
  const payload = error?.payload || {};
  return String(payload.code || payload.errorCode || payload.error?.code || '').trim().toUpperCase();
}

/**
 * The text to show for a failed report request. A 400 or 403 carries the
 * backend's own sentence, which is shown as it is.
 */
export function getReportErrorMessage(error, fallback = '') {
  return error?.payload?.message || error?.message || fallback;
}

/*
 * What the server has told us this session: a 403 COST_HIDDEN or
 * FEATURE_DISABLED. Kept per business for the tab's lifetime, so the menu stops
 * offering a report the server has already refused.
 */
const STORAGE_PREFIX = 'mms_accounts_report_blocks:';
const listeners = new Set();
const memory = new Map();
const EMPTY_BLOCKS = Object.freeze({ costHidden: false, featureDisabled: false });

function readBlocks(businessId) {
  const key = businessId || 'default';
  if (memory.has(key)) return memory.get(key);
  let blocks = EMPTY_BLOCKS;
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      blocks = Object.freeze({
        costHidden: parsed?.costHidden === true,
        featureDisabled: parsed?.featureDisabled === true,
      });
    }
  } catch {
    blocks = EMPTY_BLOCKS;
  }
  memory.set(key, blocks);
  return blocks;
}

export function rememberReportBlock(businessId, error) {
  const code = typeof error === 'string' ? error : getReportErrorCode(error);
  if (code !== COST_HIDDEN && code !== FEATURE_DISABLED) return false;
  const key = businessId || 'default';
  const current = readBlocks(key);
  const next = Object.freeze({
    ...current,
    ...(code === COST_HIDDEN ? { costHidden: true } : {}),
    ...(code === FEATURE_DISABLED ? { featureDisabled: true } : {}),
  });
  if (next.costHidden === current.costHidden && next.featureDisabled === current.featureDisabled) return true;
  memory.set(key, next);
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(next));
  } catch {
    // Memory alone still hides the entries for this tab.
  }
  listeners.forEach((listener) => listener());
  return true;
}

export function clearReportBlocks() {
  memory.clear();
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith(STORAGE_PREFIX))
      .forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // nothing stored
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Which accounts reports a person may open. Statements and the purchases side
 * of Item × Party show cost prices, so they also need `purchasePrice` view.
 */
export function getAccountsReportAccess({ canViewReports, canViewCost, blocks = EMPTY_BLOCKS }) {
  const reports = Boolean(canViewReports) && !blocks.featureDisabled;
  const cost = reports && Boolean(canViewCost) && !blocks.costHidden;
  return {
    reports,
    statements: cost,
    itemParty: reports,
    itemPartyPurchases: cost,
    payments: reports,
    any: reports,
  };
}

export function useAccountsReportBlocks() {
  const { businessId } = useAuth();
  const getSnapshot = useCallback(() => readBlocks(businessId), [businessId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useAccountsReportAccess() {
  const { canViewFeature } = useAuth();
  const blocks = useAccountsReportBlocks();
  const canViewReports = canViewFeature?.('reports') ?? false;
  const canViewCost = canViewFeature?.('purchasePrice') ?? false;
  return useMemo(
    () => ({ ...getAccountsReportAccess({ canViewReports, canViewCost, blocks }), blocks }),
    [blocks, canViewCost, canViewReports],
  );
}
