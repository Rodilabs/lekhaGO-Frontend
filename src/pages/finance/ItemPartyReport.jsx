import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Boxes, Receipt, Search, Users, Wallet, X } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Notice from '../../components/ui/Notice';
import Pagination from '../../components/ui/Pagination';
import RefreshButton from '../../components/ui/RefreshButton.jsx';
import StatsCard, { STATS_GRID_CLASS } from '../../components/ui/StatsCard.jsx';
import PartyFilterSelect from '../../components/parties/PartyFilterSelect.jsx';
import AccountsReportLinks from '../../components/accounts/AccountsReportLinks.jsx';
import AccountsAccessNote from '../../components/accounts/AccountsAccessNote.jsx';
import StatementRangePicker from '../../components/accounts/StatementRangePicker.jsx';
import ItemPartyRows, { partyName } from '../../components/accounts/ItemPartyRows.jsx';
import ItemPartyLinesDialog from '../../components/accounts/ItemPartyLinesDialog.jsx';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { COST_HIDDEN, FEATURE_DISABLED, useAccountsReportAccess } from '../../lib/accounts/access.js';
import { useReportFormat } from '../../lib/accounts/format.js';
import { useReportQuery } from '../../lib/accounts/useReportQuery.js';
import {
  ITEM_PARTY_PAGE_SIZE,
  ITEM_PARTY_SORTS,
  buildItemPartyParams,
  buildLinesQuery,
  readItemPartyFilters,
} from '../../lib/accounts/itemParty.js';

const SEGMENT = 'rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm';
const SEGMENT_ON = 'bg-white text-ink shadow-sm dark:bg-slate-800 dark:text-white';
const SEGMENT_OFF = 'text-secondary-500 hover:text-ink-light dark:text-secondary-400';

/**
 * Item × Party: which customer took which item, and which supplier sold the
 * shop which item. Every filter lives in the address bar, so the links from
 * the statements, party and product screens open it already narrowed.
 */
