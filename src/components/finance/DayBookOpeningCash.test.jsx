import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DayBookReport from './DayBookReport.jsx';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import { shopTodayISO } from '../../lib/dates/shopDay.js';

const authState = vi.hoisted(() => ({ role: 'owner', manage: { reports: true, settings: true } }));

vi.mock('../../lib/auth.jsx', async () => {
  const actual = await vi.importActual('../../lib/auth.jsx');
  return {
    ...actual,
    useAuth: () => ({
      businessId: 'biz-1',
      role: authState.role,
      canViewFeature: () => true,
      canManageFeature: (key) => Boolean(authState.manage[key]),
    }),
  };
});

vi.mock('../../lib/business/businessSettings.jsx', async () => {
  const actual = await vi.importActual('../../lib/business/businessSettings.jsx');
  return { ...actual, useBusinessSettings: () => ({ settings: {}, saveSettings: vi.fn() }) };
});

const apiMocks = vi.hoisted(() => ({
  dayBookReport: vi.fn(),
  previewDayBookCashAdjustment: vi.fn(),
  createDayBookCashAdjustment: vi.fn(),
  deleteDayBookCashAdjustment: vi.fn(),
  dayBookCashAdjustments: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return { ...actual, api: { ...actual.api, ...apiMocks } };
});

vi.mock('../form/FlexibleDateInput.jsx', () => ({
  default: ({ id, value, onChange }) => <input id={id} type="date" value={value} onChange={onChange} />,
}));

vi.mock('./DayBookCharts.jsx', () => ({
  MoneyFlowChart: () => <div data-testid="flow-chart" />,
  MoneyOnHandChart: () => <div data-testid="on-hand-chart" />,
}));

// The Day Book opens on today in Nepal, whatever the machine's own zone.
const today = () => shopTodayISO();

const GROUP = { opening: 0, in: 0, out: 0, closing: 0, count: 0, inCount: 0, outCount: 0 };

/** Today's report as an older server sends it: no opening cash fields at all. */
function oldReport() {
  return {
    from: today(),
    to: today(),
    cashOpeningBalance: 0,
    accounts: [
      { id: 'cash', type: 'cash', name: 'Cash in Hand', opening: 3000, in: 1500, out: 200, closing: 4300, count: 2, inCount: 1, outCount: 1 },
    ],
    totals: {
      opening: 3000, in: 1500, out: 200, closing: 4300, count: 2, inCount: 1, outCount: 1,
      cash: { opening: 3000, in: 1500, out: 200, closing: 4300, count: 2, inCount: 1, outCount: 1 },
      bank: GROUP,
      other: GROUP,
    },
    series: [],
    entries: [
      { id: 'sale:1', kind: 'in', date: today(), amount: 1500, category: 'Sales', partyName: 'Walk-in', invoiceNo: 'SALE-1', accountId: 'cash', accountType: 'cash' },
    ],
    entriesFiltered: false,
    total: 1,
  };
}

/** The same day from a newer server with no choices saved. */
function newReportWithoutChoices() {
  const report = oldReport();
  report.accounts[0] = { ...report.accounts[0], carriedForward: 3000, adjustment: 0 };
  report.cashAdjustments = [];
  return report;
}

const SET_CHOICE = {
  id: 'adj-1', account: 'cash', date: today(), mode: 'set', amount: 700, note: 'Counted at 9am',
  createdBy: 'Sita', createdAt: `${today()}T03:15:00.000Z`, balanceBefore: 3000, balanceAfter: 700, effect: -2300,
};

function reportWithSetChoice() {
  const report = oldReport();
  report.accounts[0] = {
    ...report.accounts[0], carriedForward: 3000, adjustment: -2300, opening: 700, closing: 2000,
  };
  report.cashAdjustments = [SET_CHOICE];
  return report;
}

function cashCard() {
  return screen.getByRole('button', { name: /Cash in Hand/ });
}

describe('Day Book opening cash for a day', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.role = 'owner';
    authState.manage = { reports: true, settings: true };
    apiMocks.previewDayBookCashAdjustment.mockResolvedValue({
      date: today(), leftover: 3000, carriedForward: 3000, existing: [], results: { reset: 0, add: 3000, set: 0 },
    });
  });

  it('shows the same Cash in Hand card when no choice was ever saved', async () => {
    apiMocks.dayBookReport.mockResolvedValue(oldReport());
    const first = renderWithProviders(<DayBookReport />, { route: '/app/reports' });
    const before = (await screen.findByRole('button', { name: /Cash in Hand/ })).outerHTML;
    // An older server: no opening cash buttons at all.
    expect(screen.queryByRole('button', { name: "Set a day's opening cash" })).toBeNull();
    first.unmount();

    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });
    const after = (await screen.findByRole('button', { name: /Cash in Hand/ })).outerHTML;

    expect(after).toBe(before);
    expect(screen.queryByTestId('cash-choices')).toBeNull();
    expect(screen.queryByTestId('opening-cash-row')).toBeNull();
    expect(screen.getByRole('button', { name: "Set a day's opening cash" })).toBeTruthy();
  });

  it('breaks the cash card down and notes the choice at the top of its day', async () => {
    apiMocks.dayBookReport.mockResolvedValue(reportWithSetChoice());
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    const breakdown = await screen.findByTestId('cash-choices');
    expect(within(breakdown).getByText('Left from yesterday')).toBeTruthy();
    expect(within(breakdown).getByText('Rs 3,000.00')).toBeTruthy();
    expect(within(breakdown).getByText('Counted amount')).toBeTruthy();
    expect(within(breakdown).getByText('Rs 700.00')).toBeTruthy();
    expect(within(breakdown).getByText('−Rs 2,300.00')).toHaveClass('text-rose-600');
    expect(within(breakdown).getByText('Counted at 9am')).toBeTruthy();
    expect(within(breakdown).getByText('by Sita')).toBeTruthy();

    const row = screen.getByTestId('opening-cash-row');
    expect(row).toHaveTextContent('Opening cash: counted amount Rs 700.00 (was Rs 3,000.00)');
    // The note row comes before the day's entries and is not money in or out.
    const rows = within(row.closest('tbody')).getAllByRole('row');
    expect(rows[0]).toBe(row);
    expect(screen.getByText('Walk-in')).toBeTruthy();
  });

  it('labels an added amount with its sign', async () => {
    const report = reportWithSetChoice();
    report.cashAdjustments = [{ ...SET_CHOICE, mode: 'add', amount: 2000, balanceAfter: 5000, effect: 2000 }];
    apiMocks.dayBookReport.mockResolvedValue(report);
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    const breakdown = await screen.findByTestId('cash-choices');
    expect(within(breakdown).getByText('Added to what was left (+Rs 2,000.00)')).toBeTruthy();
    expect(within(breakdown).getByText('+Rs 2,000.00')).toHaveClass('text-emerald-600');
  });

  it('lets staff without reports manage see choices but not set or remove them', async () => {
    authState.role = 'staff';
    authState.manage = { reports: false, settings: false };
    apiMocks.dayBookReport.mockResolvedValue(reportWithSetChoice());
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    expect(await screen.findByTestId('cash-choices')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Set a day's opening cash" })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Opening cash history' })).toBeTruthy();
  });

  it('previews and saves a counted amount, then reloads the day book', async () => {
    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    apiMocks.createDayBookCashAdjustment.mockResolvedValue({ adjustment: SET_CHOICE, cash: {} });
    apiMocks.previewDayBookCashAdjustment.mockImplementation(async ({ amount }) => ({
      date: today(), leftover: 3000, carriedForward: 3000, existing: [],
      results: { reset: 0, add: 3000 + (amount || 0), set: amount ?? null },
    }));
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    fireEvent.click(screen.getByLabelText(/Use the counted amount/));
    fireEvent.change(screen.getByLabelText('Counted amount'), { target: { value: '700' } });

    await waitFor(() => expect(apiMocks.previewDayBookCashAdjustment).toHaveBeenLastCalledWith({ date: today(), amount: 700 }));
    await waitFor(() => expect(screen.getByTestId('opening-cash-preview'))
      .toHaveTextContent('Left from before: Rs 3,000.00 → Cash will start at Rs 700.00'));

    const callsBefore = apiMocks.dayBookReport.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(apiMocks.createDayBookCashAdjustment).toHaveBeenCalledWith({ mode: 'set', date: today(), amount: 700 }));
    await waitFor(() => expect(apiMocks.dayBookReport.mock.calls.length).toBeGreaterThan(callsBefore));
    expect(apiMocks.dayBookReport.mock.calls.at(-1)[1]).toEqual({ force: true });
  });

  it('leaves the amount out when starting from zero, and sends a taken-out amount as negative', async () => {
    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    apiMocks.createDayBookCashAdjustment.mockResolvedValue({ adjustment: SET_CHOICE, cash: {} });
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    fireEvent.click(screen.getByLabelText(/Start from zero/));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiMocks.createDayBookCashAdjustment).toHaveBeenCalledWith({ mode: 'reset', date: today() }));

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    fireEvent.click(screen.getByLabelText(/Add to what was left/));
    fireEvent.click(screen.getByRole('button', { name: 'Take out' }));
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Note (optional)'), { target: { value: 'Owner took some' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiMocks.createDayBookCashAdjustment).toHaveBeenLastCalledWith({
      mode: 'add', date: today(), amount: -500, note: 'Owner took some',
    }));
  });

  it('warns when the day already has a choice', async () => {
    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    apiMocks.previewDayBookCashAdjustment.mockResolvedValue({
      date: today(), leftover: 700, carriedForward: 3000, existing: [SET_CHOICE], results: { reset: 0, add: 700, set: null },
    });
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    expect(await screen.findByText('There is already an opening cash entry for this day; this one applies after it.')).toBeTruthy();
  });

  it('shows a backend validation message under its field', async () => {
    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    apiMocks.createDayBookCashAdjustment.mockRejectedValue(
      Object.assign(new Error('Bad request'), { status: 400, payload: { message: 'date cannot be more than a day ahead' } }),
    );
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    fireEvent.click(screen.getByLabelText(/Start from zero/));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('date cannot be more than a day ahead')).toBeTruthy();
    // The dialog stays open so the date can be fixed.
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

});

