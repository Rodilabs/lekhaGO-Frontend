import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import BillPaymentsList from './BillPaymentsList.jsx';
import BillPaymentMethod from './BillPaymentMethod.jsx';
import MoneyPositionCards from '../finance/MoneyPositionCards.jsx';
import BankStatement from '../../pages/finance/BankStatement.jsx';
import BillDetail from '../../pages/bills/BillDetail.jsx';
import { clearReportBlocks } from '../../lib/accounts/access.js';

const authState = vi.hoisted(() => ({
  permissions: { reports: true, purchasePrice: true, parties: true, banks: true, purchases: true },
}));

vi.mock('../../lib/auth.jsx', async () => {
  const actual = await vi.importActual('../../lib/auth.jsx');
  return {
    ...actual,
    useAuth: () => ({
      businessId: 'biz-1',
      role: 'owner',
      canViewFeature: (key) => Boolean(authState.permissions[key]),
      canManageFeature: (key) => Boolean(authState.permissions[key]),
    }),
  };
});

vi.mock('../../lib/business/businessSettings.jsx', async () => {
  const actual = await vi.importActual('../../lib/business/businessSettings.jsx');
  return { ...actual, useBusinessSettings: () => ({ settings: {}, businessProfile: {} }) };
});

const apiMocks = vi.hoisted(() => ({
  billPaymentHistory: vi.fn(),
  bankStatement: vi.fn(),
  getMoneyPosition: vi.fn(),
  getPurchase: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return { ...actual, api: { ...actual.api, ...apiMocks } };
});

vi.mock('../form/FlexibleDateInput.jsx', () => ({
  default: ({ id, value, onChange }) => <input id={id} type="date" value={value} onChange={onChange} />,
}));

// The purchase from the test plan: Rs 1,000, 400 by bank on the 29th, 300 cash
// on the 30th, then 200 from a party payment-out.
const PURCHASE_HISTORY = {
  bill: {
    type: 'purchase', id: 'pur-1', number: 'PUR-7', date: '2026-12-20', status: 'due',
    party: { id: 'sup-1', name: 'Hari Supplier' }, grandTotal: 1000, recordedPaid: 900, isCancelled: false,
  },
  entries: [],
  payments: [
    { kind: 'payment', source: 'bill', id: 'pay-1', date: '2026-12-29', amount: 400, paymentMethod: 'bank', bank: { id: 'bank-1', name: 'NIC Asia' }, label: 'NIC Asia', balance: 600 },
    { kind: 'payment', source: 'bill', id: 'pay-2', date: '2026-12-30', amount: 300, paymentMethod: 'cash', bank: null, label: 'Cash', balance: 300 },
    { kind: 'payment', source: 'party_payment', id: 'tx-1', partyTransactionId: 'tx-1', date: '2026-12-30', amount: 200, transactionAmount: 200, paymentMethod: 'cash', bank: null, label: 'Cash', balance: 100 },
  ],
  totals: { billed: 1000, paid: 900, paidOnBill: 700, paidFromPartyPayments: 200, due: 100, overpaid: 0, installments: 3 },
};

const STATEMENT = {
  bank: { id: 'bank-1', name: 'NIC Asia', accountName: 'Shop', accountNumber: '0012', branchName: 'Butwal', isActive: true, openingBalance: 5000 },
  from: '2026-12-01',
  to: '2026-12-30',
  opening: 5000,
  in: 1300,
  out: 500,
  closing: 5800,
  count: 3,
  reconciliation: { computedBalance: 5800, recordedBalance: 5800, difference: 0, matches: true },
  entries: [
    { id: 'purchase:pur-1:2026-12-29:bank:bank-1', source: 'purchase', sourceId: 'pur-1', kind: 'out', date: '2026-12-29', amount: 400, billAmount: 1000, balance: 5800, category: 'Purchases', partyId: 'sup-1', partyName: 'Hari Supplier', note: '', invoiceNo: 'PUR-7' },
    { id: 'party:tx-9', source: 'party', sourceId: 'tx-9', kind: 'in', date: '2026-12-20', amount: 1300, billAmount: 1300, balance: 6200, category: 'Money In', partyId: 'cus-1', partyName: 'Sita', note: '', invoiceNo: null },
    { id: 'sale:s-1', source: 'sale', sourceId: 's-1', kind: 'out', date: '2026-12-10', amount: 100, billAmount: 100, balance: 4900, category: 'Sales', partyId: null, partyName: null, note: '', invoiceNo: 'S-1' },
  ],
  entriesFiltered: false,
  total: 3,
  limit: 50,
  offset: 0,
};

function renderStatement(route = '/app/banks/bank-1/statement') {
  return renderWithProviders(
    <Routes>
      <Route path="/app/banks/:bankId/statement" element={<BankStatement />} />
      <Route path="/app/bills/:type/:id" element={<p>Bill page</p>} />
      <Route path="/app/reports" element={<p>Party statement</p>} />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  clearReportBlocks();
  authState.permissions = { reports: true, purchasePrice: true, parties: true, banks: true, purchases: true };
  Object.values(apiMocks).forEach((mock) => mock.mockReset());
  apiMocks.billPaymentHistory.mockResolvedValue(PURCHASE_HISTORY);
  apiMocks.bankStatement.mockResolvedValue(STATEMENT);
});

describe('Payments on this bill', () => {
  it('shows each payment in its own method, party payments marked, and the server totals', async () => {
    renderWithProviders(<BillPaymentsList type="purchase" id="pur-1" showDetailsLink />);

    const list = await screen.findByTestId('bill-payments-list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('NIC Asia')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Rs 400.00')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Due after: Rs 600.00')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Cash')).toBeInTheDocument();
    expect(within(rows[1]).queryByText('From party payment')).not.toBeInTheDocument();
    expect(within(rows[2]).getByText('From party payment')).toBeInTheDocument();
    expect(screen.getByText('Paid in 2 ways')).toBeInTheDocument();
    expect(screen.getByTestId('bill-payments-paid')).toHaveTextContent('Rs 900.00');
    expect(screen.getByTestId('bill-payments-due')).toHaveTextContent('Rs 100.00');
    expect(screen.getByRole('link', { name: /Open details/ })).toHaveAttribute('href', '/app/bills/purchase/pur-1?tab=payments');
    expect(apiMocks.billPaymentHistory).toHaveBeenCalledWith('purchase', 'pur-1', { force: true });
  });

  it('asks nothing of the server for staff without Reports access', async () => {
    authState.permissions = { purchases: true };
    renderWithProviders(<BillPaymentsList type="purchase" id="pur-1" />);
    expect(await screen.findByText(/need Reports access/)).toBeInTheDocument();
    expect(apiMocks.billPaymentHistory).not.toHaveBeenCalled();
  });

  it('never labels a bill paid two ways by its last-picked method alone', () => {
    const purchase = { paymentMethod: 'cash' };
    const { rerender } = renderWithProviders(<BillPaymentMethod source={purchase} />);
    expect(screen.getByText('Cash')).toBeInTheDocument();
    rerender(<BillPaymentMethod source={purchase} payments={PURCHASE_HISTORY.payments} />);
    expect(screen.getByText('Several methods')).toBeInTheDocument();
    expect(screen.getByText('NIC Asia · Cash')).toBeInTheDocument();
  });
});

