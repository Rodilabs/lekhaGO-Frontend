import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';

/** P&L debit lines that are money spent: everything except the carried-down figures. */
export function getSpendingLines(debit = []) {
  return (Array.isArray(debit) ? debit : [])
    .filter((line) => line && !line.balancing && line.key !== 'gross_loss' && Number(line.amount) > 0)
    .sort((left, right) => Number(right.amount) - Number(left.amount));
}

/**
 * "Where the money went": one bar per expense line of the Profit & Loss
 * Account. It sits under the statement and never replaces it.
 */
export default function ExpenseBreakdownChart({ debit = [] }) {
  const { t } = useI18n();
  const { money } = useReportFormat();
  const lines = getSpendingLines(debit);
  if (!lines.length) return null;
  const largest = Number(lines[0].amount) || 1;

  return (
    <section className="card space-y-4 print:break-inside-avoid">
      <div>
        <h3 className="text-base font-bold text-ink dark:text-slate-100">{t('accounts.statements.whereMoneyWent')}</h3>
        <p className="text-xs text-secondary-500 dark:text-secondary-400">{t('accounts.statements.whereMoneyWentHint')}</p>
      </div>
      <ul className="space-y-2.5">
        {lines.map((line) => (
          <li key={line.key || line.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
            <span className="truncate text-secondary-700 dark:text-secondary-300" title={line.label}>{line.label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-secondary-100 dark:bg-slate-800" aria-hidden>
              <span
                className="block h-full rounded-full bg-primary"
                style={{ width: `${Math.max((Number(line.amount) / largest) * 100, 2)}%` }}
              />
            </span>
            <span className="whitespace-nowrap text-right font-semibold tabular-nums text-ink dark:text-slate-100">{money(line.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
