/**
 * Display helpers for gold loans. Every money figure comes from the server;
 * these only turn numbers into words. The one estimate is an item's value
 * before it is saved (net weight × rate per tola), which the server works
 * out again itself when the value is not sent.
 */
import { adISOToBsParts, formatBsParts, isValidAdISODate } from '@/lib/dates/nepaliDate';

/** 1 tola = 11.6638 g; 1 tola = 100 lal. */
export const TOLA_GRAMS = 11.6638038;
export const LAL_PER_TOLA = 100;

export const LOAN_STATUSES = ['active', 'closed', 'forfeited', 'void'];
export const LIST_TABS = ['active', 'overdue', 'closed', 'all'];
export const TX_KINDS = ['disburse', 'top_up', 'payment', 'waive', 'renew'];
export const ID_TYPES = ['citizenship', 'passport', 'licence', 'other'];
export const PURITIES = ['24K', '22K', '18K', '14K'];
export const OPENING_METHOD = 'opening';

export function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function gramsToTola(grams) {
  return toNumber(grams) / TOLA_GRAMS;
}

/** { tola, lal } with lal to one decimal, e.g. 23.328 g → 2 tola 0 lal. */
export function gramsToTolaLal(grams) {
  const totalLal = Math.round(gramsToTola(grams) * LAL_PER_TOLA * 10) / 10;
  const tola = Math.floor(totalLal / LAL_PER_TOLA + 1e-9);
  const lal = Math.round((totalLal - tola * LAL_PER_TOLA) * 10) / 10;
  return { tola, lal };
}

function trimNumber(value, digits) {
  return Number(value).toLocaleString('en-IN', { maximumFractionDigits: digits });
}

export function formatGrams(grams) {
  return `${trimNumber(toNumber(grams), 3)} g`;
}

/** "2 tola 5 lal", "2 tola", "8.5 lal". */
export function formatTolaLal(grams, t) {
  const { tola, lal } = gramsToTolaLal(grams);
  const tolaWord = t ? t('goldLoans.units.tola') : 'tola';
  const lalWord = t ? t('goldLoans.units.lal') : 'lal';
  if (tola && lal) return `${tola} ${tolaWord} ${trimNumber(lal, 1)} ${lalWord}`;
  if (tola) return `${tola} ${tolaWord}`;
  return `${trimNumber(lal, 1)} ${lalWord}`;
}

/** "23.33 g (2 tola)" */
export function formatWeight(grams, t) {
  if (!(toNumber(grams) > 0)) return formatGrams(0);
  return `${formatGrams(grams)} (${formatTolaLal(grams, t)})`;
}

/** Before saving only: what the server will work out when `value` is left out. */
export function estimateItemValue(netWeightGrams, ratePerTola) {
  const grams = toNumber(netWeightGrams);
  const rate = toNumber(ratePerTola);
  if (!(grams > 0) || !(rate > 0)) return 0;
  return Math.round((grams / TOLA_GRAMS) * rate * 100) / 100;
}

/** The value an item row shows: what was typed, else the estimate. */
export function itemRowValue(item) {
  if (item?.value !== '' && item?.value !== null && item?.value !== undefined) return toNumber(item.value);
  return estimateItemValue(item?.netWeightGrams || item?.grossWeightGrams, item?.ratePerTola);
}

/** Loan-to-value as a percent, or null when there is no value to compare. */
export function loanToValuePercent(amount, totalValue) {
  const value = toNumber(totalValue);
  if (!(value > 0)) return null;
  return Math.round((toNumber(amount) / value) * 1000) / 10;
}

/** Principal still owed, as the list shows it. */
export function principalLeft(figures) {
  if (!figures) return 0;
  return Math.round((toNumber(figures.principal) + toNumber(figures.capitalised)) * 100) / 100;
}

export function bsDate(adISO) {
  if (!adISO) return '';
  const iso = String(adISO).slice(0, 10);
  if (!isValidAdISODate(iso)) return String(adISO);
  const parts = adISOToBsParts(iso);
  return parts ? formatBsParts(parts) : iso;
}

/** Newest first, as the history shows them. */
export function sortNewestFirst(transactions = []) {
  return [...(Array.isArray(transactions) ? transactions : [])].sort((a, b) => {
    const byDate = String(b.txDate || '').localeCompare(String(a.txDate || ''));
    if (byDate) return byDate;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

/**
 * The one entry that may be voided: the newest one not already void, in the
 * order the server keeps them (date, then when it was entered).
 */
export function voidableTransactionId(transactions = []) {
  const live = (Array.isArray(transactions) ? transactions : []).filter((tx) => !tx.voidedAt);
  if (!live.length) return null;
  return sortNewestFirst(live)[0].id;
}

/** "Chain 22K · 23.33 g (2 tola)" for each piece, joined. */
export function itemsSummary(items = [], t) {
  return (Array.isArray(items) ? items : [])
    .map((item) => [
      [item.description, item.purity].filter(Boolean).join(' '),
      toNumber(item.netWeightGrams) > 0 ? formatWeight(item.netWeightGrams, t) : '',
    ].filter(Boolean).join(' · '))
    .filter(Boolean)
    .join(' · ');
}

export function totalNetWeight(items = []) {
  return (Array.isArray(items) ? items : []).reduce((sum, item) => sum + toNumber(item.netWeightGrams), 0);
}

/** Drop empty strings and undefined so optional fields are left out of a request. */
export function compact(object) {
  return Object.fromEntries(
    Object.entries(object || {}).filter(([, value]) => value !== undefined && value !== ''),
  );
}
