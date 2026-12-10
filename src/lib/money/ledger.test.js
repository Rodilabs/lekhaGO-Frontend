import { describe, expect, it } from 'vitest';
import {
  balanceSideSign,
  formatDrCrBalance,
  formatSidedBalance,
  formatLedgerNote,
  normalizeLedgerReportResponse,
  normalizeLedgerRow,
  toDrCrBalance,
} from './ledger';

describe('ledger helpers', () => {
  it('preserves backend debit, credit, and running balance values as-is', () => {
    const row = normalizeLedgerRow({
      id: 'row-1',
      type: 'payment_out',
      referenceNo: null,
      date: '2026-05-19T10:15:00.000Z',
      partyName: null,
      debit: 2500,
      credit: 0,
      runningBalance: -1250.5,
    });

    expect(row.referenceNo).toBeNull();
    expect(row.partyName).toBeNull();
    expect(row.debit).toBe(2500);
    expect(row.credit).toBe(0);
    expect(row.runningBalance).toBe(-1250.5);
  });

  it('shows debit and credit exactly as the backend sends them', () => {
    // Paid expense: bill total on Credit, cash paid on that bill on Debit.
    const paidExpense = normalizeLedgerRow({
      id: 'row-paid-expense',
      type: 'expense',
      totalAmount: 2000,
      paidAmount: 2000,
      debit: 2000,
      credit: 2000,
    });
    expect(paidExpense.debit).toBe(2000);
    expect(paidExpense.credit).toBe(2000);

    // Unpaid sale: no top-up from totalAmount any more.
    const unpaidSale = normalizeLedgerRow({
      id: 'row-sale',
      type: 'sale',
      totalAmount: 1000,
      paidAmount: 400,
      debit: 1000,
      credit: 400,
    });
    expect(unpaidSale.debit).toBe(1000);
    expect(unpaidSale.credit).toBe(400);

    const empty = normalizeLedgerRow({ id: 'row-empty', type: 'purchase', totalAmount: 500 });
    expect(empty.debit).toBe(0);
    expect(empty.credit).toBe(0);
  });

  it('reads the combined and per-party balances with their Dr / Cr sides', () => {
    const row = normalizeLedgerRow({
      id: 'row-bal',
      type: 'sale',
      balance: -2000,
      balanceSide: 'cr',
      partyBalance: 750,
      partyBalanceSide: 'Dr',
    });
    expect(row.balance).toBe(-2000);
    expect(row.balanceSide).toBe('Cr');
    expect(row.partyBalance).toBe(750);
    expect(row.partyBalanceSide).toBe('Dr');

    const zero = normalizeLedgerRow({ id: 'row-zero', balance: 0, balanceSide: '' });
    expect(zero.balance).toBe(0);
    expect(zero.balanceSide).toBe('');
    expect(normalizeLedgerRow({ id: 'row-missing' }).balance).toBeNull();
  });

  it('falls back to runningBalance when the API sends no balance', () => {
    // runningBalance: negative = party owes the shop (Dr), positive = Cr.
    const owes = normalizeLedgerRow({ id: 'r1', type: 'sale', runningBalance: -473106 });
    expect(owes.balance).toBe(473106);
    expect(owes.balanceSide).toBe('Dr');
    expect(formatSidedBalance(owes.balance, owes.balanceSide, (v) => `Rs ${v}`)).toBe('Rs 473106 Dr');

    const owed = normalizeLedgerRow({ id: 'r2', type: 'purchase', runningBalance: 2000 });
    expect(owed.balance).toBe(-2000);
    expect(owed.balanceSide).toBe('Cr');

    const settled = normalizeLedgerRow({ id: 'r3', runningBalance: 0 });
    expect(settled.balance).toBe(0);
    expect(settled.balanceSide).toBe('');

    // The new field wins when both are sent.
    const both = normalizeLedgerRow({ id: 'r4', runningBalance: 999, balance: 5000, balanceSide: 'Dr' });
    expect(both.balance).toBe(5000);
    expect(both.balanceSide).toBe('Dr');
  });

  it('keeps payment rows on their natural side', () => {
    const paymentIn = normalizeLedgerRow({
      id: 'row-pay-in',
      type: 'payment_in',
      totalAmount: 300,
      amount: 300,
      debit: 0,
      credit: 300,
    });
    const paymentOut = normalizeLedgerRow({
      id: 'row-pay-out',
      type: 'payment_out',
      totalAmount: 150,
      amount: 150,
      debit: 150,
      credit: 0,
    });

    expect(paymentIn.debit).toBe(0);
    expect(paymentIn.credit).toBe(300);
    expect(paymentOut.debit).toBe(150);
    expect(paymentOut.credit).toBe(0);
  });

  it('keeps null running balances and normalizes report pagination fields', () => {
    const report = normalizeLedgerReportResponse({
      items: [
        {
          id: 'row-2',
          type: 'sale',
          referenceNo: 'SAL-0012',
          date: '2026-05-19T10:15:00.000Z',
          debit: 0,
          credit: 980,
          runningBalance: null,
          paymentType: {
            method: 'bank',
            bank: {
              id: 'bank-1',
              name: 'Nabil',
              currentAmount: 1200,
              currentBalance: 1200,
            },
          },
        },
      ],
      total: 42,
      limit: 10,
      offset: 20,
    });

    expect(report.total).toBe(42);
    expect(report.limit).toBe(10);
    expect(report.offset).toBe(20);
    expect(report.items).toHaveLength(1);
    expect(report.items[0].runningBalance).toBeNull();
    expect(report.items[0].paymentType.bank.name).toBe('Nabil');
    expect(report.totals).toBeNull();
  });

  it('keeps the card stats from the report as sent', () => {
    const report = normalizeLedgerReportResponse({
      items: [],
      total: 0,
      stats: {
        openingBalance: '1000',
        openingBalanceSide: 'dr',
        totalDebit: 5000,
        totalCredit: 4800,
        netMovement: 200,
        netMovementSide: 'Dr',
        currentBalance: 1200,
        currentBalanceSide: 'Dr',
        receivable: 3000,
        receivableParties: 4,
        payable: 1800,
        payableParties: 2,
        entries: 57,
      },
    });
    expect(report.stats).toEqual({
      openingBalance: 1000,
      openingBalanceSide: 'Dr',
      totalDebit: 5000,
      totalCredit: 4800,
      netMovement: 200,
      netMovementSide: 'Dr',
      currentBalance: 1200,
      currentBalanceSide: 'Dr',
      receivable: 3000,
      receivableParties: 4,
      payable: 1800,
      payableParties: 2,
      entries: 57,
    });
    expect(normalizeLedgerReportResponse({ items: [] }).stats).toBeNull();
  });

  it('keeps the all-rows totals from the report', () => {
    const report = normalizeLedgerReportResponse({
      items: [],
      total: 0,
      totals: { debit: '5000', credit: 3000, balance: 2000, balanceSide: 'Dr' },
    });
    expect(report.totals).toEqual({
      debit: 5000,
      credit: 3000,
      balance: 2000,
      balanceSide: 'Dr',
    });
  });

  it('trims ledger notes and localizes the opening-balance system note', () => {
    const row = normalizeLedgerRow({
      id: 'row-3',
      type: 'payment_in',
      note: '  Advance for next order  ',
    });

    expect(row.note).toBe('Advance for next order');
    expect(formatLedgerNote('')).toBe('');
    expect(formatLedgerNote('Opening Balance', (key) => (
      key === 'parties.openingBalanceNote' ? 'Opening Balance' : key
    ))).toBe('Opening Balance');
    expect(formatLedgerNote('Paid in cash')).toBe('Paid in cash');
  });

  it('writes the running balance as Dr − Cr: a party who owes the shop is Dr', () => {
    // Sale 1,000 (Debit) → backend runningBalance -1000 → 1,000 Dr.
    expect(toDrCrBalance(-1000)).toEqual({ amount: 1000, side: 'Dr' });
    // Purchase 500 (Credit) → backend runningBalance 500 → 500 Cr.
    expect(toDrCrBalance(500)).toEqual({ amount: 500, side: 'Cr' });
    expect(toDrCrBalance(0)).toEqual({ amount: 0, side: '' });
    expect(toDrCrBalance(null)).toBeNull();

    const money = (amount) => `Rs ${amount.toLocaleString('en-US')}`;
    expect(formatDrCrBalance(-1000, money)).toBe('Rs 1,000 Dr');
    expect(formatDrCrBalance(250.5, money)).toBe('Rs 250.5 Cr');
    expect(formatDrCrBalance(0, money)).toBe('Rs 0');
    expect(formatDrCrBalance(undefined, money)).toBe('');
  });

  it('writes a sided balance without the minus sign', () => {
    const money = (amount) => `Rs ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    expect(formatSidedBalance(-2000, 'Cr', money)).toBe('Rs 2,000.00 Cr');
    expect(formatSidedBalance(2000, 'Dr', money)).toBe('Rs 2,000.00 Dr');
    expect(formatSidedBalance(0, '', money)).toBe('Rs 0.00');
    expect(formatSidedBalance(null, 'Dr', money)).toBe('');
    expect(balanceSideSign('Dr')).toBe(-1);
    expect(balanceSideSign('Cr')).toBe(1);
    expect(balanceSideSign('')).toBe(0);
  });
});
