import { Layers } from 'lucide-react';
import PaymentTypeSummary from '@/components/form/PaymentTypeSummary.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { distinctPaymentMethods } from '@/lib/accounts/billPayments.js';

/**
 * How a bill was paid. A bill's own paymentMethod is only the method picked
 * last, so once its payments are known and they used more than one method,
 * this says "Several methods" (and lists them) instead.
 */
export default function BillPaymentMethod({ source, payments, ...summaryProps }) {
  const { t } = useI18n();
  const methods = Array.isArray(payments) ? distinctPaymentMethods(payments) : [];

  if (methods.length > 1) {
    return (
      <div className={`min-w-0 ${summaryProps.className || ''}`.trim()} title={methods.join(' · ')}>
        <p className={`flex items-center gap-1 truncate text-sm font-medium text-ink-light dark:text-secondary-300 ${summaryProps.labelClassName || ''}`.trim()}>
          <Layers size={12} aria-hidden className="shrink-0 text-primary" />
          {t('moneyTrail.bill.severalMethods')}
        </p>
        <p className={`truncate text-xs text-secondary-500 ${summaryProps.metaClassName || ''}`.trim()}>{methods.join(' · ')}</p>
      </div>
    );
  }

  return <PaymentTypeSummary source={source} {...summaryProps} />;
}
