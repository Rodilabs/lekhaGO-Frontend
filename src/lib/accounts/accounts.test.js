import { beforeEach, describe, expect, it } from 'vitest';
import { getFiscalYearForDate, getStatementPresets } from './fiscalYear.js';
import {
  directExpensesKey,
  loadDirectExpenses,
  saveDirectExpenses,
  toDirectExpensesParam,
} from './directExpenses.js';
import { getAccountsReportAccess } from './access.js';
import { buildStatementSheet, buildStatementSides, flattenLines } from './statements.js';
import { buildItemPartyParams, buildLinesQuery, readItemPartyFilters } from './itemParty.js';
import { getBillInvoicePath, getBillTypeOfPurchase, getInstallmentDirection } from './bills.js';

const t = (key) => key.split('.').pop();

// The glass shop's first day, as the backend sends it.
const STATEMENTS = {
  period: { from: '2026-12-17', to: '2026-12-17' },
  fiscalYear: { from: '2026-07-17', to: '2027-07-16', label: '2083/84' },
  tradingAccount: {
    debit: [
      { key: 'opening_stock', label: 'Opening stock', amount: 0 },
      { key: 'purchases', label: 'Purchases', amount: 1000, count: 1 },
      { key: 'gross_profit', label: 'Gross profit c/d', amount: 10150, balancing: true },
    ],
    credit: [
      { key: 'sales', label: 'Sales', amount: 450, count: 1 },
      { key: 'service_income', label: 'Service income', amount: 10000, count: 1 },
      { key: 'closing_stock', label: 'Closing stock', amount: 700 },
    ],
    total: 11150,
    status: 'profit',
  },
  profitLossAccount: {
    debit: [
      { key: 'expense:rent', label: 'Rent', amount: 500, count: 1 },
      {
        key: 'direct_expenses',
        label: 'Direct expenses',
        amount: 100,
        children: [{ key: 'expense:freight', label: 'Freight', amount: 100 }],
      },
      { key: 'net_profit', label: 'Net profit', amount: 9600, balancing: true },
    ],
    credit: [
      { key: 'gross_profit', label: 'Gross profit b/d', amount: 10150 },
      { key: 'income:interest', label: 'Interest', amount: 50, count: 1 },
    ],
    total: 10200,
    status: 'profit',
  },
  balanceSheet: {
    asOf: '2026-12-17',
    assets: [
      { key: 'closing_stock', label: 'Closing stock', amount: 700 },
      { key: 'sundry_debtors', label: 'Sundry debtors', amount: 4450, count: 1 },
      { key: 'cash_in_hand', label: 'Cash in hand', amount: 4750 },
    ],
    liabilities: [{ key: 'sundry_creditors', label: 'Sundry creditors', amount: 300, count: 1 }],
    capital: [
      { key: 'capital', label: "Owner's capital", amount: 0 },
      { key: 'net_profit', label: 'Add: net profit', amount: 9600 },
    ],
    totals: { assets: 9900, liabilities: 300, capital: 9600, liabilitiesAndCapital: 9900 },
  },
};

describe('fiscal year', () => {
  it('runs from Shrawan 1 to the end of Ashadh', () => {
    expect(getFiscalYearForDate('2026-12-17')).toEqual({ from: '2026-07-17', to: '2027-07-16', label: '2083/84' });
    expect(getFiscalYearForDate('2026-07-16').label).toBe('2082/83');
  });

  it('offers this year up to today, last year in full and this month', () => {
    const presets = getStatementPresets({ today: '2026-12-17', fiscalYear: STATEMENTS.fiscalYear });
    expect(presets.map((preset) => preset.key)).toEqual(['thisFiscalYear', 'lastFiscalYear', 'thisMonth']);
    expect(presets[0]).toMatchObject({ from: '2026-07-17', to: '2026-12-17' });
    expect(presets[1]).toMatchObject({ to: '2026-07-16', label: '2082/83' });
    expect(presets[2]).toMatchObject({ from: '2026-12-01', to: '2026-12-17' });
  });
});

