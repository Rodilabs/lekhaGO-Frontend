import { useCallback } from 'react';
import { CircleQuestionMark } from 'lucide-react';
import DateDisplay from '@/components/form/DateDisplay.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMoney } from '@/lib/money/formatting';
import { formatGrams, formatTolaLal, toNumber } from '@/lib/goldLoans/format';

const STATUS_STYLES = {
  active: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  closed: 'bg-secondary-100 text-secondary-700 dark:bg-slate-800 dark:text-slate-200',
  forfeited: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  void: 'bg-secondary-200 text-secondary-600 line-through dark:bg-slate-700 dark:text-slate-300',
};

export function LoanStatusBadge({ status }) {
  const { t } = useI18n();
  const key = STATUS_STYLES[status] ? status : 'active';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[key]}`}>
      {t(`goldLoans.status.${key}`)}
    </span>
  );
}

export function OverdueBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
      {t('goldLoans.status.overdue')}
    </span>
  );
}

/** A date the way the shop reads dates (BS or AD), with the other one beside it. */
export function LoanDate({ date, mode = 'inline', className = '' }) {
  if (!date) return <span className={className}>—</span>;
  return <DateDisplay date={date} mode={mode} format="D MMM YYYY" className={className} />;
}

/** "23.33 g · 2 tola" */
export function WeightText({ grams, className = '' }) {
  const { t } = useI18n();
  if (!(toNumber(grams) > 0)) return <span className={className}>—</span>;
  return (
    <span className={`tabular-nums ${className}`}>
      {formatGrams(grams)}
      <span className="ml-1 text-[11px] text-secondary-500">{formatTolaLal(grams, t)}</span>
    </span>
  );
}

export function useMoney() {
  const { t } = useI18n();
  return useCallback((value) => formatMoney(t, value), [t]);
}

/** "2% a month, counted by exact days, minimum 15 days" */
export function rulesText(loan, t) {
  if (!loan) return '';
  const rate = toNumber(loan.interestRate);
  const parts = [
    loan.ratePeriod === 'year'
      ? t('goldLoans.rules.ratePerYear', { rate })
      : t('goldLoans.rules.ratePerMonth', { rate }),
    loan.countingUnit === 'month' ? t('goldLoans.rules.countMonths') : t('goldLoans.rules.countDays'),
  ];
  if (toNumber(loan.minimumDays) > 0) parts.push(t('goldLoans.rules.minimumDays', { days: loan.minimumDays }));
  return parts.join(', ');
}

/** "2%/month" for the interest line. */
export function shortRate(loan) {
  if (!loan) return '';
  return `${toNumber(loan.interestRate)}%/${loan.ratePeriod === 'year' ? 'year' : 'month'}`;
}

/** The plain-words explanation of how loan money works. */
export function MoneyHelp({ defaultOpen = false }) {
  const { t } = useI18n();
  const points = ['simple', 'order', 'renew', 'close', 'rules', 'books', 'mistakes'];
  return (
    <details className="rounded-2xl border border-secondary-200/70 bg-white/80 px-4 py-3 text-sm dark:border-slate-800/60 dark:bg-slate-950/40" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-ink">
        <CircleQuestionMark size={16} className="text-primary" aria-hidden />
        {t('goldLoans.help.title')}
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-secondary-600 dark:text-secondary-300">
        {points.map((point) => <li key={point}>{t(`goldLoans.help.${point}`)}</li>)}
      </ul>
    </details>
  );
}

/** A label and an amount on one line. */
export function FigureRow({ label, value, strong = false, tone = '', hint = null }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <span className={`text-sm ${strong ? 'font-semibold text-ink' : 'text-secondary-600 dark:text-secondary-300'}`}>
        {label}
        {hint ? <span className="block text-[11px] font-normal text-secondary-500">{hint}</span> : null}
      </span>
      <span className={`shrink-0 tabular-nums ${strong ? 'text-base font-bold' : 'text-sm font-semibold'} ${tone || 'text-ink'}`}>
        {value}
      </span>
    </div>
  );
}
