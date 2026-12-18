import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ListChecks } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Notice from '../../components/ui/Notice';
import Pagination from '../../components/ui/Pagination';
import RefreshButton from '../../components/ui/RefreshButton.jsx';
import StatsCard, { STATS_GRID_CLASS } from '../../components/ui/StatsCard.jsx';
import PartyFilterSelect from '../../components/parties/PartyFilterSelect.jsx';
import AccountsReportLinks from '../../components/accounts/AccountsReportLinks.jsx';
import AccountsAccessNote from '../../components/accounts/AccountsAccessNote.jsx';
import StatementRangePicker from '../../components/accounts/StatementRangePicker.jsx';
import BillLink from '../../components/accounts/BillLink.jsx';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { FEATURE_DISABLED, useAccountsReportAccess } from '../../lib/accounts/access.js';
import { BILL_TYPES } from '../../lib/accounts/bills.js';
import { useReportFormat } from '../../lib/accounts/format.js';
import { useReportQuery } from '../../lib/accounts/useReportQuery.js';

const PAGE_SIZE = 50;
const SOURCES = ['all', 'bill', 'party_payment'];
const PILL = 'min-h-[34px] rounded-full border px-3 text-xs font-semibold transition';
const PILL_ON = 'border-primary bg-primary text-white shadow-sm';
const PILL_OFF = 'border-secondary-200 bg-white text-secondary-700 hover:border-primary/50 hover:text-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300';

const TYPE_BADGE = {
  sale: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  service: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  purchase: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
  expense: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
  income: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
};

export function readRegisterFilters(searchParams) {
  const get = (key) => String(searchParams.get(key) || '').trim();
  const date = (key) => (/^\d{4}-\d{2}-\d{2}$/.test(get(key)) ? get(key) : '');
  const types = get('type').split(',').map((value) => value.trim()).filter((value) => BILL_TYPES.includes(value));
  return {
    from: date('from'),
    to: date('to'),
    types,
    partyId: get('partyId'),
    partyName: get('partyName'),
    source: SOURCES.includes(get('source')) ? get('source') : 'all',
    page: Math.max(Number.parseInt(get('page'), 10) || 1, 1),
  };
}

/**
 * Every advance and installment on every bill, newest first. Filters live in
 * the address bar like the other reports.
 */
