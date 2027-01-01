import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import BillPaymentHistoryCard, { HISTORY_PAGE_SIZE, SAVED_NOTICE_MS } from './BillPaymentHistoryCard.jsx';
import BillDetail from '../../pages/bills/BillDetail.jsx';
import { clearReportBlocks } from '../../lib/accounts/access.js';
import { distinctPaymentMethodOptions, filterEntriesByMethod } from '../../lib/accounts/billPayments.js';

vi.mock('../../lib/auth.jsx', async () => {
  const actual = await vi.importActual('../../lib/auth.jsx');
  const allowed = { reports: true, purchasePrice: true, parties: true, banks: true, purchases: true, sales: true };
  return {
    ...actual,
    useAuth: () => ({
      businessId: 'biz-1',
      role: 'owner',
      canViewFeature: (key) => Boolean(allowed[key]),
      canManageFeature: (key) => Boolean(allowed[key]),
    }),
  };
});

vi.mock('../../lib/business/businessSettings.jsx', async () => {
  const actual = await vi.importActual('../../lib/business/businessSettings.jsx');
  return { ...actual, useBusinessSettings: () => ({ settings: {}, businessProfile: {} }) };
});

const apiMocks = vi.hoisted(() => ({
  billPaymentHistory: vi.fn(),
  getSale: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return { ...actual, api: { ...actual.api, ...apiMocks } };
});

// The receive-payment form itself is tested elsewhere; here it only reports a save.
vi.mock('./ReceivePaymentDialog.jsx', () => ({
  default: ({ isOpen, onSaved }) => (isOpen ? <button type="button" onClick={() => onSaved({ id: 'tx-new' })}>Fake save</button> : null),
}));

const BILL = {
  type: 'sale', id: 'sale-1', number: 'S-9', date: '2026-12-01', status: 'due',
  party: { id: 'cus-1', name: 'Sita' }, grandTotal: 10000, isCancelled: false,
};

function payment(index, method) {
  const bank = method === 'bank' ? { id: 'bank-1', name: 'NIC Asia' } : null;
  return {
    kind: 'payment',
    source: 'bill',
    id: `pay-${index}`,
    date: '2026-12-02',
    amount: 100,
    paymentMethod: method,
    bank,
    label: bank ? bank.name : 'Cash',
    balance: 10000 - 100 * index,
  };
}

function history(count) {
  const payments = Array.from({ length: count }, (_, index) => payment(index + 1, index % 2 ? 'bank' : 'cash'));
  return {
    bill: BILL,
    entries: [{ kind: 'bill', date: '2026-12-01', amount: 10000, balance: 10000, label: 'Billed' }, ...payments],
    payments,
    totals: { billed: 10000, paid: count * 100, due: 10000 - count * 100, overpaid: 0, installments: count },
  };
}

const paymentRows = () => document.querySelectorAll('tr[data-entry-kind="payment"]');

beforeEach(() => {
  clearReportBlocks();
  Object.values(apiMocks).forEach((mock) => mock.mockReset());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Paid by choices', () => {
  it('keep the bill row and only the payments made one way', () => {
    const { entries, payments } = history(4);
    expect(distinctPaymentMethodOptions(payments)).toEqual([
      { key: 'cash', label: 'Cash' },
      { key: 'bank:bank-1', label: 'NIC Asia' },
    ]);
    const cashOnly = filterEntriesByMethod(entries, 'cash');
    expect(cashOnly.map((entry) => entry.id || entry.kind)).toEqual(['bill', 'pay-1', 'pay-3']);
    expect(filterEntriesByMethod(entries, '')).toHaveLength(5);
  });

  it('on the bill page open the history with only that method, and All transactions shows everything', async () => {
    apiMocks.billPaymentHistory.mockResolvedValue(history(4));
    apiMocks.getSale.mockResolvedValue({ id: 'sale-1', invoiceNo: 'S-9', grandTotal: 10000, SaleItems: [] });
    renderWithProviders(
      <Routes><Route path="/app/bills/:type/:id" element={<BillDetail />} /></Routes>,
      { route: '/app/bills/sale/sale-1' },
    );

    fireEvent.click(await screen.findByRole('button', { name: 'NIC Asia' }));
    expect(await screen.findByTestId('bill-history-method-filter')).toHaveTextContent('Showing NIC Asia payments only');
    await waitFor(() => expect(paymentRows()).toHaveLength(2));
    paymentRows().forEach((row) => expect(row).toHaveTextContent('NIC Asia'));
    expect(screen.getByRole('button', { name: 'NIC Asia' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Cash' }));
    await waitFor(() => expect(paymentRows()).toHaveLength(2));
    paymentRows().forEach((row) => expect(row).toHaveTextContent('Cash'));

    fireEvent.click(screen.getByTestId('bill-method-all'));
    await waitFor(() => expect(paymentRows()).toHaveLength(4));
    expect(screen.queryByTestId('bill-history-method-filter')).not.toBeInTheDocument();
  });
});

describe('Payment history card', () => {
  it('hides "Payment saved." after 3 seconds', async () => {
    apiMocks.billPaymentHistory.mockResolvedValue(history(2));
    renderWithProviders(<BillPaymentHistoryCard type="sale" id="sale-1" />);

    fireEvent.click(await screen.findByRole('button', { name: /Receive payment/ }));
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Fake save' }));
    expect(screen.getByText('Payment saved.')).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(SAVED_NOTICE_MS - 100); });
    expect(screen.getByText('Payment saved.')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByText('Payment saved.')).not.toBeInTheDocument();
  });

  it('shows a first batch of a long history and the rest as the list is scrolled', async () => {
    apiMocks.billPaymentHistory.mockResolvedValue(history(HISTORY_PAGE_SIZE * 2 + 5));
    renderWithProviders(<BillPaymentHistoryCard type="sale" id="sale-1" />);

    const more = await screen.findByTestId('bill-history-more');
    // The bill row plus the first batch.
    expect(paymentRows()).toHaveLength(HISTORY_PAGE_SIZE - 1);
    fireEvent.click(within(more).getByRole('button'));
    expect(paymentRows()).toHaveLength(HISTORY_PAGE_SIZE * 2 - 1);
    fireEvent.click(within(screen.getByTestId('bill-history-more')).getByRole('button'));
    expect(paymentRows()).toHaveLength(HISTORY_PAGE_SIZE * 2 + 5);
    expect(screen.queryByTestId('bill-history-more')).not.toBeInTheDocument();
  });
});