describe('Bill detail page', () => {
  it('shows the server figures and the payment history tab', async () => {
    apiMocks.getPurchase.mockResolvedValue({
      id: 'pur-1', invoiceNo: 'PUR-7', purchaseDate: '2026-12-20', status: 'due', grandTotal: 1000, amountReceived: 700,
      PurchaseItems: [{ id: 'i1', description: 'Gold chain', quantity: 1, unitPrice: 1000, lineTotal: 1000 }],
    });
    renderWithProviders(
      <Routes><Route path="/app/bills/:type/:id" element={<BillDetail />} /></Routes>,
      { route: '/app/bills/purchase/pur-1' },
    );

    // Paid counts the party payment too: 900, not the bill row's 700.
    await waitFor(() => expect(screen.getByTestId('bill-detail-paid')).toHaveTextContent('Rs 900.00'));
    expect(screen.getByTestId('bill-detail-total')).toHaveTextContent('Rs 1,000.00');
    expect(screen.getByTestId('bill-detail-due')).toHaveTextContent('Rs 100.00');
    expect(screen.getByText('Several methods')).toBeInTheDocument();
    expect(await screen.findByText('Gold chain')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Transaction history/ }));
    expect(await screen.findByText('Payment history')).toBeInTheDocument();
  });
});

describe('Bank statement', () => {
  it('opens on this month with the summary, rows newest first and links to each bill', async () => {
    renderStatement();

    await screen.findByRole('heading', { name: 'NIC Asia' });
    const query = apiMocks.bankStatement.mock.calls[0];
    expect(query[0]).toBe('bank-1');
    expect(query[1]).toMatchObject({ limit: 50, offset: 0 });
    expect(query[1].from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(screen.getByText('Opening').closest('div')).toHaveTextContent('Rs 5,000.00');
    expect(screen.getByText('Closing').closest('div')).toHaveTextContent('Rs 5,800.00');

    const rows = screen.getAllByTestId('statement-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Bill total Rs 1,000.00')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/app/bills/purchase/pur-1?tab=payments');
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '/app/reports?tab=party&partyId=cus-1');
    expect(screen.queryByTestId('statement-mismatch')).not.toBeInTheDocument();
  });

  it('never hides a saved balance that differs from the transactions', async () => {
    apiMocks.bankStatement.mockResolvedValue({
      ...STATEMENT,
      reconciliation: { computedBalance: 5800, recordedBalance: 6100, difference: 300, matches: false },
    });
    renderStatement();
    const warning = await screen.findByTestId('statement-mismatch');
    expect(warning).toHaveTextContent(
      'This bank’s saved balance (Rs 6,100.00) differs from its transactions (Rs 5,800.00) by Rs 300.00. Please contact support.',
    );
  });

  it('filters money in and says the totals still cover everything', async () => {
    renderStatement();
    await screen.findByRole('heading', { name: 'NIC Asia' });
    fireEvent.click(screen.getByRole('button', { name: 'In' }));
    await waitFor(() => expect(apiMocks.bankStatement.mock.calls.at(-1)[1]).toMatchObject({ direction: 'in' }));
    expect(screen.getByTestId('statement-direction-note')).toHaveTextContent('Showing money in only; totals cover everything.');
  });

  it('covers the whole history on All time and the dates from a Day Book link', async () => {
    renderStatement('/app/banks/bank-1/statement?range=custom&from=2026-12-30&to=2026-12-30');
    await screen.findByRole('heading', { name: 'NIC Asia' });
    expect(apiMocks.bankStatement.mock.calls[0][1]).toMatchObject({ from: '2026-12-30', to: '2026-12-30' });

    fireEvent.click(screen.getByRole('button', { name: 'All time' }));
    await waitFor(() => {
      const params = apiMocks.bankStatement.mock.calls.at(-1)[1];
      expect(params.from).toBeUndefined();
      expect(params.to).toBeUndefined();
    });
  });
});

