import { useCallback } from 'react';
import { ChevronDown, CircleQuestionMark, RefreshCw } from 'lucide-react';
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
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[key]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {t(`goldLoans.status.${key}`)}
    </span>
  );
}

export function OverdueBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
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
      <span className="text-secondary-500"> · {formatTolaLal(grams, t)}</span>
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

/** "2%/month" for the interest line, in the chosen language. */
export function shortRate(loan, t) {
  if (!loan) return '';
  const rate = toNumber(loan.interestRate);
  const key = loan.ratePeriod === 'year' ? 'goldLoans.rules.shortPerYear' : 'goldLoans.rules.shortPerMonth';
  return t ? t(key, { rate }) : `${rate}%/${loan.ratePeriod === 'year' ? 'year' : 'month'}`;
}

/** The plain-words explanation of how loan money works, folded away until asked for. */
export function MoneyHelp({ defaultOpen = false }) {
  const { t } = useI18n();
  const points = ['simple', 'order', 'renew', 'close', 'rules', 'books', 'mistakes'];
  return (
    <details className="group rounded-2xl border border-secondary-200/70 bg-white/80 text-sm dark:border-slate-800/60 dark:bg-slate-950/40" open={defaultOpen}>
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <CircleQuestionMark size={18} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">{t('goldLoans.help.title')}</span>
          <span className="block text-xs text-secondary-500">{t('goldLoans.help.subtitle')}</span>
        </span>
        <ChevronDown size={18} className="shrink-0 text-secondary-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="space-y-2.5 border-t border-secondary-100 px-4 py-4 dark:border-slate-800">
        {points.map((point, index) => (
          <li key={point} className="flex gap-3 text-secondary-700 dark:text-secondary-300">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary-100 text-xs font-semibold text-secondary-600 dark:bg-slate-800">{index + 1}</span>
            <span className="leading-relaxed">{t(`goldLoans.help.${point}`)}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** The gold loan pages' own Refresh button (the shared one says "Update tables"). */
export function RefreshLoans({ onClick, refreshing = false }) {
  const { t } = useI18n();
  return (
    <button type="button" className="btn-ghost min-h-[40px] gap-2" onClick={onClick} disabled={refreshing} aria-busy={refreshing}>
      <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} aria-hidden />
      {t('goldLoans.refresh')}
    </button>
  );
}

/** Grey placeholder rows while a list loads, so the page does not jump. */
export function LoadingRows({ rows = 4, label }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex animate-pulse items-center gap-4 rounded-2xl border border-secondary-100 p-4 dark:border-slate-800">
          <div className="h-10 w-10 shrink-0 rounded-xl bg-secondary-100 dark:bg-slate-800" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/3 rounded bg-secondary-100 dark:bg-slate-800" />
            <div className="h-3 w-1/2 rounded bg-secondary-100/70 dark:bg-slate-800/70" />
          </div>
          <div className="hidden h-4 w-24 rounded bg-secondary-100 sm:block dark:bg-slate-800" />
        </div>
      ))}
    </div>
  );
}

/** A friendly empty screen: an icon, what is missing, and what to do next. */
export function EmptyState({ icon: Icon, title, body, action = null }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      {Icon ? (
        <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Icon size={26} aria-hidden />
        </span>
      ) : null}
      <p className="text-base font-semibold text-ink">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-sm text-secondary-500">{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** A section title with an optional icon and a line under it. */
export function SectionTitle({ icon: Icon, title, hint, action = null, step = null }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {step ? (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">{step}</span>
        ) : Icon ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon size={18} aria-hidden />
          </span>
        ) : null}
        <div className="min-w-0">
          <h3 className="text-base font-semibold leading-7 text-ink">{title}</h3>
          {hint ? <p className="text-sm text-secondary-500">{hint}</p> : null}
        </div>
      </div>
      {action}
    </div>
  );
}

/** A label and an amount on one line. */
export function FigureRow({ label, value, strong = false, tone = '', hint = null }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className={`text-sm ${strong ? 'font-semibold text-ink' : 'text-secondary-600 dark:text-secondary-300'}`}>
        {label}
        {hint ? <span className="block text-xs font-normal text-secondary-500">{hint}</span> : null}
      </span>
      <span className={`shrink-0 tabular-nums ${strong ? 'text-base font-bold' : 'text-sm font-semibold'} ${tone || 'text-ink'}`}>
        {value}
      </span>
    </div>
  );
}

/** A big rupee amount box, the same on every money form. */
export function AmountInput({ id, label, value, onChange, disabled = false, autoFocus = false, hint = null }) {
  return (
    <div>
      <label className="text-sm font-semibold text-ink" htmlFor={id}>{label}</label>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base font-semibold text-secondary-400">Rs</span>
        <input
          id={id}
          className="input !py-3.5 !pl-12 !text-xl font-semibold tabular-nums"
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          placeholder="0"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          autoFocus={autoFocus}
        />
      </div>
      {hint ? <p className="mt-1.5 text-xs text-secondary-500">{hint}</p> : null}
    </div>
  );
}

/** The big green "done" panel after a save. */
export function SavedPanel({ title, amount = null, icon: Icon }) {
  return (
    <div className="flex flex-col items-center rounded-2xl bg-emerald-50 px-4 py-6 text-center text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
      {Icon ? <Icon size={36} aria-hidden /> : null}
      <p className="mt-2 font-semibold">{title}</p>
      {amount ? <p className="font-serif text-3xl font-semibold tabular-nums">{amount}</p> : null}
    </div>
  );
}

/** "Note (optional)" label text. */
export function OptionalLabel({ htmlFor, children }) {
  const { t } = useI18n();
  return (
    <label className="label" htmlFor={htmlFor}>
      {children} <span className="font-normal text-secondary-400">({t('goldLoans.form.optional')})</span>
    </label>
  );
}
