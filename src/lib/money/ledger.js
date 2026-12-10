function toNumber(value, fallback = 0) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : fallback;
}

function toNullableNumber(value) {
  if (value === '' || value === null || value === undefined) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function pickLedgerItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.rows)) return payload.rows;
  return [];
}

/**
 * @typedef {Object} LedgerPaymentBank
 * @property {string | null} id
 * @property {string | null} name
 * @property {number} currentAmount
 * @property {number} currentBalance
 */

/**
 * @typedef {Object} LedgerPaymentType
 * @property {string} method
 * @property {string} label
 * @property {string | null} bankId
 * @property {string | null} bankName
 * @property {number | null} bankCurrentAmount
 * @property {number | null} bankCurrentBalance
 * @property {LedgerPaymentBank} bank
 */

/**
 * @typedef {Object} LedgerRow
 * @property {string} id
 * @property {string} type
 * @property {string | null} referenceNo
 * @property {string} date
 * @property {string | null} partyId
 * @property {string | null} partyName
 * @property {string | null} status
 * @property {string} note
 * @property {number} totalAmount
 * @property {number} paidAmount
 * @property {number} amount
 * @property {number} debit
 * @property {number} credit
 * @property {number | null} runningBalance
 * @property {number | null} balance
 * @property {'Dr' | 'Cr' | ''} balanceSide
 * @property {number | null} partyBalance
 * @property {'Dr' | 'Cr' | ''} partyBalanceSide
 * @property {LedgerPaymentType} paymentType
 */

/**
 * Totals over every row matching the filters, not just the current page.
 *
 * @typedef {Object} LedgerTotals
 * @property {number} debit
 * @property {number} credit
 * @property {number | null} balance
 * @property {'Dr' | 'Cr' | ''} balanceSide
 */

/**
 * Card figures from the API, over every matching row and every party in
 * scope, not only the current page. Nothing here is worked out in the app.
 *
 * @typedef {Object} LedgerStats
 * @property {number | null} openingBalance
 * @property {'Dr' | 'Cr' | ''} openingBalanceSide
 * @property {number | null} totalDebit
 * @property {number | null} totalCredit
 * @property {number | null} netMovement
 * @property {'Dr' | 'Cr' | ''} netMovementSide
 * @property {number | null} currentBalance
 * @property {'Dr' | 'Cr' | ''} currentBalanceSide
 * @property {number | null} receivable
 * @property {number | null} receivableParties
 * @property {number | null} payable
 * @property {number | null} payableParties
 * @property {number | null} entries
 */

/**
 * @typedef {Object} LedgerReportResponse
 * @property {LedgerRow[]} items
 * @property {number} total
 * @property {number} limit
 * @property {number} offset
 * @property {LedgerTotals | null} totals
 * @property {LedgerStats | null} stats
 */

/**
 * "Dr" / "Cr" as sent by the backend, or '' for a zero / unknown side.
 *
 * @param {unknown} side
 * @returns {'Dr' | 'Cr' | ''}
 */
export function normalizeBalanceSide(side) {
  const text = String(side ?? '').trim().toLowerCase();
  if (text === 'dr') return 'Dr';
  if (text === 'cr') return 'Cr';
  return '';
}

/**
 * Normalize a single backend ledger row without changing accounting direction.
 * Debit, credit and balances are trusted from the backend as-is. A bill can
 * carry both sides: the bill total on one and the cash paid on it on the other.
 *
 * `balance` / `balanceSide` is the running balance across every party in the
 * result. `partyBalance` / `partyBalanceSide` is that row's party on its own.
 *
 * @param {Partial<LedgerRow> & { paymentType?: Partial<LedgerPaymentType> }} row
 * @returns {LedgerRow}
 */