describe('Dashboard cash and bank cards', () => {
  it('shows the Day Book closings and opens the Day Book and each statement', async () => {
    apiMocks.getMoneyPosition.mockResolvedValue({
      asOf: '2026-12-30',
      cashInHand: 12450,
      cashToday: { opening: 10000, in: 3200, out: 750 },
      bankTotal: 85200,
      otherTotal: 0,
      total: 97650,
      accounts: [
        { id: 'cash', type: 'cash', name: 'Cash in Hand', closing: 12450, in: 3200, out: 750 },
        { id: 'bank-1', type: 'bank', name: 'NIC Asia', closing: 85200, in: 0, out: 400, recordedBalance: 85500, isActive: true },
      ],
    });
    renderWithProviders(<MoneyPositionCards />);

    await waitFor(() => expect(screen.getByTestId('cash-in-hand')).toHaveTextContent('Rs 12,450.00'));
    expect(screen.getByTestId('bank-total')).toHaveTextContent('Rs 85,200.00');
    expect(screen.getByTestId('cash-in-hand-card')).toHaveAttribute('href', '/app/reports?tab=day-book');
    const bank = screen.getByTestId('bank-position-bank-1');
    expect(bank).toHaveAttribute('href', '/app/banks/bank-1/statement');
    expect(within(bank).getByText('Saved balance differs')).toBeInTheDocument();
    expect(screen.getByText('Today: +Rs 3,200.00 in, −Rs 750.00 out')).toBeInTheDocument();
  });
});
