/**
 * Reading GET /api/reports/bill-payments/:type/:id. Every figure comes from
 * the server; these helpers only pick rows and words to show.
 */

export const BILL_DETAIL_TYPES = ['sale', 'service', 'purchase', 'expense', 'income'];

/** The payments on a bill, oldest first, as the server sent them. */
export function getBillPayments(history) {
  if (Array.isArray(history?.payments)) return history.payments;
  if (Array.isArray(history?.entries)) return history.entries.filter((entry) => entry.kind === 'payment');
  return [];
}

/** A payment that reached the bill through a party payment-in or -out. */
export function isFromPartyPayment(payment) {
  return Boolean(payment?.source) && payment.source !== 'bill';
}

/** What a payment was paid with: the bank's name, or Cash, eSewa… */
export function paymentMethodLabel(payment) {
  return String(payment?.bank?.name || payment?.label || payment?.paymentMethod || '').trim();
}

/** One key per way of paying: `bank:<id>` for a bank, else the method's name in lower case. */
export function paymentMethodKey(payment) {
  if (payment?.bank?.id) return `bank:${payment.bank.id}`;
  return paymentMethodLabel(payment).toLowerCase();
}

/** Each way a bill was paid, once, in the order first used: `{ key, label }`. */
export function distinctPaymentMethodOptions(payments = []) {
  const seen = new Set();
  const options = [];
  for (const payment of payments) {
    const label = paymentMethodLabel(payment);
    const key = paymentMethodKey(payment);
    if (!label || seen.has(key)) continue;
    seen.add(key);
    options.push({ key, label });
  }
  return options;
}

/** Each way a bill was paid, once, in the order first used. */
export function distinctPaymentMethods(payments = []) {
  return distinctPaymentMethodOptions(payments).map((option) => option.label);
}

/** The bill row and the payments made one way (all of them when `methodKey` is empty). */
export function filterEntriesByMethod(entries = [], methodKey = '') {
  if (!methodKey) return entries;
  return entries.filter((entry) => entry?.kind !== 'payment' || paymentMethodKey(entry) === methodKey);
}

/** Where a bill's own page lives. */
export function getBillDetailPath(type, id, { tab } = {}) {
  if (!BILL_DETAIL_TYPES.includes(type) || !id) return null;
  const base = `/app/bills/${type}/${encodeURIComponent(id)}`;
  return tab ? `${base}?tab=${encodeURIComponent(tab)}` : base;
}

/** The menu permission that opens a bill of this type. */
export function getBillFeature(type) {
  if (type === 'sale') return 'sales';
  if (type === 'service') return 'services';
  return 'purchases';
}

/** A purchase row's own type: purchase, expense or income. */
export function getPurchaseEntryBillType(record) {
  const entry = String(record?.entryType || record?.type || 'purchase').toLowerCase();
  if (entry === 'expense') return 'expense';
  if (entry === 'income') return 'income';
  return 'purchase';
}

/**
 * Where a gold loan's Day Book or bank row opens. The row's sourceId is the
 * loan entry, not the loan, so it opens by the loan number (invoiceNo).
 */
export function goldLoanEntryPath(entry) {
  if (entry?.loanId) return `/app/gold-loans/${encodeURIComponent(entry.loanId)}`;
  const loanNo = String(entry?.invoiceNo || '').trim();
  return loanNo ? `/app/gold-loans?loanNo=${encodeURIComponent(loanNo)}` : null;
}

/**
 * Where a Day Book or bank statement row opens: its bill's page, or the
 * party's statement for a party payment. Staff salaries have no page.
 */
export function moneyEntryPath(entry) {
  if (entry?.source === 'gold_loan') return goldLoanEntryPath(entry);
  if (!entry?.sourceId) return null;
  if (entry.source === 'party') {
    return entry.partyId ? `/app/reports?tab=party&partyId=${encodeURIComponent(entry.partyId)}` : null;
  }
  return getBillDetailPath(entry.source, entry.sourceId, { tab: 'payments' });
}

/** A bank's statement page, optionally for the same dates as another screen. */
export function bankStatementPath(bankId, { from, to } = {}) {
  if (!bankId) return null;
  const base = `/app/banks/${encodeURIComponent(bankId)}/statement`;
  if (!from && !to) return base;
  const params = new URLSearchParams({ range: 'custom' });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return `${base}?${params.toString()}`;
}
