import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import GoldLoanDetail from '../../pages/goldLoans/GoldLoanDetail.jsx';
import PaymentDialog from './PaymentDialog.jsx';
import { CloseLoanDialog } from './LoanActionDialogs.jsx';
import PartyGoldLoansSection from './PartyGoldLoansSection.jsx';
import GoldLoansRoute from './GoldLoansRoute.jsx';
import { resetGoldLoansAddonGone } from '../../lib/goldLoans/access.js';

const state = vi.hoisted(() => ({
  levels: { goldLoans: 'manage' },
  // Kept as one object per test so the screens see a steady profile, as in the app.
  context: { settings: {}, businessProfile: { modules: { goldLoans: true } }, reloadSettings: () => {} },
}));

vi.mock('../../lib/auth.jsx', async () => {
  const actual = await vi.importActual('../../lib/auth.jsx');
  const canViewFeature = (key) => Boolean(state.levels[key]);
  const canManageFeature = (key) => state.levels[key] === 'manage';
  return { ...actual, useAuth: () => ({ businessId: 'biz-1', role: 'staff', canViewFeature, canManageFeature }) };
});

vi.mock('../../lib/business/businessSettings.jsx', async () => {
  const actual = await vi.importActual('../../lib/business/businessSettings.jsx');
  return { ...actual, useBusinessSettings: () => state.context };
});

const apiMocks = vi.hoisted(() => ({
  getGoldLoan: vi.fn(),
  getGoldLoanClient: vi.fn(),
  getGoldLoanQuote: vi.fn(),
  payGoldLoan: vi.fn(),
  closeGoldLoan: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return { ...actual, api: { ...actual.api, ...apiMocks } };
});

vi.mock('../form/FlexibleDateInput.jsx', () => ({
  default: ({ id, value, onChange, disabled }) => (
    <input id={id} type="date" value={value || ''} onChange={onChange} disabled={disabled} />
  ),
}));

vi.mock('../form/PaymentMethodFields.jsx', () => ({
  default: ({ value, onChange }) => (
    <select
      aria-label="Payment method"
      value={value.paymentMethod}
      onChange={(event) => onChange(event.target.value === 'bank'
        ? { paymentMethod: 'bank', bankId: 'bank-1' }
        : { paymentMethod: 'cash', bankId: '' })}
    >
      <option value="cash">Cash</option>
      <option value="bank">Bank</option>
    </select>
  ),
}));

// The worked example: 1,00,000 cash given 75 days back at 2% a month.
const LOAN = {
  id: 'loan-1',
  loanNo: 'GL-0001',
  status: 'active',
  party: { id: 'party-1', name: 'Sita Gurung', phone: '9800000000' },
  startDate: '2026-10-17',
  dueDate: '2027-10-17',
  isOverdue: false,
  interestRate: 2,
  ratePeriod: 'month',
  interestMethod: 'day',
  minimumDays: 0,
  termMonths: 12,
  totalValue: 300000,
  items: [
    { id: 'item-1', serial: 'GL-0001-1', description: 'Necklace', purity: '22K', grossWeight: 25, netWeight: 23.3276, netWeightTola: 2, value: 300000, photos: [] },
  ],
  figures: { asOf: '2026-12-31', principal: 70000, capitalised: 0, interestDue: 1400, totalDue: 71400, days: 30, chargedThrough: '2026-11-30' },
  transactions: [
    { id: 'tx-1', kind: 'disburse', txDate: '2026-10-17', createdAt: '2026-10-17T05:00:00Z', amount: 100000, paymentMethod: 'cash' },
    { id: 'tx-2', kind: 'payment', txDate: '2026-11-30', createdAt: '2026-11-30T05:00:00Z', amount: 33000, interestPart: 3000, capitalisedPart: 0, principalPart: 30000, paymentMethod: 'bank', bank: { id: 'bank-1', name: 'NIC Asia' } },
  ],
};
const DAY_45 = { loanNo: 'GL-0001', status: 'active', asOf: '2026-11-30', principal: 100000, capitalised: 0, interestDue: 3000, exactInterestDue: 3000, totalDue: 103000 };
const TODAY = { loanNo: 'GL-0001', status: 'active', asOf: '2026-12-31', principal: 70000, capitalised: 0, interestDue: 1400, exactInterestDue: 1400, totalDue: 71400 };

function renderDetail() {
  return renderWithProviders(
    <Routes>
      <Route path="/app/gold-loans/:loanId" element={<GoldLoanDetail />} />
    </Routes>,
    { route: '/app/gold-loans/loan-1' },
  );
}

beforeEach(() => {
  state.levels = { goldLoans: 'manage' };
  state.context = { settings: {}, businessProfile: { modules: { goldLoans: true } }, reloadSettings: () => {} };
  Object.values(apiMocks).forEach((mock) => mock.mockReset());
  apiMocks.getGoldLoan.mockResolvedValue(LOAN);
  apiMocks.getGoldLoanClient.mockResolvedValue({ party: LOAN.party, kyc: null, loans: [] });
});

afterEach(() => resetGoldLoansAddonGone());

describe('loan page', () => {
  it('staff who can only view see the loan but no money, edit or void buttons', async () => {
    state.levels = { goldLoans: 'view' };
    renderDetail();
    expect(await screen.findByTestId('gl-loan-card')).toHaveTextContent('GL-0001');
    expect(screen.getAllByTestId('gl-history-row')).toHaveLength(2);
    expect(screen.queryByTestId('gl-money-actions')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit details/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^void$/i })).not.toBeInTheDocument();
  });

  it('managers get the money buttons and Void on the newest entry only', async () => {
    renderDetail();
    expect(await screen.findByTestId('gl-money-actions')).toBeInTheDocument();
    const rows = screen.getAllByTestId('gl-history-row');
    // Newest first: the payment, then the money given.
    expect(rows[0]).toHaveTextContent(/3,000/);
    expect(rows[0]).toHaveTextContent(/30,000/);
    expect(within(rows[0]).getByRole('button', { name: /void/i })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole('button', { name: /void/i })).not.toBeInTheDocument();
  });

  it('a closed loan has no money buttons even for managers', async () => {
    apiMocks.getGoldLoan.mockResolvedValue({ ...LOAN, status: 'closed', closedOn: '2026-12-31' });
    renderDetail();
    await screen.findByTestId('gl-loan-card');
    expect(screen.queryByTestId('gl-money-actions')).not.toBeInTheDocument();
  });
});

