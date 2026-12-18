import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import Notice from '../ui/Notice';
import ItemPartyRows, { partyName } from './ItemPartyRows.jsx';
import ItemPartyLinesDialog from './ItemPartyLinesDialog.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { todayISODate } from '@/lib/dates/datetime';
import { getFiscalYearForDate } from '@/lib/accounts/fiscalYear.js';
import { buildLinesQuery } from '@/lib/accounts/itemParty.js';
import { useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';

const LIMIT = 10;

/**
 * A short Item × Party list for one party or one product, this fiscal year,
 * with a link to the full report narrowed the same way.
 */
export default function ItemPartyMiniReport({ side = 'sales', groupBy, partyId, productId, partyLabel, productLabel }) {
  const { t } = useI18n();
  const { money } = useReportFormat();
  const [linesFor, setLinesFor] = useState(null);
  const range = useMemo(() => {
    const today = todayISODate();
    const fiscalYear = getFiscalYearForDate(today);
    return { from: fiscalYear?.from, to: today };
  }, []);

  const params = {
    side,
    groupBy,
    partyId: partyId || undefined,
    productId: productId || undefined,
    from: range.from,
    to: range.to,
    sort: 'amount',
    limit: LIMIT,
    offset: 0,
  };
  const { data, loading, error } = useReportQuery(api.itemPartyReport, params, { enabled: Boolean(partyId || productId) });
  const rows = Array.isArray(data?.items) ? data.items : [];
  const total = Number(data?.total ?? rows.length);

  const fullReport = useMemo(() => {
    const search = new URLSearchParams({ side, groupBy });
    if (range.from) search.set('from', range.from);
    if (range.to) search.set('to', range.to);
    if (partyId) search.set('partyId', partyId);
    if (partyLabel) search.set('partyName', partyLabel);
    if (productId) search.set('productId', productId);
    if (productLabel) search.set('productName', productLabel);
    return `/app/reports/item-party?${search.toString()}`;
  }, [groupBy, partyId, partyLabel, productId, productLabel, range.from, range.to, side]);

  const filters = { side, from: range.from, to: range.to, partyId, productId };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-secondary-500 dark:text-secondary-400">
          {data ? `${money(data.summary?.amount)} · ${t('accounts.common.bills', { count: Number(data.summary?.billCount || 0) })}` : null}
        </p>
        <Link to={fullReport} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          {t('accounts.itemParty.seeFullReport')} <ArrowUpRight size={12} />
        </Link>
      </div>
      {error ? <Notice title={error.message || t('accounts.common.noData')} tone="error" /> : null}
      {loading && !data ? (
        <p className="flex items-center justify-center gap-2 py-6 text-sm text-secondary-500">
          <Loader2 size={14} className="animate-spin" /> {t('accounts.common.loading')}
        </p>
      ) : rows.length === 0 && !error ? (
        <p className="py-6 text-center text-sm text-secondary-500">{t('accounts.itemParty.empty')}</p>
      ) : (
        <ItemPartyRows
          rows={rows}
          groupBy={groupBy}
          side={side}
          compact
          onRowClick={(row) => {
            const title = [row.item?.name, Object.prototype.hasOwnProperty.call(row, 'party') ? partyName(row.party, side, t) : partyLabel]
              .filter(Boolean)
              .join(' · ');
            setLinesFor({ query: buildLinesQuery(row, filters), title });
          }}
        />
      )}
      {total > rows.length ? (
        <Link to={fullReport} className="block text-center text-xs font-semibold text-primary hover:underline">
          {t('accounts.common.showMore')}
        </Link>
      ) : null}
      <p className="text-[11px] text-secondary-400">{t('accounts.itemParty.footnote')}</p>
      <ItemPartyLinesDialog query={linesFor?.query || null} title={linesFor?.title} onClose={() => setLinesFor(null)} />
    </div>
  );
}
