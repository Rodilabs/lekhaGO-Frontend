import { formatReportDate } from '@/lib/accounts/format.js';

/** A day in Bikram Sambat with the AD date under it. */
export default function DualDate({ date, className = '' }) {
  if (!date) return <span className={className}>—</span>;
  const bs = formatReportDate(date, 'bs');
  const ad = formatReportDate(date, 'ad');
  return (
    <span className={`inline-flex flex-col leading-tight ${className}`.trim()}>
      <span className="font-medium text-ink dark:text-slate-200">{bs}</span>
      {bs !== ad ? <span className="text-[11px] text-secondary-500 dark:text-secondary-400">{ad}</span> : null}
    </span>
  );
}
