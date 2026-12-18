import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog } from '../ui/Dialog.tsx';
import Notice from '../ui/Notice';
import BillLink from './BillLink.jsx';
import { partyName } from './ItemPartyRows.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatQuantity, useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';

const PAGE_SIZE = 50;

/**
 * The bill lines behind one Item × Party row. `query` holds side, partyId,
 * itemKey or productId, from and to — exactly what goes to the server.
 */
export default function ItemPartyLinesDialog({ query, title, onClose }) {
  const { t } = useI18n();
  const { amount, date } = useReportFormat();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const open = Boolean(query);
  const { data, loading, error } = useReportQuery(
    api.itemPartyLines,
    { ...(query || {}), limit, offset: 0 },
    { enabled: open },
  );
  const lines = Array.isArray(data?.items) ? data.items : [];
  const total = Number(data?.total ?? lines.length);
  const totals = data?.totals || {};

  return (
    <Dialog
      isOpen={open}
      onClose={() => {
        setLimit(PAGE_SIZE);
        onClose();
      }}
      title={title || t('accounts.itemParty.linesTitle')}
      size="lg"
    >
      <div className="space-y-3">
        {data ? (
          <p className="text-sm font-semibold text-secondary-600 dark:text-secondary-300">
            {t('accounts.itemParty.linesTotals', { quantity: formatQuantity(totals.quantity), amount: amount(totals.amount) })}
          </p>
        ) : null}
        {error ? <Notice title={error.message || t('accounts.common.noData')} tone="error" /> : null}
        {loading && !data ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-secondary-500">
            <Loader2 size={16} className="animate-spin" /> {t('accounts.common.loading')}
          </p>
        ) : lines.length === 0 && !error ? (
          <p className="py-8 text-center text-sm text-secondary-500">{t('accounts.itemParty.empty')}</p>
        ) : (
          <ul className="divide-y divide-secondary-100 rounded-xl border border-secondary-200/80 dark:divide-slate-800 dark:border-slate-800">
            {lines.map((line, index) => (
              <li key={`${line.docType}-${line.docId}-${index}`} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-xs text-secondary-500">{date(line.date)}</span>
                    <span className="rounded-full bg-secondary-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
                      {t(`accounts.itemParty.docType.${line.docType}`)}
                    </span>
                    <BillLink type={line.docType} id={line.docId}>{line.docNo || String(line.docId || '').slice(0, 8)}</BillLink>
                  </p>
                  <p className="mt-0.5 truncate font-medium text-ink dark:text-slate-100">{line.item?.name || '—'}</p>
                  <p className="truncate text-xs text-secondary-500">{partyName(line.party, query?.side, t)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums text-ink dark:text-slate-100">{amount(line.amount)}</p>
                  <p className="text-[11px] tabular-nums text-secondary-500">
                    {formatQuantity(line.quantity)}{line.item?.unit ? ` ${line.item.unit}` : ''} × {amount(line.unitPrice)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {lines.length < total ? (
          <div className="text-center">
            <button type="button" className="btn-secondary text-xs" disabled={loading} onClick={() => setLimit((value) => value + PAGE_SIZE)}>
              {loading ? <Loader2 size={14} className="animate-spin" /> : null} {t('accounts.common.showMore')}
            </button>
          </div>
        ) : null}
        <p className="text-[11px] text-secondary-400">{t('accounts.itemParty.footnote')}</p>
      </div>
    </Dialog>
  );
}
