import { describe, expect, it } from 'vitest';
import {
  bankStatementPath,
  distinctPaymentMethods,
  getBillDetailPath,
  getBillFeature,
  getBillPayments,
  getPurchaseEntryBillType,
  isFromPartyPayment,
  moneyEntryPath,
} from './billPayments.js';
import { shopTodayISO, startOfMonthISO } from '../dates/shopDay.js';

const PAYMENTS = [
  { source: 'bill', date: '2026-12-29', amount: 400, label: 'NIC Asia', paymentMethod: 'bank', bank: { id: 'b-1', name: 'NIC Asia' }, balance: 600 },
  { source: 'bill', date: '2026-12-30', amount: 300, label: 'Cash', paymentMethod: 'cash', bank: null, balance: 300 },
  { source: 'party_payment', date: '2026-12-30', amount: 200, label: 'Cash', paymentMethod: 'cash', bank: null, balance: 100 },
];

describe('bill payment helpers', () => {
  it('reads payments[] and falls back to entries of kind payment', () => {
    expect(getBillPayments({ payments: PAYMENTS })).toHaveLength(3);
    expect(getBillPayments({ entries: [{ kind: 'bill' }, ...PAYMENTS.map((p) => ({ ...p, kind: 'payment' }))] })).toHaveLength(3);
    expect(getBillPayments(null)).toEqual([]);
  });

  it('lists each way a bill was paid once, in order', () => {
    expect(distinctPaymentMethods(PAYMENTS)).toEqual(['NIC Asia', 'Cash']);
    expect(distinctPaymentMethods([PAYMENTS[1]])).toEqual(['Cash']);
    // Two banks with the same display name stay two methods.
    expect(distinctPaymentMethods([
      { bank: { id: 'a', name: 'Nabil' }, label: 'Nabil' },
      { bank: { id: 'b', name: 'Nabil' }, label: 'Nabil' },
    ])).toHaveLength(2);
  });

  it('marks anything that did not come on the bill as a party payment', () => {
    expect(isFromPartyPayment(PAYMENTS[0])).toBe(false);
    expect(isFromPartyPayment(PAYMENTS[2])).toBe(true);
  });

  it('builds the pages a row opens', () => {
    expect(getBillDetailPath('sale', 's1')).toBe('/app/bills/sale/s1');
    expect(getBillDetailPath('expense', 'e1', { tab: 'payments' })).toBe('/app/bills/expense/e1?tab=payments');
    expect(getBillDetailPath('staff', 'x')).toBeNull();
    expect(moneyEntryPath({ source: 'purchase', sourceId: 'p1' })).toBe('/app/bills/purchase/p1?tab=payments');
    expect(moneyEntryPath({ source: 'party', sourceId: 't1', partyId: 'party-9' })).toBe('/app/reports?tab=party&partyId=party-9');
    expect(moneyEntryPath({ source: 'staff', sourceId: 'r1' })).toBeNull();
    expect(bankStatementPath('b-1')).toBe('/app/banks/b-1/statement');
    expect(bankStatementPath('b-1', { from: '2026-12-30', to: '2026-12-30' }))
      .toBe('/app/banks/b-1/statement?range=custom&from=2026-12-30&to=2026-12-30');
  });

  it('knows which permission opens each kind of bill', () => {
    expect(getBillFeature('sale')).toBe('sales');
    expect(getBillFeature('service')).toBe('services');
    expect(getBillFeature('expense')).toBe('purchases');
    expect(getPurchaseEntryBillType({ entryType: 'expense' })).toBe('expense');
    expect(getPurchaseEntryBillType({ entryType: 'income' })).toBe('income');
    expect(getPurchaseEntryBillType({})).toBe('purchase');
  });
});

describe('shop day', () => {
  it('is the Nepal date, which turns over at 18:15 UTC', () => {
    expect(shopTodayISO(new Date('2026-12-30T18:14:00Z'))).toBe('2026-12-30');
    expect(shopTodayISO(new Date('2026-12-30T18:15:00Z'))).toBe('2026-12-31');
    expect(startOfMonthISO('2026-12-30')).toBe('2026-12-01');
  });
});
