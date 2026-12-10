import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Reports from './Reports.jsx';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import { normalizeLedgerReportResponse } from '../../lib/money/ledger';

const apiMocks = vi.hoisted(() => ({
  ledgerReport: vi.fn(),
  getParty: vi.fn(),
}));

vi.mock('../../lib/api', async () => {
  const actual = await vi.importActual('../../lib/api');
  return {
    ...actual,
    api: new Proxy(
      { ...actual.api, ledgerReport: apiMocks.ledgerReport, getParty: apiMocks.getParty },
      {
        get(target, key) {
          if (key in target && (key === 'ledgerReport' || key === 'getParty')) return target[key];
          // Everything else the page might load resolves empty.
          return () => Promise.resolve({ items: [], total: 0 });
        },
      },
    ),
  };
});

const canViewFeature = () => true;

vi.mock('../../lib/auth', async () => {
  const actual = await vi.importActual('../../lib/auth');
  return {
    ...actual,
    useAuth: () => ({
      ...actual.useAuth(),
      role: 'owner',
      businessId: 'biz-1',
      canViewFeature,
    }),
  };
});

vi.mock('../../components/form/DateDisplay.jsx', () => ({
  default: ({ date }) => <span>{String(date || '')}</span>,
}));

vi.mock('../../components/parties/PartyFilterSelect.jsx', () => ({
  default: ({ value, onChange }) => (
    <div>
      <span data-testid="party-value">{value || 'all'}</span>
      <button type="button" onClick={() => onChange(null)}>
        clear-party
      </button>
    </div>
  ),
}));

const row = (id, extra = {}) => ({
  id,
  type: 'sale',
  date: '2026-01-01',
  referenceNo: `SAL-${id}`,
  partyId: 'p1',
  partyName: 'Asha',
  debit: 100,
  credit: 0,
  balance: 100,
  balanceSide: 'Dr',
  ...extra,
});

const partyStats = {
  openingBalance: 1000,
  openingBalanceSide: 'Dr',
  totalDebit: 5000,
  totalCredit: 4800,
  netMovement: 200,
  netMovementSide: 'Dr',
  currentBalance: 1200,
  currentBalanceSide: 'Dr',
  receivable: 1200,
  receivableParties: 1,
  payable: 0,
  payableParties: 0,
  entries: 30,
};

const allStats = {
  openingBalance: 500,
  openingBalanceSide: 'Cr',
  totalDebit: 90000,
  totalCredit: 70000,
  netMovement: 20000,
  netMovementSide: 'Dr',
  currentBalance: 19500,
  currentBalanceSide: 'Dr',
  receivable: 40000,
  receivableParties: 7,
  payable: 20500,
  payableParties: 3,
  entries: 120,
};

function respond(params) {
  const stats = params.partyId ? partyStats : allStats;
  const total = stats.entries;
  const items = Array.from({ length: Math.min(params.limit, total - params.offset) }, (_, i) =>
    row(`${params.partyId || 'all'}-${params.offset + i}`, { debit: 1 }),
  );
  return Promise.resolve(
    normalizeLedgerReportResponse({ items, total, limit: params.limit, offset: params.offset, stats }),
  );
}

function cardValue(title) {
  // StatsCard headings only, not the hidden print sheet's labels.
  const heading = screen
    .getAllByText(title)
    .find((node) => node.matches('p.truncate.font-sans') && !node.closest('.party-statement-sheet'));
  return heading.parentElement.querySelectorAll('p')[1].textContent.replace(/ /g, ' ');
}

function login() {
  window.localStorage.setItem('mms_token', 'token-123');
  window.localStorage.setItem('mms_role', 'owner');
  window.localStorage.setItem('mms_business_id', 'biz-1');
  window.localStorage.setItem('mms_user', JSON.stringify({ id: 'u1', name: 'Owner', role: 'owner' }));
}

