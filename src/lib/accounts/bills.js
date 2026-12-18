/** Where a bill opens in the existing app, or null when it has no page of its own. */
export function getBillInvoicePath(type, id) {
  if (!id) return null;
  if (type === 'sale') return `/app/invoice/sales/${id}`;
  if (type === 'purchase' || type === 'expense') return `/app/invoice/purchases/${id}`;
  return null;
}

/** Money comes in on sales, services and income; it goes out on purchases and expenses. */
export function isMoneyOutBill(type) {
  return type === 'purchase' || type === 'expense';
}

/** The party-transaction direction for the next installment on a bill. */
export function getInstallmentDirection(type) {
  return isMoneyOutBill(type) ? 'give' : 'receive';
}

export const BILL_TYPES = ['sale', 'service', 'purchase', 'expense', 'income'];

/** Purchases and expenses share one API; an expense says so in its entry type. */
export function getBillTypeOfPurchase(record) {
  return String(record?.entryType || record?.type || 'purchase').toLowerCase() === 'expense' ? 'expense' : 'purchase';
}