describe('take payment', () => {
  it('previews 3,000 interest and 30,000 principal for 33,000 on day 45, and saves once on a double click', async () => {
    apiMocks.getGoldLoanQuote.mockResolvedValue(DAY_45);
    let release;
    apiMocks.payGoldLoan.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({
        payment: { id: 'tx-2', txDate: '2026-11-30', amount: 33000 },
        split: { amount: 33000, interestPart: 3000, capitalisedPart: 0, principalPart: 30000 },
        loan: { ...LOAN, figures: { ...LOAN.figures, principal: 70000, totalDue: 70000 } },
      });
    }));
    const onSaved = vi.fn();
    renderWithProviders(<PaymentDialog isOpen loan={LOAN} onClose={() => {}} onSaved={onSaved} />);

    await waitFor(() => expect(screen.getByTestId('gl-quote')).toHaveTextContent(/1,03,000|103,000/));
    fireEvent.change(document.getElementById('gl-pay-date'), { target: { value: '2026-11-30' } });
    fireEvent.change(document.getElementById('gl-pay-amount'), { target: { value: '33000' } });
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'bank' } });

    const preview = await screen.findByTestId('gl-split-preview');
    expect(preview).toHaveTextContent(/3,000/);
    expect(preview).toHaveTextContent(/30,000/);

    const form = document.getElementById('gold-loan-payment-form');
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(apiMocks.payGoldLoan).toHaveBeenCalledTimes(1));
    release();

    const [loanId, body, options] = apiMocks.payGoldLoan.mock.calls[0];
    expect(loanId).toBe('loan-1');
    expect(body).toMatchObject({ amount: 33000, date: '2026-11-30', paymentMethod: 'bank', bankId: 'bank-1', interestOnly: false });
    expect(options.idempotencyKey).toEqual(expect.any(String));
    const split = await screen.findByTestId('gl-payment-split');
    expect(split).toHaveTextContent(/30,000/);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(apiMocks.payGoldLoan).toHaveBeenCalledTimes(1);
  });

  it('keeps the same key when a failed save is tried again', async () => {
    apiMocks.getGoldLoanQuote.mockResolvedValue(TODAY);
    const offline = Object.assign(new Error('Network down'), { status: 0 });
    apiMocks.payGoldLoan.mockRejectedValueOnce(offline).mockResolvedValueOnce({
      payment: { id: 'tx-3' }, split: { amount: 1400, interestPart: 1400, capitalisedPart: 0, principalPart: 0 }, loan: LOAN,
    });
    renderWithProviders(<PaymentDialog isOpen loan={LOAN} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('gl-quote')).toHaveTextContent(/71,400/));
    fireEvent.change(document.getElementById('gl-pay-amount'), { target: { value: '1400' } });
    const form = document.getElementById('gold-loan-payment-form');
    fireEvent.submit(form);
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    fireEvent.submit(form);
    await screen.findByTestId('gl-payment-split');
    const keys = apiMocks.payGoldLoan.mock.calls.map(([, , options]) => options.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('close loan', () => {
  it('takes 71,400 today with nothing waived', async () => {
    apiMocks.getGoldLoanQuote.mockResolvedValue(TODAY);
    apiMocks.closeGoldLoan.mockResolvedValue({ payment: { id: 'tx-9' }, paid: 71400, waived: 0, loan: { ...LOAN, status: 'closed' } });
    renderWithProviders(<CloseLoanDialog isOpen loan={LOAN} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('gl-quote')).toHaveTextContent(/71,400/));
    await waitFor(() => expect(screen.getByRole('button', { name: /close loan/i })).not.toBeDisabled());
    fireEvent.submit(document.getElementById('gold-loan-close-form'));
    await waitFor(() => expect(apiMocks.closeGoldLoan).toHaveBeenCalledTimes(1));
    const [, body, options] = apiMocks.closeGoldLoan.mock.calls[0];
    expect(body).toMatchObject({ amount: 71400, waive: 0, paymentMethod: 'cash' });
    expect(options.idempotencyKey).toEqual(expect.any(String));
  });

  it('asks the server again when the amount no longer matches', async () => {
    apiMocks.getGoldLoanQuote.mockResolvedValueOnce(TODAY).mockResolvedValue({ ...TODAY, interestDue: 1446.67, totalDue: 71446.67 });
    const mismatch = Object.assign(new Error('Amount must be exactly the amount owed'), {
      status: 400,
      payload: { errorCode: 'CLOSE_AMOUNT_MISMATCH', required: 71446.67, interestDue: 1446.67, waive: 0 },
    });
    apiMocks.closeGoldLoan.mockRejectedValueOnce(mismatch);
    renderWithProviders(<CloseLoanDialog isOpen loan={LOAN} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /close loan/i })).not.toBeDisabled());
    fireEvent.submit(document.getElementById('gold-loan-close-form'));
    await waitFor(() => expect(screen.getByTestId('gl-quote')).toHaveTextContent(/71,446\.67/));
    expect(apiMocks.getGoldLoanQuote).toHaveBeenCalledTimes(2);
  });
});

describe('shops without the add-on', () => {
  beforeEach(() => {
    state.context = { settings: {}, businessProfile: { modules: {} }, reloadSettings: () => {} };
  });

  it('show no Gold loans part on a party', () => {
    const { container } = renderWithProviders(<PartyGoldLoansSection party={{ id: 'party-1', name: 'Sita' }} />);
    expect(container).toBeEmptyDOMElement();
    expect(apiMocks.getGoldLoanClient).not.toHaveBeenCalled();
  });

  it('are sent from a gold loan address back to the dashboard', async () => {
    renderWithProviders(
      <Routes>
        <Route path="/app" element={<p>Dashboard</p>} />
        <Route path="/app/gold-loans" element={<GoldLoansRoute><p>Loans list</p></GoldLoansRoute>} />
      </Routes>,
      { route: '/app/gold-loans' },
    );
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Loans list')).not.toBeInTheDocument();
  });
});