export default function ItemPartyReport() {
  const { t } = useI18n();
  const access = useAccountsReportAccess();
  const { money } = useReportFormat();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(
    () => readItemPartyFilters(searchParams, { allowPurchases: access.itemPartyPurchases }),
    [access.itemPartyPurchases, searchParams],
  );
  const [searchDraft, setSearchDraft] = useState(filters.search);
  const [linesFor, setLinesFor] = useState(null);

  useEffect(() => {
    setSearchDraft(filters.search);
  }, [filters.search]);

  const params = useMemo(() => buildItemPartyParams(filters), [filters]);
  const { data, loading, refreshing, error, refresh } = useReportQuery(api.itemPartyReport, params, {
    enabled: access.itemParty,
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

  const rows = Array.isArray(data?.items) ? data.items : [];
  const summary = data?.summary || {};
  const period = data?.period || {};
  const total = Number(data?.total ?? rows.length);
  const blockedCode = error?.code === COST_HIDDEN || error?.code === FEATURE_DISABLED ? error.code : '';
  const walkInOnly = filters.partyId === 'none';

  const openLines = (row) => {
    const titleParts = [];
    if (row.item?.name) titleParts.push(row.item.name);
    if (Object.prototype.hasOwnProperty.call(row, 'party')) titleParts.push(partyName(row.party, filters.side, t));
    setLinesFor({ query: buildLinesQuery(row, filters, period), title: titleParts.join(' · ') });
  };

  const header = (
    <>
      <PageHeader
        title={t('accounts.itemParty.title')}
        subtitle={t('accounts.itemParty.subtitle')}
        action={access.itemParty ? <RefreshButton refreshing={refreshing} onClick={refresh} className="min-h-[40px]" /> : null}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/app/reports" className="btn-ghost min-h-[36px] gap-1.5 px-2 text-xs">
          <ArrowLeft size={14} /> {t('nav.reports')}
        </Link>
        <AccountsReportLinks />
      </div>
    </>
  );

  if (!access.itemParty || blockedCode === FEATURE_DISABLED) {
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-xl bg-secondary-100/80 p-1 dark:bg-slate-900/80" role="tablist">
            {['sales', ...(access.itemPartyPurchases ? ['purchases'] : [])].map((side) => (
              <button
                key={side}
                type="button"
                role="tab"
                aria-selected={filters.side === side}
                onClick={() => update({ side, partyId: undefined, partyName: undefined })}
                className={`${SEGMENT} ${filters.side === side ? SEGMENT_ON : SEGMENT_OFF}`}
              >
                {side === 'sales' ? t('accounts.itemParty.sideSales') : t('accounts.itemParty.sidePurchases')}
              </button>
            ))}
          </div>
          <div className="flex gap-1 rounded-xl bg-secondary-100/80 p-1 dark:bg-slate-900/80" role="group">
            {[
              ['pair', 'groupPair'],
              ['item', 'groupItem'],
              ['party', 'groupParty'],
            ].map(([value, key]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.groupBy === value}
                onClick={() => update({ groupBy: value })}
                className={`${SEGMENT} ${filters.groupBy === value ? SEGMENT_ON : SEGMENT_OFF}`}
              >
                {t(`accounts.itemParty.${key}`)}
              </button>
            ))}
          </div>
        </div>

        <StatementRangePicker
          from={filters.from || period.from}
          to={filters.to || period.to}
          onChange={({ from, to }) => update({ from, to })}
          idPrefix="item-party"
        />

        <div className="grid gap-3 border-t border-secondary-200/70 pt-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,11rem)] dark:border-slate-800/60">
          <div className="min-w-0 space-y-1.5">
            {walkInOnly ? (
              <div className="input flex items-center justify-between gap-2">
                <span className="truncate text-sm">{partyName(null, filters.side, t)}</span>
                <button type="button" className="text-secondary-400 hover:text-ink" aria-label={t('accounts.common.clear')} onClick={() => update({ partyId: undefined })}>
                  <X size={14} />
                </button>
              </div>
            ) : (
              <PartyFilterSelect
                value={filters.partyId}
                selectedOption={filters.partyId ? { value: filters.partyId, label: filters.partyName || filters.partyId } : null}
                onChange={(option) => update({ partyId: option?.value, partyName: option?.entity?.name || option?.label })}
                type={filters.side === 'purchases' ? 'supplier' : 'both'}
                placeholder={t('accounts.itemParty.allParties')}
                showPhone={false}
              />
            )}
            {!walkInOnly ? (
              <button type="button" className="text-[11px] font-semibold text-primary hover:underline" onClick={() => update({ partyId: 'none', partyName: undefined })}>
                {t('accounts.itemParty.onlyWalkIn')}
              </button>
            ) : null}
          </div>
          <form
            className="flex min-w-0 gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              update({ search: searchDraft.trim() });
            }}
          >
            <input
              className="input-compact h-9 min-w-0 flex-1 py-1.5 text-base md:text-sm"
              value={searchDraft}
              placeholder={t('accounts.itemParty.searchPlaceholder')}
              onChange={(event) => setSearchDraft(event.target.value)}
              aria-label={t('accounts.common.search')}
            />
            <button type="submit" className="btn-primary h-9 shrink-0 gap-1.5 px-3 py-0 text-xs md:py-0">
              <Search size={13} /> <span className="hidden sm:inline">{t('accounts.common.search')}</span>
            </button>
          </form>
          <select
            className="input-compact h-9 w-full self-start py-1 text-base md:text-sm"
            value={filters.sort}
            aria-label={t('accounts.itemParty.sortLabel')}
            onChange={(event) => update({ sort: event.target.value })}
          >
            {ITEM_PARTY_SORTS.map((sort) => (
              <option key={sort} value={sort}>{`${t('accounts.itemParty.sortLabel')}: ${t(`accounts.itemParty.sort.${sort}`)}`}</option>
            ))}
          </select>
        </div>

        {filters.productId || filters.itemKey ? (
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
              {t('accounts.itemParty.productFilter', { name: filters.productName || filters.itemKey || filters.productId })}
              <button type="button" aria-label={t('accounts.common.clear')} onClick={() => update({ productId: undefined, productName: undefined, itemKey: undefined })}>
                <X size={12} />
              </button>
            </span>
          </div>
        ) : null}
      </div>

      {error && error.code !== COST_HIDDEN ? (
        <Notice title={error.message || t('accounts.common.noData')} tone="error" />
      ) : null}
      {error?.code === COST_HIDDEN ? <AccountsAccessNote code={COST_HIDDEN} message={error.message} /> : null}

      <div className={STATS_GRID_CLASS}>
        <StatsCard title={t('accounts.itemParty.summaryAmount')} value={money(summary.amount)} icon={Wallet} tone="info" loading={loading && !data} />
        <StatsCard title={t('accounts.itemParty.summaryBills')} value={Number(summary.billCount || 0).toLocaleString('en-IN')} icon={Receipt} loading={loading && !data} />
        <StatsCard title={t('accounts.itemParty.summaryItems')} value={Number(summary.itemCount || 0).toLocaleString('en-IN')} icon={Boxes} loading={loading && !data} />
        <StatsCard title={t('accounts.itemParty.summaryParties')} value={Number(summary.partyCount || 0).toLocaleString('en-IN')} icon={Users} loading={loading && !data} />
      </div>

      <div className={`card ${loading && data ? 'opacity-60' : ''}`} aria-busy={loading}>
        {loading && !data ? (
          <p className="py-10 text-center text-sm text-secondary-500">{t('accounts.common.loading')}</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-secondary-500">{t('accounts.itemParty.empty')}</p>
        ) : (
          <ItemPartyRows rows={rows} groupBy={filters.groupBy} side={filters.side} onRowClick={openLines} />
        )}
        {total > ITEM_PARTY_PAGE_SIZE ? (
          <Pagination
            page={filters.page}
            pageSize={ITEM_PARTY_PAGE_SIZE}
            total={total}
            onPageChange={(page) => update({ page: page > 1 ? page : undefined }, { keepPage: true })}
            showPageSize={false}
          />
        ) : null}
        <p className="mt-3 text-[11px] text-secondary-400">{t('accounts.itemParty.footnote')}</p>
      </div>

      <ItemPartyLinesDialog
        query={linesFor?.query || null}
        title={linesFor?.title}
        onClose={() => setLinesFor(null)}
      />
    </div>
  );
}