describe('Day Book opening cash removal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.role = 'owner';
    authState.manage = { reports: true, settings: true };
  });

  it('confirms with the balance before the choice, removes it and reloads', async () => {
    apiMocks.dayBookReport.mockResolvedValue(reportWithSetChoice());
    apiMocks.deleteDayBookCashAdjustment.mockResolvedValue({ deleted: true, id: 'adj-1', cash: {} });
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    const breakdown = await screen.findByTestId('cash-choices');
    const callsBefore = apiMocks.dayBookReport.mock.calls.length;
    fireEvent.click(within(breakdown).getByRole('button', { name: 'Remove' }));

    expect(await screen.findByText('Remove this opening cash entry? Cash in hand will go back to Rs 3,000.00.')).toBeTruthy();
    // Clicking Remove inside the card must not also pick the cash account.
    expect(apiMocks.dayBookReport.mock.calls.at(-1)[0].accountId).toBeUndefined();

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(apiMocks.deleteDayBookCashAdjustment).toHaveBeenCalledWith('adj-1'));
    await waitFor(() => expect(apiMocks.dayBookReport.mock.calls.length).toBeGreaterThan(callsBefore));
  });

  it('says the cash will be worked out again when the day has more than one choice', async () => {
    const report = reportWithSetChoice();
    report.cashAdjustments = [SET_CHOICE, { ...SET_CHOICE, id: 'adj-2', mode: 'add', amount: 300, balanceBefore: 700, balanceAfter: 1000, effect: 300 }];
    apiMocks.dayBookReport.mockResolvedValue(report);
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    const breakdown = await screen.findByTestId('cash-choices');
    fireEvent.click(within(breakdown).getAllByRole('button', { name: 'Remove' })[0]);
    expect(await screen.findByText('Remove this opening cash entry? Cash in hand will be worked out again without it.')).toBeTruthy();
  });
});

