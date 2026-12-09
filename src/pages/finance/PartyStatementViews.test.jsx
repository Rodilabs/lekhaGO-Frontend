import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PartyStatementPrintSheet, StatementParticulars } from './PartyStatementViews.jsx';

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