export function normalizeLedgerRow(row = {}) {
  const paymentTypeRaw = row?.paymentType && typeof row.paymentType === 'object'
    ? row.paymentType
    : {};
  const bankRaw = paymentTypeRaw?.bank && typeof paymentTypeRaw.bank === 'object'
    ? paymentTypeRaw.bank
    : {};

  const entryType = String(row?.type || '').trim();
  const totalAmount = toNumber(row?.totalAmount ?? row?.total_amount);
  const rowAmount = toNumber(row?.amount);
  const runningBalance = toNullableNumber(row?.runningBalance);
  const sentBalance = toNullableNumber(row?.balance);
  // Some ledger responses only send the older runningBalance (positive = shop
  // owes the party). Without a fallback the Balance column comes out blank,
  // so derive balance + side from it when the new fields are missing.
  const fallbackBalance = sentBalance === null ? toDrCrBalance(runningBalance) : null;
  const balance = sentBalance !== null
    ? sentBalance
    : fallbackBalance
      ? (fallbackBalance.side === 'Cr' ? -fallbackBalance.amount : fallbackBalance.amount)
      : null;
  const balanceSide = sentBalance !== null
    ? normalizeBalanceSide(row?.balanceSide)
    : fallbackBalance?.side || '';

  return {
    ...row,
    id: row?.id || row?.referenceNo || `${row?.type || 'entry'}-${row?.date || ''}`,
    type: entryType,
    referenceNo: row?.referenceNo || null,
    date: row?.date || '',
    partyId: row?.partyId || null,
    partyName: row?.partyName || null,
    status: row?.status || null,
    note: String(row?.note || row?.notes || '').trim(),
    totalAmount,
    paidAmount: toNumber(row?.paidAmount ?? row?.paid_amount),
    amount: rowAmount,
    debit: toNumber(row?.debit),
    credit: toNumber(row?.credit),
    runningBalance,
    balance,
    balanceSide,
    partyBalance: toNullableNumber(row?.partyBalance),
    partyBalanceSide: normalizeBalanceSide(row?.partyBalanceSide),
    paymentType: {
      method: String(paymentTypeRaw?.method || paymentTypeRaw?.paymentMethod || '').trim().toLowerCase(),
      label: String(paymentTypeRaw?.label || '').trim(),
      bankId: paymentTypeRaw?.bankId || bankRaw?.id || null,
      bankName: paymentTypeRaw?.bankName || bankRaw?.name || null,
      bankCurrentAmount: toNullableNumber(
        paymentTypeRaw?.bankCurrentAmount
        ?? paymentTypeRaw?.bankCurrentBalance
        ?? bankRaw?.currentAmount
        ?? bankRaw?.currentBalance
      ),
      bankCurrentBalance: toNullableNumber(
        paymentTypeRaw?.bankCurrentBalance
        ?? paymentTypeRaw?.bankCurrentAmount
        ?? bankRaw?.currentBalance
        ?? bankRaw?.currentAmount
      ),
      bank: {
        id: bankRaw?.id || null,
        name: bankRaw?.name || null,
        currentAmount: toNumber(bankRaw?.currentAmount),
        currentBalance: toNumber(bankRaw?.currentBalance),
      },
    },
  };
}

/**
 * Party ledger balance as an accountant reads it, in the shop's own books:
 * Debit (sale, payment-out) minus Credit (purchase, payment-in). A party who
 * owes the shop is "Dr", one the shop owes is "Cr". The backend's
 * runningBalance has the opposite sign (positive = shop owes the party), so it
 * is flipped here; the number itself never changes, only how it is written.
 *
 * @param {number | null | undefined} runningBalance
 * @returns {{ amount: number, side: 'Dr' | 'Cr' | '' } | null}
 */
export function toDrCrBalance(runningBalance) {
  const value = toNullableNumber(runningBalance);
  if (value === null) return null;
  const drMinusCr = Math.round(-value * 100) / 100;
  if (drMinusCr > 0) return { amount: drMinusCr, side: 'Dr' };
  if (drMinusCr < 0) return { amount: -drMinusCr, side: 'Cr' };
  return { amount: 0, side: '' };
}

/**
 * Write a running balance as "1,000 Dr" / "1,000 Cr" with the given money
 * formatter. A missing balance returns an empty string.
 *
 * @param {number | null | undefined} runningBalance
 * @param {(amount: number) => string} formatMoney
 * @returns {string}
 */
