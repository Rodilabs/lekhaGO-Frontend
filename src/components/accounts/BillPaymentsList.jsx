import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Landmark, Loader2, RefreshCw, Users, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { FEATURE_DISABLED, useAccountsReportAccess } from '@/lib/accounts/access.js';
import { useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';
import {
  distinctPaymentMethods,
  getBillDetailPath,
  getBillPayments,
  isFromPartyPayment,
  paymentMethodLabel,
} from '@/lib/accounts/billPayments.js';

// Asked fresh each time: the list is opened one bill at a time, often right
// after a payment was saved, and must never show an old answer.
const fetchPayments = (params) => api.billPaymentHistory(params.type, params.id, { force: true });

function MethodIcon({ payment }) {
  if (isFromPartyPayment(payment)) return <Users size={14} aria-hidden />;
  if (payment?.bank?.id || payment?.paymentMethod === 'bank') return <Landmark size={14} aria-hidden />;
  return <Wallet size={14} aria-hidden />;
}

/**
 * "Payments on this bill": each payment with its date, how it was paid, the
 * amount and what was still due after it, then the bill's paid and due
 * totals. Every figure is the server's (GET /api/reports/bill-payments).
 *
 * `onData(payments)` hands the payments to the caller, so a list row can say
 * "Several methods" instead of the bill's last-picked method.
 */
export default function BillPaymentsList({
  type,
  id,
  refreshKey = '',
  onData,
  showDetailsLink = false,
  showTitle = true,
  className = '',
}) {
  const { t } = useI18n();
  const access = useAccountsReportAccess();
  const { money, date } = useReportFormat();
  const enabled = Boolean(type && id) && access.payments;
  const { data, loading, refreshing, error, refresh } = useReportQuery(
    fetchPayments,
    { type, id, refreshKey },
    { enabled },
  );

  useEffect(() => {
    if (data && onData) onData(getBillPayments(data));
    // onData is a callback from the parent; the payments are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!type || !id) return null;
  if (!access.payments) {
    return access.blocks?.featureDisabled ? null : (
      <p className={`text-xs text-secondary-500 ${className}`.trim()}>{t('moneyTrail.bill.noAccess')}</p>
    );
  }
  if (error?.code === FEATURE_DISABLED) return null;

  const payments = getBillPayments(data);
  const totals = data?.totals || {};
  const methods = distinctPaymentMethods(payments);
  const due = Number(totals.due || 0);
  const overpaid = Number(totals.overpaid || 0);
  const detailsPath = showDetailsLink ? getBillDetailPath(data?.bill?.type || type, id, { tab: 'payments' }) : null;

  return (
    <section
      className={`space-y-3 ${className}`.trim()}
      aria-busy={loading || refreshing}
      aria-label={t('moneyTrail.bill.title')}
      data-testid="bill-payments-list"
    >
      {showTitle ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-secondary-500 dark:text-secondary-400">
            {t('moneyTrail.bill.title')}
            {refreshing ? <Loader2 size={12} className="animate-spin" aria-hidden /> : null}
          </h4>
          {methods.length > 1 ? (
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary-700 dark:text-primary-200">
              {t('moneyTrail.bill.paidInWays', { count: methods.length })}
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-900/20 dark:text-rose-300" role="alert">
          <span>{error.message || t('moneyTrail.bill.loadFailed')}</span>
          <button type="button" className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline" onClick={refresh}>
            <RefreshCw size={12} aria-hidden /> {t('moneyTrail.bill.retry')}
          </button>
        </div>
      ) : loading && !data ? (
        <div className="space-y-2" aria-label={t('moneyTrail.bill.loading')}>
          {[0, 1].map((key) => (
            <div key={key} className="h-12 animate-pulse rounded-xl bg-secondary-100 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : (
        <>
          {data?.bill?.isCancelled ? (
            <p className="rounded-xl bg-secondary-100 px-3 py-2 text-xs font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
              {t('moneyTrail.bill.cancelled')}
            </p>
          ) : null}

          {payments.length ? (
            <ol className="divide-y divide-secondary-200/70 overflow-hidden rounded-xl border border-secondary-200/70 bg-white/70 dark:divide-slate-800/70 dark:border-slate-800/70 dark:bg-slate-950/30">
              {payments.map((payment, index) => {
                const fromParty = isFromPartyPayment(payment);
                return (
                  <li
                    key={`${payment.id || payment.partyTransactionId || 'payment'}-${index}`}
                    className="flex items-start justify-between gap-3 px-3 py-2.5"
                    data-source={payment.source || 'bill'}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <MethodIcon payment={payment} />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink dark:text-slate-100">
                          {paymentMethodLabel(payment) || '—'}
                        </p>
                        <p className="text-[11px] text-secondary-500 dark:text-secondary-400">
                          {date(payment.date)}
                          {fromParty ? (
                            <span className="ml-1.5 inline-flex rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                              {t('moneyTrail.bill.fromParty')}
                            </span>
                          ) : null}
                        </p>
                        {payment.note ? (
                          <p className="truncate text-[11px] italic text-secondary-500">{payment.note}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums text-ink dark:text-slate-100">{money(payment.amount)}</p>
                      <p className="text-[11px] tabular-nums text-secondary-500 dark:text-secondary-400">
                        {t('moneyTrail.bill.dueAfter', { amount: money(payment.balance) })}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="rounded-xl border border-dashed border-secondary-200 px-3 py-3 text-center text-xs text-secondary-500 dark:border-slate-700">
              {t('moneyTrail.bill.none')}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-secondary-500 dark:text-secondary-400">
              {t('moneyTrail.bill.paid')}:{' '}
              <span className="font-semibold tabular-nums text-ink dark:text-slate-100" data-testid="bill-payments-paid">{money(totals.paid)}</span>
            </span>
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums ${
                due > 0
                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'
              }`}
              data-testid="bill-payments-due"
            >
              {t('moneyTrail.bill.due')}: {money(due)}
            </span>
          </div>
          {overpaid > 0 ? (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              {t('moneyTrail.bill.overpaid', { amount: money(overpaid) })}
            </p>
          ) : null}
          {detailsPath ? (
            <Link to={detailsPath} className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 underline-offset-2 hover:underline dark:text-primary-200">
              {t('moneyTrail.bill.openDetails')} <ArrowRight size={12} aria-hidden />
            </Link>
          ) : null}
        </>
      )}
    </section>
  );
}