// Last on purpose: a 503 hides the controls until the page is loaded again,
// and that lasts for every later test in this file.
describe('Day Book opening cash before the migration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.role = 'owner';
    authState.manage = { reports: true, settings: true };
    apiMocks.previewDayBookCashAdjustment.mockResolvedValue({
      date: today(), leftover: 3000, carriedForward: 3000, existing: [], results: { reset: 0, add: 3000, set: 0 },
    });
  });

  it('hides the button for the rest of the page when the server says 503', async () => {
    apiMocks.dayBookReport.mockResolvedValue(newReportWithoutChoices());
    apiMocks.createDayBookCashAdjustment.mockRejectedValue(
      Object.assign(new Error('Unavailable'), { status: 503, payload: { message: 'Opening cash is not ready yet. Run the migration.' } }),
    );
    const view = renderWithProviders(<DayBookReport />, { route: '/app/reports' });

    fireEvent.click(await screen.findByRole('button', { name: "Set a day's opening cash" }));
    fireEvent.click(screen.getByLabelText(/Start from zero/));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Opening cash is not ready yet. Run the migration.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Set a day's opening cash" })).toBeNull();

    // Moving to another tab and back keeps it hidden until the page reloads.
    view.unmount();
    renderWithProviders(<DayBookReport />, { route: '/app/reports' });
    await screen.findByRole('button', { name: /Cash in Hand/ });
    expect(screen.queryByRole('button', { name: "Set a day's opening cash" })).toBeNull();
  });
});
