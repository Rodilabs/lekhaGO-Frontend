import { ChevronDown, History } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';

/** Opens or closes a bill's payments right under its row in a list. */
export default function BillPaymentsToggle({ open, onToggle, controls, className = '' }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${
        open
          ? 'border-primary/40 bg-primary/10 text-primary-700 dark:text-primary-200'
          : 'border-secondary-200 bg-white/80 text-secondary-600 hover:border-primary/40 hover:text-primary-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-secondary-300'
      } ${className}`.trim()}
    >
      <History size={12} aria-hidden />
      {open ? t('moneyTrail.bill.hidePayments') : t('moneyTrail.bill.showPayments')}
      <ChevronDown size={12} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
}
