import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import BillPaymentHistoryCard from './BillPaymentHistoryCard.jsx';
import FinancialStatements from '../../pages/finance/FinancialStatements.jsx';
import { clearReportBlocks } from '../../lib/accounts/access.js';

const authState = vi.hoisted(() => ({
  permissions: { reports: true, purchasePrice: true, parties: true },
}));

vi.mock('../../lib/auth.jsx', async () => {
  const actual = await vi.importActual('../../lib/auth.jsx');
  return {
    ...actual,
    useAuth: () => ({
      businessId: 'biz-1',
      role: 'staff',
      canViewFeature: (key) => Boolean(authState.permissions[key]),
      canManageFeature: (key) => Boolean(authState.permissions[key]),
    }),
  };
});

vi.mock('../../lib/business/businessSettings.jsx', async () => {
  const actual = await vi.importActual('../../lib/business/businessSettings.jsx');
  return {
    ...actual,
    useBusinessSettings: () => ({ settings: { companyName: 'Glass House', panVat: '123456789' }, businessProfile: {} }),
  };
});

const apiMocks = vi.hoisted(() => ({
  billPaymentHistory: vi.fn(),
  financialStatements: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return { ...actual, api: { ...actual.api, ...apiMocks } };
});

vi.mock('../form/FlexibleDateInput.jsx', () => ({
  default: ({ id, value, onChange }) => <input id={id} type="date" value={value} onChange={onChange} />,
}));

const SERVICE_HISTORY = {
  bill: {
    type: 'service', id: 'svc-1', number: 'SO-0001', date: '2026-12-17', status: 'open',
    party: { id: 'p-1', name: 'Ram Customer', phone: null }, grandTotal: 10000, recordedPaid: 6000, isCancelled: false,
  },
  entries: [
    { kind: 'bill', date: '2026-12-17', amount: 10000, balance: 10000, label: 'Service order' },
    { kind: 'payment', source: 'bill', date: '2026-12-17', amount: 2000, paymentMethod: 'cash', bank: null, label: 'Cash', note: null, balance: 8000 },
    { kind: 'payment', source: 'party_payment', partyTransactionId: 't-1', date: '2026-12-24', paidOn: '2026-12-24', isAdvance: false, amount: 2000, transactionAmount: 3000, paymentMethod: 'cash', label: 'Cash', note: null, balance: 6000 },
    { kind: 'payment', source: 'party_payment', partyTransactionId: 't-2', date: '2026-12-31', paidOn: '2026-12-31', isAdvance: false, amount: 2000, transactionAmount: 2000, paymentMethod: 'cash', label: 'Cash', note: 'Week 2', balance: 4000 },
  ],
  totals: { billed: 10000, paid: 6000, paidOnBill: 2000, paidFromPartyPayments: 4000, due: 4000, overpaid: 0, installments: 3 },
};

const STATEMENTS = {
  period: { from: '2026-07-17', to: '2026-12-17' },
  fiscalYear: { from: '2026-07-17', to: '2027-07-16', label: '2083/84' },
  summary: { revenue: 10450, costOfGoodsSold: 300, grossProfit: 10150, grossMarginPercent: 97.13, operatingExpenses: 600, otherIncome: 50, netProfit: 9600, netMarginPercent: 91.87 },
  stock: {
    opening: { date: '2026-07-16', value: 0, itemCount: 0, negativeStockCount: 0, noCostCount: 0 },
    closing: { date: '2026-12-17', value: 700, itemCount: 1, negativeStockCount: 0, noCostCount: 2 },
  },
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
      { key: 'brand_new_line', label: 'A line added later', amount: 0 },
    ],
    total: 11150,
    grossProfit: 10150,
    status: 'profit',
  },
  profitLossAccount: { debit: [], credit: [], total: 10200, netProfit: 9600, status: 'profit' },
  expenseCategories: [{ name: 'Freight', key: 'freight', amount: 100, isDirect: false }],
  basis: ['Amounts leave VAT out.'],
};

