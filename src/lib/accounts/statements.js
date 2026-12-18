/*
 * Shapes the backend's statements into the sides the screen draws. Nothing
 * here adds up money: every total comes from the response as it is.
 */

export const STATEMENTS = {
  trading: { titleKey: 'accounts.statements.tradingTitle', path: '/app/reports/trading-account' },
  'profit-loss': { titleKey: 'accounts.statements.profitLossTitle', path: '/app/reports/profit-loss' },
  'balance-sheet': { titleKey: 'accounts.statements.balanceSheetTitle', path: '/app/reports/balance-sheet' },
};

function asLines(value) {
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

/**
 * `sides` for StatementTable. Trading and P&L: Dr then Cr. Balance Sheet:
 * Liabilities & Capital then Assets, or Assets first when `vertical`.
 */
export function buildStatementSides(data, statement, t, { vertical = false } = {}) {
  if (!data) return [];
  if (statement === 'balance-sheet') {
    const sheet = data.balanceSheet;
    if (!sheet) return [];
    const totals = sheet.totals || {};
    const assets = {
      key: 'assets',
      title: t('accounts.statements.assets'),
      sections: [{ key: 'assets', lines: asLines(sheet.assets) }],
      total: totals.assets,
      totalLabel: t('accounts.statements.totalAssets'),
    };
    const liabilitiesAndCapital = {
      key: 'liabilities-capital',
      title: t('accounts.statements.liabilitiesAndCapital'),
      sections: [
        {
          key: 'liabilities',
          title: t('accounts.statements.liabilities'),
          lines: asLines(sheet.liabilities),
          subtotal: totals.liabilities,
          subtotalLabel: vertical ? t('accounts.common.total') : undefined,
        },
        {
          key: 'capital',
          title: t('accounts.statements.capital'),
          lines: asLines(sheet.capital),
          subtotal: totals.capital,
          subtotalLabel: vertical ? t('accounts.common.total') : undefined,
        },
      ],
      total: totals.liabilitiesAndCapital,
      totalLabel: t('accounts.statements.totalLiabilitiesAndCapital'),
    };
    return vertical ? [assets, liabilitiesAndCapital] : [liabilitiesAndCapital, assets];
  }

  const account = statement === 'profit-loss' ? data.profitLossAccount : data.tradingAccount;
  if (!account) return [];
  return [
    { key: 'dr', title: t('accounts.statements.dr'), sections: [{ key: 'dr', lines: asLines(account.debit) }], total: account.total },
    { key: 'cr', title: t('accounts.statements.cr'), sections: [{ key: 'cr', lines: asLines(account.credit) }], total: account.total },
  ];
}

/** Lines with their breakdown, each child one indent deeper. */
export function flattenLines(lines = [], depth = 0) {
  return asLines(lines).flatMap((line) => [
    { ...line, depth },
    ...flattenLines(line.children, depth + 1),
  ]);
}

function sideRows(side) {
  const rows = [];
  (side.sections || []).forEach((section) => {
    if (section.title) rows.push({ label: section.title, amount: '' });
    flattenLines(section.lines).forEach((line) => {
      rows.push({ label: `${'  '.repeat(line.depth)}${line.label || line.key}`, amount: line.amount });
    });
    if (section.subtotalLabel) rows.push({ label: section.subtotalLabel, amount: section.subtotal });
  });
  return rows;
}

/**
 * Rows for a spreadsheet: the two sides next to each other (Dr | Cr), with
 * their totals on the last row, the way the screen shows them.
 */
export function buildStatementSheet(sides = [], { title = '', period = '' } = {}) {
  const [left, right] = sides;
  const header = [];
  if (title) header.push([title]);
  if (period) header.push([period]);
  if (header.length) header.push([]);
  if (!left) return header;

  const leftRows = sideRows(left);
  const rightRows = right ? sideRows(right) : [];
  const height = Math.max(leftRows.length, rightRows.length);
  const body = [];
  for (let index = 0; index < height; index += 1) {
    const l = leftRows[index] || { label: '', amount: '' };
    const r = rightRows[index] || { label: '', amount: '' };
    body.push(right ? [l.label, l.amount, r.label, r.amount] : [l.label, l.amount]);
  }
  const titles = right ? [left.title, 'Rs', right.title, 'Rs'] : [left.title, 'Rs'];
  const totals = right
    ? [left.totalLabel || 'Total', left.total, right.totalLabel || 'Total', right.total]
    : [left.totalLabel || 'Total', left.total];
  return [...header, titles, ...body, totals];
}

function toCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows = []) {
  return rows.map((row) => row.map(toCsvCell).join(',')).join('\r\n');
}

/** Same download the Day book and Party statement use: a UTF-8 CSV Excel opens. */
export function downloadCsv(filename, rows) {
  const blob = new Blob([`﻿${toCsv(rows)}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
