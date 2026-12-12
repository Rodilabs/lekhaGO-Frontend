import { useI18n } from '@/lib/i18n.jsx';

const TONES = {
  PENDING: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:ring-amber-900',
  CONFIRMED: 'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:ring-sky-900',
  PROCESSING: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/30 dark:text-violet-300 dark:ring-violet-900',
  SHIPPED: 'bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:ring-indigo-900',
  DELIVERED: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:ring-emerald-900',
  CANCELLED: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:ring-rose-900',
  RETURNED: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
};

const PAYMENT_TONES = {
  PAID: 'text-emerald-700 dark:text-emerald-300',
  FAILED: 'text-rose-600 dark:text-rose-400',
  REFUNDED: 'text-slate-500',
  PENDING: 'text-amber-700 dark:text-amber-300',
};

export default function OrderStatusBadge({ status }) {
  const { t } = useI18n();
  const key = String(status || '').toUpperCase();
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        TONES[key] || 'bg-secondary-100 text-secondary-700 ring-secondary-200'
      }`}
    >
      {TONES[key] ? t(`onlineOrders.statuses.${key}`) : status}
    </span>
  );
}

/** "QR payment · Paid" with the status coloured by how it stands. */
export function PaymentChip({ method, status }) {
  const { t } = useI18n();
  const methodKey = String(method || '').toUpperCase();
  const statusKey = String(status || '').toUpperCase();
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-secondary-100 px-2.5 py-0.5 text-xs font-medium text-secondary-700 dark:bg-slate-800 dark:text-secondary-300">
      {methodKey ? t(`onlineOrders.methods.${methodKey}`) : ''}
      {statusKey ? (
        <>
          <span aria-hidden="true">·</span>
          <span className={`font-semibold ${PAYMENT_TONES[statusKey] || ''}`}>
            {t(`onlineOrders.paymentStatuses.${statusKey}`)}
          </span>
        </>
      ) : null}
    </span>
  );
}