describe('BillPaymentHistoryCard', () => {
  beforeEach(() => {
    clearReportBlocks();
    authState.permissions = { reports: true, purchasePrice: true, parties: true };
    apiMocks.billPaymentHistory.mockReset().mockResolvedValue(SERVICE_HISTORY);
  });

  it('shows the bill then each payment with the balance left after it', async () => {
    renderWithProviders(<BillPaymentHistoryCard type="service" id="svc-1" />);

    await screen.findByText('Service order');
    const rows = screen.getAllByRole('row').filter((row) => row.dataset.entryKind);
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.lastElementChild.textContent)).toEqual([
      'Rs 10,000.00', 'Rs 8,000.00', 'Rs 6,000.00', 'Rs 4,000.00',
    ]);
    expect(within(rows[1]).getByText('Paid on this bill')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Payment-in')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Part of a Rs 3,000.00 payment; the rest went to older bills.')).toBeInTheDocument();
    expect(within(rows[3]).getByText('Week 2')).toBeInTheDocument();
    expect(screen.getByText(/Balance left: Rs 4,000.00/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Receive payment/ })).toBeInTheDocument();
    expect(apiMocks.billPaymentHistory).toHaveBeenCalledWith('service', 'svc-1', { force: true });
  });

  it('offers no Receive button on a walk-in bill', async () => {
    apiMocks.billPaymentHistory.mockResolvedValue({ ...SERVICE_HISTORY, bill: { ...SERVICE_HISTORY.bill, party: null } });
    renderWithProviders(<BillPaymentHistoryCard type="service" id="svc-1" />);
    await screen.findByText('Service order');
    expect(screen.queryByRole('button', { name: /Receive payment/ })).not.toBeInTheDocument();
    expect(screen.getByText(/raise "Amount received" on the bill/)).toBeInTheDocument();
  });
});

describe('FinancialStatements', () => {
  beforeEach(() => {
    clearReportBlocks();
    window.localStorage.clear();
    authState.permissions = { reports: true, purchasePrice: true, parties: true };
    apiMocks.financialStatements.mockReset().mockResolvedValue(STATEMENTS);
  });

  it('shows equal Dr and Cr totals, unknown lines by label and the no-cost warning', async () => {
    renderWithProviders(<FinancialStatements statement="trading" />, { route: '/app/reports/trading-account' });

    await screen.findByText('Gross profit c/d');
    const totals = document.querySelectorAll('[data-total]');
    expect(totals).toHaveLength(2);
    expect(totals[0].textContent).toBe(totals[1].textContent);
    expect(totals[0].textContent).toContain('11,150.00');
    expect(screen.getByText('A line added later')).toBeInTheDocument();
    expect(screen.getByText(/2 items in stock have no purchase price/)).toBeInTheDocument();
    expect(screen.getByText('Trading Account for 2083/84 (17 Jul 2026 – 17 Dec 2026)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sales' })).toHaveAttribute(
      'href',
      '/app/reports/item-party?side=sales&groupBy=item&from=2026-07-17&to=2026-12-17',
    );
  });

  it('sends the saved direct expenses with the request', async () => {
    window.localStorage.setItem('fs-direct-expenses:biz-1', JSON.stringify(['Freight', 'Labour']));
    renderWithProviders(<FinancialStatements statement="profit-loss" />, { route: '/app/reports/profit-loss?from=2026-07-17&to=2026-12-17' });
    await waitFor(() => expect(apiMocks.financialStatements).toHaveBeenCalled());
    expect(apiMocks.financialStatements.mock.calls[0][0]).toEqual({
      from: '2026-07-17',
      to: '2026-12-17',
      directExpenseCategories: 'Freight,Labour',
    });
  });

  it('never loads the statements for staff who may not see purchase prices', async () => {
    authState.permissions = { reports: true, purchasePrice: false };
    renderWithProviders(<FinancialStatements statement="balance-sheet" />, { route: '/app/reports/balance-sheet' });
    expect(await screen.findByText('Ask the owner for access')).toBeInTheDocument();
    expect(apiMocks.financialStatements).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Trading Account' })).not.toBeInTheDocument();
  });

  it('shows the owner note when the server answers COST_HIDDEN', async () => {
    const error = Object.assign(new Error('Cost prices are hidden for you.'), {
      status: 403,
      payload: { code: 'COST_HIDDEN', message: 'Cost prices are hidden for you.' },
    });
    apiMocks.financialStatements.mockRejectedValue(error);
    renderWithProviders(<FinancialStatements statement="trading" />, { route: '/app/reports/trading-account' });
    expect(await screen.findByText('Ask the owner for access')).toBeInTheDocument();
    expect(screen.getByText('Cost prices are hidden for you.')).toBeInTheDocument();
  });
});