describe('Reports → Party ledger cards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.ledgerReport.mockImplementation(respond);
    apiMocks.getParty.mockResolvedValue({ id: 'p1', name: 'Asha' });
    login();
  });

  it('shows API stats for one party, keeps them across pages, and replaces them when the party is cleared', async () => {
    renderWithProviders(<Reports />, {
      route: '/app/reports?tab=party&partyId=p1&order=asc',
      withAuth: true,
    });

    await waitFor(() => expect(cardValue('Current balance')).toBe('Rs 1,200.00 Dr'));
    expect(cardValue('Total debit')).toBe('Rs 5,000.00');
    expect(cardValue('Total credit')).toBe('Rs 4,800.00');
    expect(cardValue('Total entries')).toBe('30');
    // Opening 1,000 Dr + 5,000 − 4,800 = 1,200 Dr
    expect(screen.queryByText('To receive')).toBeNull();
    expect(screen.queryByTestId('ledger-party-split-cards')).toBeNull();

    // Oldest first: opening line at the top of page 1.
    const table = document.querySelector('.md\\:block table');
    const firstBodyRow = table.querySelector('tbody tr');
    expect(firstBodyRow.dataset.testid).toBe('ledger-opening-row');
    expect(firstBodyRow.textContent).toContain('Opening balance b/f');
    expect(firstBodyRow.textContent.replace(/ /g, ' ')).toContain('1,000.00 Dr');

    // Page 2: cards unchanged, no opening line.
    const callsBefore = apiMocks.ledgerReport.mock.calls.length;
    fireEvent.click(screen.getAllByRole('button', { name: /next/i })[0]);
    await waitFor(() => expect(apiMocks.ledgerReport.mock.calls.length).toBeGreaterThan(callsBefore));
    await waitFor(() =>
      expect(apiMocks.ledgerReport.mock.calls.at(-1)[0]).toMatchObject({ offset: 25, partyId: 'p1' }),
    );
    await waitFor(() => expect(document.querySelector('[data-testid="ledger-opening-row"]')).toBeNull());
    expect(cardValue('Current balance')).toBe('Rs 1,200.00 Dr');
    expect(cardValue('Total debit')).toBe('Rs 5,000.00');

    // Clear the party: fetched again without partyId, every card replaced.
    const callsBeforeClear = apiMocks.ledgerReport.mock.calls.length;
    fireEvent.click(screen.getByText('clear-party'));
    await waitFor(() => expect(cardValue('Current balance')).toBe('Rs 19,500.00 Dr'));
    const afterClear = apiMocks.ledgerReport.mock.calls
      .slice(callsBeforeClear)
      .filter(([params]) => !('partyId' in params));
    // The first fetch for "All parties" skips the cache.
    expect(afterClear[0][1]).toMatchObject({ force: true });
    expect(apiMocks.ledgerReport.mock.calls.at(-1)[0]).not.toHaveProperty('partyId');
    expect(cardValue('Total debit')).toBe('Rs 90,000.00');
    expect(cardValue('Total credit')).toBe('Rs 70,000.00');
    expect(cardValue('Total entries')).toBe('120');

    const split = screen.getByTestId('ledger-party-split-cards');
    expect(within(split).getByText('To receive')).toBeTruthy();
    expect(within(split).getByText('From 7 parties')).toBeTruthy();
    expect(within(split).getByText('To pay')).toBeTruthy();
    expect(within(split).getByText('From 3 parties')).toBeTruthy();
    expect(split.textContent.replace(/ /g, ' ')).toContain('Rs 40,000.00');
    expect(split.textContent.replace(/ /g, ' ')).toContain('Rs 20,500.00');
  });

  it('puts the opening line at the bottom of the last page when newest first', async () => {
    renderWithProviders(<Reports />, {
      route: '/app/reports?tab=party&partyId=p1&order=desc',
      withAuth: true,
    });

    await waitFor(() => expect(cardValue('Current balance')).toBe('Rs 1,200.00 Dr'));
    // Page 1 of 2: not here.
    expect(document.querySelector('.md\\:block [data-testid="ledger-opening-row"]')).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: /next/i })[0]);
    await waitFor(() => {
      const rows = [...document.querySelectorAll('.md\\:block table tbody tr')];
      expect(rows.at(-1)?.dataset.testid).toBe('ledger-opening-row');
    });
  });
});