export default function PaymentRegister() {
  const { t } = useI18n();
  const access = useAccountsReportAccess();
  const { money, date } = useReportFormat();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => readRegisterFilters(searchParams), [searchParams]);

  const params = useMemo(() => ({
    type: filters.types.length ? filters.types.join(',') : 'all',
    from: filters.from || undefined,
    to: filters.to || undefined,
    partyId: filters.partyId || undefined,
    source: filters.source,
    limit: PAGE_SIZE,
    offset: (filters.page - 1) * PAGE_SIZE,
  }), [filters]);

  const { data, loading, refreshing, error, refresh } = useReportQuery(api.billPaymentRegister, params, {
    enabled: access.payments,
  });

  const update = (patch, { keepPage = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value === undefined || value === null || value === '') next.delete(key);
      else next.set(key, String(value));
    });
    if (!keepPage) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const toggleType = (type) => {
    const set = new Set(filters.types);
    if (set.has(type)) set.delete(type);
    else set.add(type);
    update({ type: [...set].join(',') });
  };

  const items = Array.isArray(data?.items) ? data.items : [];
  const totals = data?.totals || {};
  const byType = totals.byType && typeof totals.byType === 'object' ? totals.byType : {};
  const period = data?.period || {};
  const total = Number(data?.total ?? items.length);

  const header = (
    <>
      <PageHeader
        title={t('accounts.payments.registerTitle')}
        subtitle={t('accounts.payments.registerSubtitle')}
        action={access.payments ? <RefreshButton refreshing={refreshing} onClick={refresh} className="min-h-[40px]" /> : null}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/app/reports" className="btn-ghost min-h-[36px] gap-1.5 px-2 text-xs">
          <ArrowLeft size={14} /> {t('nav.reports')}
        </Link>
        <AccountsReportLinks />
      </div>
    </>
  );

  if (!access.payments || error?.code === FEATURE_DISABLED) {
    return (
      <div className="min-w-0 max-w-full space-y-6">
        {header}
        <AccountsAccessNote code={FEATURE_DISABLED} message={error?.message} />
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-6">
      {header}

      <div className="card space-y-4">
        <StatementRangePicker
          from={filters.from || period.from}
          to={filters.to || period.to}
          onChange={({ from, to }) => update({ from, to })}
          idPrefix="payment-register"
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t border-secondary-200/70 pt-4 dark:border-slate-800/60">
          <button type="button" aria-pressed={!filters.types.length} className={`${PILL} ${!filters.types.length ? PILL_ON : PILL_OFF}`} onClick={() => update({ type: undefined })}>
            {t('accounts.payments.typeAll')}
          </button>
          {BILL_TYPES.map((type) => {
            const on = filters.types.includes(type);
            return (
              <button key={type} type="button" aria-pressed={on} className={`${PILL} ${on ? PILL_ON : PILL_OFF}`} onClick={() => toggleType(type)}>
                {t(`accounts.payments.type.${type}`)}
              </button>
            );
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <PartyFilterSelect
            value={filters.partyId}
            selectedOption={filters.partyId ? { value: filters.partyId, label: filters.partyName || filters.partyId } : null}
            onChange={(option) => update({ partyId: option?.value, partyName: option?.entity?.name || option?.label })}
            placeholder={t('accounts.itemParty.allParties')}
            showPhone={false}
          />
          <select
            className="input"
            value={filters.source}
            aria-label={t('accounts.payments.sourceLabel')}
            onChange={(event) => update({ source: event.target.value === 'all' ? undefined : event.target.value })}
          >
            {SOURCES.map((source) => (
              <option key={source} value={source}>{t(`accounts.payments.source.${source}`)}</option>
            ))}
          </select>
        </div>
      </div>

      {error ? <Notice title={error.message || t('accounts.common.noData')} tone="error" /> : null}

      <div className={STATS_GRID_CLASS}>
        <StatsCard title={t('accounts.payments.moneyIn')} value={money(totals.in)} icon={ArrowDownLeft} tone="success" loading={loading && !data} />
        <StatsCard title={t('accounts.payments.moneyOut')} value={money(totals.out)} icon={ArrowUpRight} tone="danger" loading={loading && !data} />
        <StatsCard
          title={t('accounts.payments.countLabel')}
          value={Number(totals.count || 0).toLocaleString('en-IN')}
          icon={ListChecks}
          loading={loading && !data}
        />
      </div>

      {Object.keys(byType).length ? (
        <div className="flex flex-wrap gap-2">
          {Object.entries(byType).map(([type, value]) => (
            <span key={type} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${TYPE_BADGE[type] || 'bg-secondary-100 text-secondary-700'}`}>
              {t(`accounts.payments.type.${type}`)} · {money(value?.amount)} · {Number(value?.count || 0)}
            </span>
          ))}
        </div>
      ) : null}

      <div className={`card ${loading && data ? 'opacity-60' : ''}`} aria-busy={loading}>
        {loading && !data ? (
          <p className="py-10 text-center text-sm text-secondary-500">{t('accounts.common.loading')}</p>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-sm text-secondary-500">{t('accounts.payments.registerEmpty')}</p>
        ) : (
          <ul className="divide-y divide-secondary-100 dark:divide-slate-900">
            <li className="hidden grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem] gap-3 pb-2 text-[11px] font-semibold uppercase tracking-wide text-secondary-500 md:grid">
              <span>{t('accounts.payments.date')}</span>
              <span>{t('accounts.payments.bill')}</span>
              <span>{t('accounts.payments.party')}</span>
              <span>{t('accounts.payments.howPaid')}</span>
              <span className="text-right">{t('accounts.payments.amount')}</span>
            </li>
            {items.map((item, index) => {
              const isIn = item.direction !== 'out';
              const bill = item.bill || {};
              const partOf = Number(item.transactionAmount) > Number(item.amount);
              return (
                <li
                  key={item.id || `${bill.id}-${index}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 py-3 text-sm md:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem] md:items-start"
                >
                  <span className="text-xs text-secondary-500 md:text-sm md:text-secondary-600">{date(item.date)}</span>
                  <span className={`text-right font-bold tabular-nums md:order-last ${isIn ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                    {isIn ? '+' : '−'}{money(item.amount)}
                  </span>
                  <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-1.5 md:col-span-1">
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase ${TYPE_BADGE[bill.type] || 'bg-secondary-100 text-secondary-700'}`}>
                      {t(`accounts.payments.type.${bill.type}`)}
                    </span>
                    <BillLink type={bill.type} id={bill.id}>{bill.number || String(bill.id || '').slice(0, 8)}</BillLink>
                  </span>
                  <span className="col-span-2 truncate text-secondary-700 md:col-span-1 dark:text-secondary-300">
                    {item.party?.name || <span className="italic text-secondary-400">{isIn ? t('accounts.common.walkIn') : t('accounts.common.noSupplier')}</span>}
                  </span>
                  <span className="col-span-2 min-w-0 md:col-span-1">
                    <span className="block text-ink dark:text-slate-100">
                      {item.label || item.paymentMethod || '—'}
                      {item.bank?.name ? <span className="text-secondary-500"> · {item.bank.name}</span> : null}
                    </span>
                    <span className="block text-[11px] text-secondary-500">
                      {item.source === 'bill'
                        ? t('accounts.payments.paidOnBill')
                        : isIn ? t('accounts.payments.paymentIn') : t('accounts.payments.paymentOut')}
                    </span>
                    {item.isAdvance ? (
                      <span className="block text-[11px] text-secondary-500">{t('accounts.payments.advance', { date: date(item.paidOn || item.date) })}</span>
                    ) : null}
                    {partOf ? (
                      <span className="block text-[11px] text-secondary-500">{t('accounts.payments.partOf', { amount: money(item.transactionAmount) })}</span>
                    ) : null}
                    {item.note ? <span className="block text-[11px] italic text-secondary-500">{item.note}</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {total > PAGE_SIZE ? (
          <Pagination
            page={filters.page}
            pageSize={PAGE_SIZE}
            total={total}
            onPageChange={(page) => update({ page: page > 1 ? page : undefined }, { keepPage: true })}
            showPageSize={false}
          />
        ) : null}
      </div>
    </div>
  );
}
