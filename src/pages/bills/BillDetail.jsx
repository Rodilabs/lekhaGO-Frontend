import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileText, History, Layers, ListOrdered, Loader2, RefreshCw } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import BillPaymentHistoryCard from '@/components/accounts/BillPaymentHistoryCard.jsx';
import DualDate from '@/components/accounts/DualDate.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useAuth } from '@/lib/auth';
import { useAccountsReportAccess } from '@/lib/accounts/access.js';
import { useReportFormat, formatQuantity } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';
import {
  BILL_DETAIL_TYPES,
  distinctPaymentMethodOptions,
  getBillPayments,
} from '@/lib/accounts/billPayments.js';
import { getServiceItems } from '@/pages/services/serviceOrderUtils.js';

// Services open in the same bill window the Parties screen uses.
const PartyServiceBillModal = lazy(() => import('@/pages/parties/PartyServiceBillModal.jsx'));

const fetchHistory = (params) => api.billPaymentHistory(params.type, params.id, { force: true });

const LIST_PATH = {
  sale: '/app/sales',
  service: '/app/services',
  purchase: '/app/purchases',
  expense: '/app/purchases',
  income: '/app/purchases',
};

function loadRecord(type, id) {
  if (type === 'sale') return api.getSale(id);
  if (type === 'service') return api.getService(id);
  return api.getPurchase(id);
}

function recordNumber(record) {
  return record?.invoiceNo || record?.orderNo || (record?.id ? String(record.id).slice(0, 8) : '');
}

function recordDate(type, record) {
  if (type === 'sale') return record?.saleDate || record?.createdAt;
  if (type === 'service') return record?.createdAt;
  return record?.purchaseDate || record?.createdAt;
}

function recordParty(record) {
  return record?.Party?.name || record?.partyName || record?.customerName || record?.supplierName || '';
}

function recordPaid(type, record) {
  return type === 'service' ? record?.receivedTotal : record?.amountReceived;
}

function recordItems(type, record) {
  if (!record) return [];
  if (type === 'service') return getServiceItems(record);
  return record.SaleItems || record.PurchaseItems || record.items || [];
}

function itemName(item) {
  return item?.Product?.name || item?.productName || item?.description || item?.categoryName || item?.name || '—';
}

function statusTone(status) {
  const value = String(status || '').toLowerCase();
  if (['cancelled', 'canceled', 'void'].includes(value)) return 'bg-secondary-200 text-ink-light dark:bg-slate-700/60 dark:text-slate-200';
  if (['paid', 'received', 'closed', 'completed', 'delivered'].includes(value)) return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
  return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
}