describe('direct expenses', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps the names per business under fs-direct-expenses:<businessId>', () => {
    saveDirectExpenses('biz-1', ['Freight', 'freight', ' Labour ']);
    expect(JSON.parse(window.localStorage.getItem(directExpensesKey('biz-1')))).toEqual(['Freight', 'Labour']);
    expect(loadDirectExpenses('biz-1')).toEqual(['Freight', 'Labour']);
    expect(loadDirectExpenses('biz-2')).toEqual([]);
  });

  it('sends a comma-separated list, or nothing', () => {
    expect(toDirectExpensesParam(['Freight', 'Labour'])).toBe('Freight,Labour');
    expect(toDirectExpensesParam([])).toBeUndefined();
  });
});

describe('access', () => {
  it('needs purchase-price view for the statements and the purchases side', () => {
    const staff = getAccountsReportAccess({ canViewReports: true, canViewCost: false });
    expect(staff).toMatchObject({ statements: false, itemParty: true, itemPartyPurchases: false, payments: true });
    const owner = getAccountsReportAccess({ canViewReports: true, canViewCost: true });
    expect(owner).toMatchObject({ statements: true, itemPartyPurchases: true });
  });

  it('hides what the server refused', () => {
    expect(getAccountsReportAccess({ canViewReports: true, canViewCost: true, blocks: { costHidden: true } }).statements).toBe(false);
    expect(getAccountsReportAccess({ canViewReports: true, canViewCost: true, blocks: { featureDisabled: true } }).any).toBe(false);
  });
});

describe('statements', () => {
  it('puts Dr and Cr side by side with the same total from the response', () => {
    const sides = buildStatementSides(STATEMENTS, 'trading', t);
    expect(sides.map((side) => side.key)).toEqual(['dr', 'cr']);
    expect(sides[0].total).toBe(11150);
    expect(sides[1].total).toBe(sides[0].total);
    expect(sides[0].sections[0].lines.map((line) => line.key)).toEqual(['opening_stock', 'purchases', 'gross_profit']);
  });

  it('puts Liabilities & Capital left of Assets, or Assets first when vertical', () => {
    const sides = buildStatementSides(STATEMENTS, 'balance-sheet', t);
    expect(sides.map((side) => side.key)).toEqual(['liabilities-capital', 'assets']);
    expect(sides[0].total).toBe(sides[1].total);
    expect(buildStatementSides(STATEMENTS, 'balance-sheet', t, { vertical: true })[0].key).toBe('assets');
  });

  it('exports Dr and Cr columns with the breakdown indented and totals last', () => {
    const rows = buildStatementSheet(buildStatementSides(STATEMENTS, 'profit-loss', t), { title: 'P&L' });
    expect(rows[0]).toEqual(['P&L']);
    expect(rows[2]).toEqual(['dr', 'Rs', 'cr', 'Rs']);
    expect(rows).toContainEqual(['  Freight', 100, '', '']);
    expect(rows.at(-1)).toEqual(['Total', 10200, 'Total', 10200]);
    expect(flattenLines(STATEMENTS.profitLossAccount.debit)).toHaveLength(4);
  });
});

describe('item × party', () => {
  it('opens the walk-in bucket as partyId=none', () => {
    const filters = readItemPartyFilters(new URLSearchParams('side=sales&from=2026-07-17&to=2026-12-17'));
    const row = { party: { id: null, name: null }, item: { key: 'product:1' } };
    expect(buildLinesQuery(row, filters)).toEqual({
      side: 'sales', from: '2026-07-17', to: '2026-12-17', partyId: 'none', itemKey: 'product:1',
    });
  });

  it('keeps the purchases side away from people who may not see cost', () => {
    const filters = readItemPartyFilters(new URLSearchParams('side=purchases&groupBy=item&page=3'), { allowPurchases: false });
    expect(filters.side).toBe('sales');
    expect(buildItemPartyParams(filters)).toMatchObject({ side: 'sales', groupBy: 'item', offset: 100, limit: 50 });
  });
});

describe('bills', () => {
  it('opens bills where the app shows them and pays suppliers out', () => {
    expect(getBillInvoicePath('sale', 's1')).toBe('/app/invoice/sales/s1');
    expect(getBillInvoicePath('expense', 'e1')).toBe('/app/invoice/purchases/e1');
    expect(getBillInvoicePath('service', 'v1')).toBeNull();
    expect(getInstallmentDirection('service')).toBe('receive');
    expect(getInstallmentDirection('purchase')).toBe('give');
    expect(getBillTypeOfPurchase({ entryType: 'expense' })).toBe('expense');
  });
});