export function formatDrCrBalance(runningBalance, formatMoney) {
  const balance = toDrCrBalance(runningBalance);
  if (!balance) return '';
  const money = formatMoney(balance.amount);
  return balance.side ? `${money} ${balance.side}` : money;
}

/**
 * Write a balance the backend already split into amount + side, e.g.
 * "Rs 2,000.00 Cr". The minus sign is dropped; the side carries direction.
 * A missing balance returns an empty string.
 *
 * @param {number | null | undefined} amount
 * @param {'Dr' | 'Cr' | '' | null | undefined} side
 * @param {(amount: number) => string} formatMoney
 * @returns {string}
 */
export function formatSidedBalance(amount, side, formatMoney) {
  const value = toNullableNumber(amount);
  if (value === null) return '';
  const money = formatMoney(Math.abs(value));
  const normalizedSide = normalizeBalanceSide(side);
  return normalizedSide ? `${money} ${normalizedSide}` : money;
}

/**
 * Sign used to colour a sided balance: Dr (party owes the shop) is negative,
 * Cr (shop owes the party) is positive, matching the old runningBalance sign.
 *
 * @param {'Dr' | 'Cr' | '' | null | undefined} side
 * @returns {-1 | 0 | 1}
 */
export function balanceSideSign(side) {
  const normalizedSide = normalizeBalanceSide(side);
  if (normalizedSide === 'Dr') return -1;
  if (normalizedSide === 'Cr') return 1;
  return 0;
}

/**
 * @param {unknown} raw
 * @returns {LedgerTotals | null}
 */
function normalizeLedgerTotals(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    debit: toNumber(raw.debit),
    credit: toNumber(raw.credit),
    balance: toNullableNumber(raw.balance),
    balanceSide: normalizeBalanceSide(raw.balanceSide),
  };
}

/**
 * @param {unknown} raw
 * @returns {LedgerStats | null}
 */
export function normalizeLedgerStats(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    openingBalance: toNullableNumber(raw.openingBalance),
    openingBalanceSide: normalizeBalanceSide(raw.openingBalanceSide),
    totalDebit: toNullableNumber(raw.totalDebit),
    totalCredit: toNullableNumber(raw.totalCredit),
    netMovement: toNullableNumber(raw.netMovement),
    netMovementSide: normalizeBalanceSide(raw.netMovementSide),
    currentBalance: toNullableNumber(raw.currentBalance),
    currentBalanceSide: normalizeBalanceSide(raw.currentBalanceSide),
    receivable: toNullableNumber(raw.receivable),
    receivableParties: toNullableNumber(raw.receivableParties),
    payable: toNullableNumber(raw.payable),
    payableParties: toNullableNumber(raw.payableParties),
    entries: toNullableNumber(raw.entries),
  };
}

/**
 * Format a ledger statement note for display.
 * Opening-balance system notes are localized when a translator is provided.
 *
 * @param {string | null | undefined} note
 * @param {(key: string) => string} [t]
 * @returns {string}
 */
export function formatLedgerNote(note, t) {
  const raw = String(note || '').trim();
  if (!raw) return '';
  if (raw === 'Opening Balance') {
    return typeof t === 'function' ? t('parties.openingBalanceNote') : raw;
  }
  return raw;
}

/**
 * Normalize the ledger report payload returned by `/api/reports/ledger`.
 *
 * @param {unknown} payload
 * @returns {LedgerReportResponse}
 */
export function normalizeLedgerReportResponse(payload) {
  const objectPayload = payload && typeof payload === 'object' ? payload : {};
  const items = pickLedgerItems(objectPayload).map((row) => normalizeLedgerRow(row));

  return {
    ...objectPayload,
    items,
    total: toNumber(objectPayload?.total, items.length),
    limit: toNumber(objectPayload?.limit, items.length || 25),
    offset: toNumber(objectPayload?.offset, 0),
    totals: normalizeLedgerTotals(objectPayload?.totals),
    stats: normalizeLedgerStats(objectPayload?.stats),
  };
}
