import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  PartyStatementEntries,
  PartyStatementPrintSheet,
  StatementParticulars,
} from './PartyStatementViews.jsx';

vi.mock('../../components/form/DateDisplay.jsx', () => ({
  default: ({ date }) => <span>{String(date)}</span>,
}));

describe('StatementParticulars', () => {
  it('keeps transaction details without embedding the note', () => {
    render(
      <StatementParticulars
        showParty
        row={{
          referenceDisplay: '2083/84-0004',
          partyDisplay: 'New man',
          typeMeta: { label: 'Service' },
          paymentDisplay: { label: 'Cash' },
          noteDisplay: 'Paid in advance',
        }}
      />,
    );

    expect(screen.getByText('2083/84-0004')).toBeTruthy();
    expect(screen.getByText('New man')).toBeTruthy();
    expect(screen.getByText('Service · Cash')).toBeTruthy();
    expect(screen.queryByText(/Paid in advance/)).toBeNull();
  });

  it('hides empty party and type lines when they are not needed', () => {
    render(
      <StatementParticulars
        showParty={false}
        hideType
        row={{
          referenceDisplay: 'SAL-12',
          partyDisplay: 'Hidden party',
          typeMeta: { label: 'Sale' },
          paymentDisplay: { label: '-' },
          noteDisplay: '',
        }}
      />,
    );

    expect(screen.queryByText('Hidden party')).toBeNull();
    expect(screen.queryByText('Sale')).toBeNull();
    expect(screen.queryByText(/ledger.note/)).toBeNull();
  });

  it('renders the totals block after the entries table in print', () => {
    const t = (key) => key;
    const { container } = render(
      <PartyStatementPrintSheet
        t={t}
        logoSrc={null}
        biz={{ companyName: 'Test Shop' }}
        selectedPartyLabel="Test Party"
        timeSpanLabel="All time"
        balanceLabel="Current balance"
        balanceToneClass=""
        ledgerSummary={{ currentBalance: 74900, totalDebit: 1235100, totalCredit: 1328068, entries: 2 }}
        formatMoney={(value) => `Rs ${Number(value).toFixed(2)}`}
        statementRows={[
          { id: '1', type: 'sale', date: '2026-01-01', referenceDisplay: 'SAL-1', partyDisplay: 'Test Party', noteDisplay: '', debit: 100, credit: 0, runningBalance: 100, typeMeta: { label: 'Sale', className: '' }, paymentDisplay: { label: '-', balanceText: '' } },
          { id: '2', type: 'payment_in', date: '2026-01-02', referenceDisplay: '-', partyDisplay: '-', noteDisplay: '', debit: 0, credit: 50, runningBalance: 50, typeMeta: { label: 'Receipt', className: '' }, paymentDisplay: { label: '-', balanceText: '' } },
        ]}
        showParty={false}
        getBalanceToneClass={() => ''}
      />,
    );

    const sheet = container.querySelector('.party-statement-sheet');
    const table = sheet.querySelector('table');
    const totalsGrid = sheet.querySelector('.border-t.bg-mist .grid');
    expect(totalsGrid.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(within(totalsGrid).getByText('ledger.totalDebit')).toBeTruthy();
    expect(within(totalsGrid).getByText('ledger.totalCredit')).toBeTruthy();
    expect(within(totalsGrid).getByText('ledger.totalEntries')).toBeTruthy();
    expect(within(totalsGrid).getByText('Current balance')).toBeTruthy();
  });

  it('keeps the dash inline under its column header', () => {
    const t = (key) => key;
    const { container } = render(
      <PartyStatementPrintSheet
        t={t}
        logoSrc={null}
        biz={{ companyName: 'Test Shop' }}
        selectedPartyLabel="Test Party"
        timeSpanLabel="All time"
        balanceLabel="Current balance"
        balanceToneClass=""
        ledgerSummary={{ currentBalance: 0, totalDebit: 0, totalCredit: 50, entries: 1 }}
        formatMoney={(value) => `Rs ${Number(value).toFixed(2)}`}
        statementRows={[
          { id: '2', type: 'payment_in', date: '2026-01-02', referenceDisplay: 'REC-1', partyDisplay: '-', noteDisplay: '', debit: 0, credit: 50, runningBalance: 50, typeMeta: { label: 'Receipt', className: '' }, paymentDisplay: { label: '-', balanceText: '' } },
        ]}
        showParty={false}
        getBalanceToneClass={() => ''}
      />,
    );

    const dashes = [...container.querySelectorAll('td.party-statement-col-money span')].filter((node) => node.textContent === '-');
    expect(dashes.length).toBeGreaterThan(0);
    dashes.forEach((node) => {
      // plain "-" centered in the middle of Debit / Credit cell
      expect(node.className).toMatch(/text-center/);
      expect(node.className).toMatch(/block w-full/);
    });
  });
});

describe('PartyStatementPrintSheet amounts', () => {
  const t = (key) => key;
  const formatMoney = (value) =>
    `Rs ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const baseRow = {
    noteDisplay: '',
    paymentDisplay: { label: '-', balanceText: '' },
    typeMeta: { label: 'Entry', className: '' },
    partyDisplay: '-',
  };

  const renderSheet = () =>
    render(
      <PartyStatementPrintSheet
        t={t}
        logoSrc={null}
        biz={{ companyName: 'Test Shop' }}
        selectedPartyLabel="Test Party"
        timeSpanLabel="All time"
        balanceLabel="Current balance"
        balanceToneClass=""
        ledgerSummary={{ currentBalance: -123456789, totalDebit: 987654321.5, totalCredit: 864197532.5, entries: 2 }}
        formatMoney={formatMoney}
        statementRows={[
          { ...baseRow, id: '1', type: 'sale', date: '2026-01-01', referenceDisplay: 'SAL-1', debit: 987654321.5, credit: 0, balance: 987654321.5, balanceSide: 'Dr' },
          { ...baseRow, id: '2', type: 'payment_in', date: '2026-01-02', referenceDisplay: 'REC-1', debit: 0, credit: 864197532.5, balance: 123456789, balanceSide: 'Dr' },
        ]}
        showParty={false}
        getBalanceToneClass={() => ''}
        totals={{ debit: 987654321.5, credit: 864197532.5, balance: 123456789, balanceSide: 'Dr' }}
      />,
    );

  it('writes every amount in full with Dr / Cr and never truncates it', () => {
    const { container } = renderSheet();
    const sheet = container.querySelector('.party-statement-sheet');
    const rows = [...sheet.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(rows[0][3]).toBe('Rs 987,654,321.50 Dr');
    expect(rows[0][4]).toBe('-');
    expect(rows[0][5]).toBe('Rs 987,654,321.50 Dr');
    expect(rows[1][3]).toBe('-');
    expect(rows[1][4]).toBe('Rs 864,197,532.50 Cr');
    expect(rows[1][5]).toBe('Rs 123,456,789.00 Dr');

    const totals = [...sheet.querySelectorAll('tfoot td')].map((td) => td.textContent);
    expect(totals.slice(1)).toEqual([
      'Rs 987,654,321.50 Dr',
      'Rs 864,197,532.50 Cr',
      'Rs 123,456,789.00 Dr',
    ]);

    sheet.querySelectorAll('td.party-statement-col-money span').forEach((node) => {
      expect(node.className).not.toMatch(/\btruncate\b/);
    });
  });

  it('prints the opening line where it is placed and the API stats in the summary', () => {
    const props = {
      t,
      logoSrc: null,
      biz: { companyName: 'Test Shop' },
      selectedPartyLabel: 'All parties',
      timeSpanLabel: 'All time',
      balanceLabel: 'Current balance',
      balanceToneClass: '',
      ledgerSummary: { currentBalance: 1200, currentBalanceSide: 'Dr', totalDebit: 5000, totalCredit: 4800, entries: 30 },
      formatMoney,
      statementRows: [
        { ...baseRow, id: '1', type: 'sale', date: '2026-01-01', referenceDisplay: 'SAL-1', debit: 100, credit: 0, balance: 1100, balanceSide: 'Dr' },
      ],
      showParty: true,
      getBalanceToneClass: () => '',
      partySplitCards: [
        { key: 'receivable', label: 'To receive', value: 'Rs 40,000.00', hint: 'From 7 parties' },
        { key: 'payable', label: 'To pay', value: 'Rs 20,500.00', hint: 'From 3 parties' },
      ],
    };
    const opening = { balance: 1000, balanceSide: 'Dr' };

    const top = render(<PartyStatementPrintSheet {...props} openingLine={{ ...opening, position: 'top' }} />);
    let rows = [...top.container.querySelectorAll('tbody tr')];
    expect(rows[0].dataset.testid).toBe('ledger-opening-row');
    expect(rows[0].textContent).toBe('ledger.openingBalanceBfRs 1,000.00 Dr');
    const summary = top.container.querySelector('.border-t.bg-mist .grid');
    expect(within(summary).getByText('Rs 1,200.00 Dr')).toBeTruthy();
    expect(within(summary).getByText('To receive')).toBeTruthy();
    expect(within(summary).getByText('From 3 parties')).toBeTruthy();
    top.unmount();

    const bottom = render(<PartyStatementPrintSheet {...props} openingLine={{ ...opening, position: 'bottom' }} />);
    rows = [...bottom.container.querySelectorAll('tbody tr')];
    expect(rows.at(-1).dataset.testid).toBe('ledger-opening-row');
    expect(rows[0].dataset.testid).toBeUndefined();
    bottom.unmount();

    const none = render(<PartyStatementPrintSheet {...props} openingLine={null} />);
    expect(none.container.querySelector('[data-testid="ledger-opening-row"]')).toBeNull();
  });

  it('labels the summary debit and credit totals with Dr / Cr', () => {
    const { container } = renderSheet();
    const totalsGrid = container.querySelector('.party-statement-sheet .border-t.bg-mist .grid');
    expect(within(totalsGrid).getByText('Rs 987,654,321.50 Dr')).toBeTruthy();
    expect(within(totalsGrid).getByText('Rs 864,197,532.50 Cr')).toBeTruthy();
  });
});

describe('PartyStatementEntries balances and totals', () => {
  const t = (key) => key;
  const formatMoney = (value) =>
    `Rs ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const baseRow = {
    noteDisplay: '',
    paymentDisplay: { label: '-', balanceText: '' },
    typeMeta: { label: 'Entry', className: '' },
  };
  // Oldest first, two parties, balance carried forward across both.
  const rows = [
    { ...baseRow, id: 'a1', type: 'sale', date: '2026-01-01', referenceDisplay: 'SAL-1', partyDisplay: 'Asha', debit: 5000, credit: 0, balance: 5000, balanceSide: 'Dr', partyBalance: 5000, partyBalanceSide: 'Dr', runningBalance: 999 },
    { ...baseRow, id: 'b1', type: 'expense', date: '2026-01-02', referenceDisplay: 'EXP-0001', partyDisplay: 'Bikash', debit: 2000, credit: 2000, balance: 5000, balanceSide: 'Dr', partyBalance: 0, partyBalanceSide: '' },
    { ...baseRow, id: 'b2', type: 'purchase', date: '2026-01-03', referenceDisplay: 'PUR-0007', partyDisplay: 'Bikash', debit: 0, credit: 7000, balance: -2000, balanceSide: 'Cr', partyBalance: -7000, partyBalanceSide: 'Cr' },
  ];
  const totals = { debit: 7000, credit: 9000, balance: -2000, balanceSide: 'Cr' };

  const renderEntries = (props = {}) =>
    render(
      <PartyStatementEntries
        t={t}
        statementRows={rows}
        showParty
        formatMoney={formatMoney}
        getBalanceToneClass={() => ''}
        isBusy={false}
        onToggleSort={() => {}}
        SortIcon={null}
        totals={totals}
        {...props}
      />,
    );

  it('shows one carried-forward balance with Dr / Cr, not runningBalance, and no party balance line', () => {
    const { container } = renderEntries();
    const table = container.querySelector('table');
    const bodyRows = [...table.querySelectorAll('tbody tr')];
    const balanceOf = (tr) => tr.querySelectorAll('td')[5];

    expect(balanceOf(bodyRows[0]).textContent).toContain('Rs 5,000.00 Dr');
    expect(balanceOf(bodyRows[0]).textContent).not.toContain('999');
    expect(balanceOf(bodyRows[2]).querySelector('span').textContent).toBe('Rs 2,000.00 Cr');
    expect(balanceOf(bodyRows[2]).textContent).not.toContain('-');
    expect(balanceOf(bodyRows[2]).textContent).toBe('Rs 2,000.00 Cr');
    expect(container.querySelector('[data-testid="ledger-party-balance"]')).toBeNull();
  });

  it('shows both debit and credit on a paid expense, and "-" only for zero', () => {
    const { container } = renderEntries();
    const cells = [...container.querySelectorAll('table tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(cells[1][3]).toBe('Rs 2,000.00');
    expect(cells[1][4]).toBe('Rs 2,000.00');
    expect(cells[0][4]).toBe('-');
    expect(cells[2][3]).toBe('-');
  });

  it('adds a totals row whose balance matches the last row', () => {
    const { container } = renderEntries();
    const totalsRow = container.querySelector('table tfoot [data-testid="ledger-totals-row"]');
    const cells = [...totalsRow.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells[0]).toBe('common.total');
    expect(cells[1]).toBe('Rs 7,000.00');
    expect(cells[2]).toBe('Rs 9,000.00');
    expect(cells[3]).toBe('Rs 2,000.00 Cr');

    const lastBodyRow = [...container.querySelectorAll('table tbody tr')].at(-1);
    expect(lastBodyRow.querySelectorAll('td')[5].querySelector('span').textContent).toBe(cells[3]);
    expect(screen.getByTestId('ledger-totals-mobile')).toBeTruthy();
  });

  it('hides the totals row when there are no totals', () => {
    const { container } = renderEntries({ showParty: false, totals: null });
    expect(container.querySelector('tfoot')).toBeNull();
    expect(container.querySelector('[data-testid="ledger-totals-mobile"]')).toBeNull();
  });
});
