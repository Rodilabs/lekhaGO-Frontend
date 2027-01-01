import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { HandCoins, History, Loader2 } from 'lucide-react';
import ReceivePaymentDialog from './ReceivePaymentDialog.jsx';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { FEATURE_DISABLED, useAccountsReportAccess } from '@/lib/accounts/access.js';
import { isMoneyOutBill } from '@/lib/accounts/bills.js';
import { useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';
import { distinctPaymentMethods, filterEntriesByMethod, getBillPayments } from '@/lib/accounts/billPayments.js';

// Always asks the server: this card is opened one bill at a time and must
// show a payment the moment it is saved.
const fetchHistory = (params) => api.billPaymentHistory(params.type, params.id, { force: true });

// How long "Payment saved." stays on screen.
export const SAVED_NOTICE_MS = 3000;
// Rows shown at first, and added each time the end of the list scrolls into view.
export const HISTORY_PAGE_SIZE = 20;

function PaymentSource({ entry, billType, partyId }) {
  const { t } = useI18n();
  if (entry.source === 'bill') {
    return <span className="text-[11px] text-secondary-500">{t('accounts.payments.paidOnBill')}</span>;
  }
  if (entry.source && entry.source !== 'bill') {
    const label = isMoneyOutBill(billType) ? t('accounts.payments.paymentOut') : t('accounts.payments.paymentIn');
    const marker = (
      <span className="mr-1.5 inline-flex rounded-full bg-amber-100 px-1.5 py-px text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
        {t('moneyTrail.bill.fromParty')}
      </span>
    );
    // The party statement lists every party payment, this one included.
    return partyId ? (
      <span className="inline-flex flex-wrap items-center">
        {marker}
        <Link to={`/app/reports?tab=party&partyId=${encodeURIComponent(partyId)}`} className="text-[11px] font-semibold text-primary hover:underline">
          {label}
        </Link>
      </span>
    ) : (
      <span className="inline-flex flex-wrap items-center">
        {marker}
        <span className="text-[11px] text-secondary-500">{label}</span>
      </span>
    );
  }
  return null;
}

/**
 * Payment history of one bill: the bill, then the advance and every
 * installment, each with the balance left after it. Read from
 * GET /api/reports/bill-payments/:type/:id. Change `refreshKey` to reload it
 * (after the bill is edited, for instance).
 */
export default function BillPaymentHistoryCard({
  type,
  id,
  refreshKey = '',
  className = '',
  onPaymentSaved,
  methodFilter = '',
  methodFilterLabel = '',
  onShowAllMethods,
}) {
  const { t } = useI18n();
  const { canManageFeature } = useAuth();
  const access = useAccountsReportAccess();
  const { money, date } = useReportFormat();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const { data, loading, refreshing, error, refresh } = useReportQuery(
    fetchHistory,
    { type, id, refreshKey },
    { enabled: Boolean(type && id) && access.payments },
  );

  const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);
  const sentinelRef = useRef(null);

  // "Payment saved." goes away by itself after a few seconds.
  useEffect(() => {
    if (!savedNotice) return undefined;
    const timer = setTimeout(() => setSavedNotice(false), SAVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  // A new bill or a new Paid by choice starts again from the top.
  useEffect(() => {
    setVisibleCount(HISTORY_PAGE_SIZE);
  }, [type, id, methodFilter]);

  const allEntries = Array.isArray(data?.entries) ? data.entries : [];
  const filteredEntries = filterEntriesByMethod(allEntries, methodFilter);
  const hasMore = filteredEntries.length > visibleCount;

  // Show more rows when the end of the list scrolls into view.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!hasMore || !sentinel || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((items) => {
      if (items.some((item) => item.isIntersecting)) {
        setVisibleCount((count) => count + HISTORY_PAGE_SIZE);
      }
    }, { rootMargin: '200px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, visibleCount]);

  const handleSaved = useCallback(() => {
    setReceiveOpen(false);
    setSavedNotice(true);
    refresh();
    onPaymentSaved?.();
  }, [onPaymentSaved, refresh]);

  if (!type || !id || !access.payments || error?.code === FEATURE_DISABLED) return null;

  const bill = data?.bill || {};
  const entries = filteredEntries.slice(0, visibleCount);
  const totals = data?.totals || {};
  const party = bill.party || null;
  const due = Number(totals.due || 0);
  const overpaid = Number(totals.overpaid || 0);
  const canRecord = Boolean(party?.id) && due > 0 && !bill.isCancelled && (canManageFeature?.('parties') ?? false);
  const moneyOut = isMoneyOutBill(type);
  const methods = distinctPaymentMethods(getBillPayments(data));

  return (
    <section className={`card space-y-4 print:hidden ${className}`.trim()} aria-busy={loading || refreshing}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-base font-bold text-ink dark:text-slate-100">
          <History size={18} className="text-primary" aria-hidden />
          {t('accounts.payments.historyTitle')}
          {refreshing ? <Loader2 size={14} className="animate-spin text-secondary-400" aria-hidden /> : null}
          {methods.length > 1 ? (
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary-700 dark:text-primary-200" title={methods.join(' · ')}>
              {t('moneyTrail.bill.paidInWays', { count: methods.length })}
            </span>
          ) : null}
        </h3>
        {canRecord ? (
          <button type="button" className="btn-primary min-h-[40px] gap-2 text-sm" onClick={() => setReceiveOpen(true)}>
            <HandCoins size={16} /> {moneyOut ? t('accounts.payments.givePayment') : t('accounts.payments.receivePayment')}
          </button>
        ) : null}
      </div>

      {savedNotice ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300" role="status">
          {t('accounts.payments.saved')}
        </p>
      ) : null}

      {methodFilter ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary/5 px-3 py-2 text-xs" data-testid="bill-history-method-filter">
          <span className="font-semibold text-ink dark:text-slate-100">
            {t('accounts.payments.onlyMethod', { method: methodFilterLabel || methodFilter })}
          </span>
          {onShowAllMethods ? (
            <button type="button" className="font-semibold text-primary hover:underline" onClick={onShowAllMethods}>
              {t('accounts.payments.allTransactions')}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="rounded-xl bg-mist px-3 py-3 text-sm text-secondary-600 dark:bg-slate-900 dark:text-secondary-300">
          {error.message || t('accounts.payments.notAvailable')}
        </p>
      ) : loading && !data ? (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-secondary-500">
          <Loader2 size={16} className="animate-spin" /> {t('accounts.common.loading')}
        </p>
      ) : (
        <>
          {bill.isCancelled ? (
            <p className="rounded-xl bg-secondary-100 px-3 py-2 text-xs font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
              {t('accounts.payments.cancelled')}
            </p>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-secondary-200 text-left text-[11px] uppercase tracking-wide text-secondary-500 dark:border-slate-800">
                  <th className="py-2 pr-3 font-semibold">{t('accounts.payments.date')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('accounts.payments.howPaid')}</th>
                  <th className="py-2 pr-3 text-right font-semibold">{t('accounts.payments.amount')}</th>
                  <th className="py-2 text-right font-semibold">{t('accounts.payments.balanceLeft')}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, index) => {
                  const isBill = entry.kind === 'bill';
                  const partOf = Number(entry.transactionAmount) > Number(entry.amount);
                  return (
                    <tr
                      key={entry.partyTransactionId ? `${entry.partyTransactionId}-${index}` : `${entry.kind}-${index}`}
                      className={`border-b border-secondary-100 align-top dark:border-slate-900 ${isBill ? 'bg-mist/60 dark:bg-slate-900/40' : ''}`}
                      data-entry-kind={entry.kind}
                    >
                      <td className="whitespace-nowrap py-2 pr-3 text-secondary-600 dark:text-secondary-300">{date(entry.date)}</td>
                      <td className="py-2 pr-3">
                        <p className={isBill ? 'font-semibold text-ink dark:text-slate-100' : 'font-medium text-ink dark:text-slate-100'}>
                          {entry.label || (isBill ? t('accounts.payments.billed') : '—')}
                          {entry.bank?.name && entry.bank.name !== entry.label ? <span className="font-normal text-secondary-500"> · {entry.bank.name}</span> : null}
                        </p>
                        {!isBill ? <PaymentSource entry={entry} billType={type} partyId={party?.id} /> : null}
                        {entry.isAdvance ? (
                          <p className="text-[11px] text-secondary-500">{t('accounts.payments.advance', { date: date(entry.paidOn || entry.date) })}</p>
                        ) : null}
                        {partOf ? (
                          <p className="text-[11px] text-secondary-500">{t('accounts.payments.partOf', { amount: money(entry.transactionAmount) })}</p>
                        ) : null}
                        {entry.note ? <p className="text-[11px] italic text-secondary-500">{entry.note}</p> : null}
                      </td>
                      <td className={`whitespace-nowrap py-2 pr-3 text-right font-semibold tabular-nums ${isBill ? 'text-ink dark:text-slate-100' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        {money(entry.amount)}
                      </td>
                      <td className="whitespace-nowrap py-2 text-right tabular-nums text-secondary-700 dark:text-secondary-200">{money(entry.balance)}</td>
                    </tr>
                  );
                })}
                {filteredEntries.length <= 1 ? (
                  <tr>
                    <td colSpan={4} className="py-3 text-center text-xs text-secondary-500">
                      {methodFilter ? t('accounts.payments.emptyMethod') : t('accounts.payments.empty')}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            {hasMore ? (
              <div ref={sentinelRef} className="flex justify-center py-3" data-testid="bill-history-more">
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  onClick={() => setVisibleCount((count) => count + HISTORY_PAGE_SIZE)}
                >
                  {t('pagination.loadMore')}
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-secondary-500">
              {t('accounts.payments.paid')}: <span className="font-semibold text-ink dark:text-slate-100">{money(totals.paid)}</span>
              {Number(totals.installments) ? ` · ${t('accounts.payments.installments', { count: totals.installments })}` : ''}
            </span>
            <span className={`rounded-xl px-3 py-1.5 font-bold ${due > 0 ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'}`}>
              {t('accounts.payments.due')}: {money(due)}
            </span>
          </div>
          {overpaid > 0 ? (
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{t('accounts.payments.overpaid', { amount: money(overpaid) })}</p>
          ) : null}
          {!party?.id && due > 0 && !bill.isCancelled ? (
            <p className="text-xs text-secondary-500">{t('accounts.payments.walkInHint')}</p>
          ) : null}
        </>
      )}

      {canRecord ? (
        <ReceivePaymentDialog
          isOpen={receiveOpen}
          onClose={() => setReceiveOpen(false)}
          billType={type}
          party={party}
          suggestedAmount={due}
          onSaved={handleSaved}
        />
      ) : null}
    </section>
  );
}