function Figure({ label, value, tone = 'default', testId }) {
  const tones = {
    default: 'text-ink dark:text-slate-100',
    success: 'text-emerald-700 dark:text-emerald-300',
    danger: 'text-rose-600 dark:text-rose-300',
  };
  return (
    <div className="min-w-0 rounded-2xl border border-secondary-200/70 bg-white/90 px-4 py-3 dark:border-slate-800/60 dark:bg-slate-900/70">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary-500">{label}</p>
      <p className={`mt-1 truncate font-serif text-xl font-semibold tabular-nums ${tones[tone] || tones.default}`} data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

/**
 * One bill on its own page: what it was for (Details) and every payment made
 * against it (Transaction history). Sales, service orders, purchases,
 * expenses and income entries all open here. Totals, paid and due are the
 * server's own figures from the bill's payment history.
 */
export default function BillDetail() {
  const { type, id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const { businessId } = useAuth();
  const access = useAccountsReportAccess();
  const { money } = useReportFormat();

  const validType = BILL_DETAIL_TYPES.includes(type);
  const tab = searchParams.get('tab') === 'payments' ? 'payments' : 'overview';
  const methodFilter = searchParams.get('method') || '';

  const [record, setRecord] = useState(null);
  const [recordLoading, setRecordLoading] = useState(true);
  const [recordError, setRecordError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [serviceBillOpen, setServiceBillOpen] = useState(false);

  useEffect(() => {
    if (!validType || !id || !businessId) return undefined;
    let active = true;
    setRecordLoading(true);
    setRecordError('');
    loadRecord(type, id)
      .then((payload) => { if (active) setRecord(payload || null); })
      .catch((error) => {
        if (!active) return;
        setRecord(null);
        setRecordError(error?.payload?.message || error?.message || t('moneyTrail.detail.loadFailed'));
      })
      .finally(() => { if (active) setRecordLoading(false); });
    return () => { active = false; };
  }, [businessId, id, reloadKey, t, type, validType]);

  const history = useReportQuery(
    fetchHistory,
    { type, id, reloadKey },
    { enabled: validType && Boolean(id) && access.payments },
  );

  const bill = history.data?.bill || null;
  const totals = history.data?.totals || null;
  const payments = useMemo(() => getBillPayments(history.data), [history.data]);
  const methods = useMemo(() => distinctPaymentMethodOptions(payments), [payments]);
  const activeMethod = methods.find((method) => method.key === methodFilter) || null;
  const billType = bill?.type || type;

  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'overview') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  };

  // A Paid by choice opens Transaction history with only the payments made that way.
  const showMethod = (key) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', 'payments');
    if (key) params.set('method', key);
    else params.delete('method');
    setSearchParams(params, { replace: true });
  };

  const goBack = () => {
    if (location.key && location.key !== 'default') navigate(-1);
    else navigate(LIST_PATH[type] || '/app');
  };

  const handlePaymentSaved = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  if (!validType) {
    return <Notice title={t('moneyTrail.detail.unknownType')} tone="warn" />;
  }

  // Server totals first (they count party payments too); the bill row's own
  // figures only when payment history is not open to this person.
  const grandTotal = totals ? totals.billed : record?.grandTotal;
  const paid = totals ? totals.paid : recordPaid(type, record);
  const due = totals ? totals.due : record?.dueAmount;
  const number = bill?.number || recordNumber(record);
  const partyName = bill?.party?.name || recordParty(record);
  const billDate = bill?.date || recordDate(type, record);
  const status = bill?.status || record?.status;
  const items = recordItems(type, record);
  const invoicePath = type === 'sale'
    ? `/app/invoice/sales/${id}`
    : type === 'service' ? null : `/app/invoice/purchases/${id}`;
  const loading = recordLoading && !record && !history.data;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="btn-ghost min-h-[40px] gap-1.5 px-2" onClick={goBack}>
          <ArrowLeft size={16} aria-hidden /> {t('moneyTrail.detail.back')}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-ghost min-h-[40px] gap-1.5 text-xs"
            onClick={() => { setReloadKey((key) => key + 1); }}
            aria-label={t('accounts.common.refresh')}
          >
            {history.refreshing || recordLoading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />}
          </button>
          {invoicePath ? (
            <Link className="btn-secondary min-h-[40px] gap-1.5 text-sm" to={invoicePath}>
              <FileText size={15} aria-hidden /> {t('moneyTrail.detail.openInvoice')}
            </Link>
          ) : (
            <button type="button" className="btn-secondary min-h-[40px] gap-1.5 text-sm" onClick={() => setServiceBillOpen(true)}>
              <FileText size={15} aria-hidden /> {t('moneyTrail.detail.openInvoice')}
            </button>
          )}
        </div>
      </div>

      {recordError && !history.data ? <Notice title={recordError} tone="error" /> : null}

      {/* What the bill is, and where it stands */}
      <section className="card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-secondary-500">
              {t(`moneyTrail.detail.types.${billType}`)}
            </p>
            <h1 className="mt-1 truncate font-serif text-2xl font-semibold text-ink dark:text-slate-100">
              {loading ? '…' : number || '—'}
            </h1>
            <p className="mt-1 text-sm text-secondary-600 dark:text-secondary-300">
              {partyName || t('moneyTrail.detail.walkIn')}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2 text-right text-sm">
            {status ? (
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusTone(status)}`}>{status}</span>
            ) : null}
            <DualDate date={billDate ? String(billDate).slice(0, 10) : ''} className="items-end" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Figure label={t('moneyTrail.detail.total')} value={loading ? '…' : money(grandTotal)} testId="bill-detail-total" />
          <Figure label={t('moneyTrail.detail.paid')} value={loading ? '…' : money(paid)} tone="success" testId="bill-detail-paid" />
          <Figure
            label={t('moneyTrail.detail.due')}
            value={loading ? '…' : due === undefined || due === null ? '—' : money(due)}
            tone={Number(due || 0) > 0 ? 'danger' : 'success'}
            testId="bill-detail-due"
          />
        </div>

        {methods.length ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('moneyTrail.detail.method')}</span>
            {methods.length > 1 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary-700 dark:text-primary-200">
                <Layers size={12} aria-hidden /> {t('moneyTrail.bill.severalMethods')}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => showMethod('')}
              aria-pressed={tab === 'payments' && !activeMethod}
              className={`rounded-full border px-2.5 py-1 font-medium transition ${
                tab === 'payments' && !activeMethod
                  ? 'border-primary bg-primary text-white'
                  : 'border-secondary-200 text-ink-light hover:border-primary hover:text-primary dark:border-slate-700 dark:text-secondary-300'
              }`}
              data-testid="bill-method-all"
            >
              {t('accounts.payments.allTransactions')}
            </button>
            {methods.map((method) => {
              const active = tab === 'payments' && activeMethod?.key === method.key;
              return (
                <button
                  key={method.key}
                  type="button"
                  onClick={() => showMethod(method.key)}
                  aria-pressed={active}
                  className={`rounded-full border px-2.5 py-1 font-medium transition ${
                    active
                      ? 'border-primary bg-primary text-white'
                      : 'border-secondary-200 text-ink-light hover:border-primary hover:text-primary dark:border-slate-700 dark:text-secondary-300'
                  }`}
                >
                  {method.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Details | Transaction history */}
      <div role="tablist" aria-label={number} className="inline-flex rounded-2xl border border-secondary-200/70 bg-white/80 p-1 dark:border-slate-800/60 dark:bg-slate-900/60">
        {[
          { key: 'overview', label: t('moneyTrail.detail.tabs.overview'), icon: ListOrdered },
          { key: 'payments', label: t('moneyTrail.detail.tabs.payments'), icon: History, count: payments.length },
        ].map(({ key, label, icon: Icon, count }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition ${
              tab === key
                ? 'bg-primary text-white shadow-sm'
                : 'text-secondary-600 hover:bg-secondary-100 dark:text-secondary-300 dark:hover:bg-slate-800'
            }`}
          >
            <Icon size={15} aria-hidden /> {label}
            {count ? (
              <span className={`rounded-full px-1.5 text-[11px] ${tab === key ? 'bg-white/20' : 'bg-secondary-100 dark:bg-slate-800'}`}>{count}</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'payments' ? (
        <div role="tabpanel">
          {access.payments ? (
            <BillPaymentHistoryCard
              type={billType}
              id={id}
              refreshKey={String(reloadKey)}
              onPaymentSaved={handlePaymentSaved}
              methodFilter={activeMethod?.key || ''}
              methodFilterLabel={activeMethod?.label || ''}
              onShowAllMethods={() => showMethod('')}
            />
          ) : (
            <Notice title={t('moneyTrail.bill.noAccess')} tone="info" />
          )}
        </div>
      ) : (
        <section role="tabpanel" className="card space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-[0.14em] text-secondary-500">{t('moneyTrail.detail.items')}</h2>
          {recordLoading && !record ? (
            <p className="flex items-center gap-2 py-4 text-sm text-secondary-500">
              <Loader2 size={16} className="animate-spin" aria-hidden /> {t('accounts.common.loading')}
            </p>
          ) : recordError ? (
            <Notice title={recordError} tone="error" />
          ) : items.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="border-b border-secondary-200 text-left text-[11px] uppercase tracking-wide text-secondary-500 dark:border-slate-800">
                    <th className="py-2 pr-3 font-semibold">{t('moneyTrail.detail.item')}</th>
                    <th className="py-2 pr-3 text-right font-semibold">{t('moneyTrail.detail.qty')}</th>
                    <th className="py-2 pr-3 text-right font-semibold">{t('moneyTrail.detail.rate')}</th>
                    <th className="py-2 text-right font-semibold">{t('moneyTrail.detail.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={item.id || index} className="border-b border-secondary-100 align-top dark:border-slate-900">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-ink dark:text-slate-100">{itemName(item)}</p>
                        {item.description && item.description !== itemName(item) ? (
                          <p className="text-xs text-secondary-500">{item.description}</p>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{formatQuantity(item.quantity)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{money(item.unitPrice)}</td>
                      <td className="py-2.5 text-right font-semibold tabular-nums text-ink dark:text-slate-100">{money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-3 text-sm text-secondary-500">{t('moneyTrail.detail.noItems')}</p>
          )}

          {record ? (
            <dl className="ml-auto max-w-xs space-y-1.5 text-sm">
              {Number(record.subTotal || 0) > 0 ? (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-300">
                  <dt>{t('moneyTrail.detail.subTotal')}</dt>
                  <dd className="tabular-nums">{money(record.subTotal)}</dd>
                </div>
              ) : null}
              {Number(record.discountTotal ?? record.discount ?? 0) > 0 ? (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-300">
                  <dt>{t('moneyTrail.detail.discount')}</dt>
                  <dd className="tabular-nums">−{money(record.discountTotal ?? record.discount)}</dd>
                </div>
              ) : null}
              {Number(record.taxTotal || 0) > 0 ? (
                <div className="flex justify-between text-secondary-600 dark:text-secondary-300">
                  <dt>{t('moneyTrail.detail.tax')}</dt>
                  <dd className="tabular-nums">{money(record.taxTotal)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-secondary-200 pt-1.5 font-semibold text-ink dark:border-slate-800 dark:text-slate-100">
                <dt>{t('moneyTrail.detail.total')}</dt>
                <dd className="tabular-nums">{money(record.grandTotal)}</dd>
              </div>
            </dl>
          ) : null}

          {record?.notes ? (
            <div className="rounded-xl bg-mist/70 px-3 py-2 text-sm dark:bg-slate-900/50">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-secondary-500">{t('moneyTrail.detail.notes')}</p>
              <p className="mt-1 whitespace-pre-wrap text-secondary-700 dark:text-secondary-300">{record.notes}</p>
            </div>
          ) : null}
        </section>
      )}

      {serviceBillOpen ? (
        <Suspense fallback={null}>
          <PartyServiceBillModal record={{ id }} onClose={() => setServiceBillOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
