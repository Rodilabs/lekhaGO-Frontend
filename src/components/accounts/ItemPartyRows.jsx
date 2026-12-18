import { ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { formatQuantity, useReportFormat } from '@/lib/accounts/format.js';

export function partyName(party, side, t) {
  if (party?.name) return party.name;
  return side === 'purchases' ? t('accounts.common.noSupplier') : t('accounts.common.walkIn');
}

export function rowKey(row, index) {
  return `${row?.party?.id ?? (row?.party ? 'none' : '')}|${row?.item?.key ?? ''}|${index}`;
}

function ItemName({ item }) {
  const { t } = useI18n();
  if (!item) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="truncate">{item.name || '—'}</span>
      {item.kind === 'service' ? (
        <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
          {t('accounts.itemParty.kindService')}
        </span>
      ) : item.kind === 'other' ? (
        <span className="shrink-0 rounded-full bg-secondary-100 px-1.5 py-0.5 text-[10px] font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
          {t('accounts.itemParty.kindOther')}
        </span>
      ) : null}
    </span>
  );
}

function PartyName({ party, side }) {
  const { t } = useI18n();
  const isWalkIn = !party?.id;
  return (
    <span className="min-w-0">
      <span className={`block truncate ${isWalkIn ? 'italic text-secondary-500' : ''}`}>{partyName(party, side, t)}</span>
      {party?.phone ? <span className="block truncate text-[11px] text-secondary-400">{party.phone}</span> : null}
    </span>
  );
}

/**
 * Item × Party rows for any grouping. A table on wide screens and a list of
 * cards on phones; every row opens the bill lines behind it.
 */
export default function ItemPartyRows({ rows = [], groupBy = 'pair', side = 'sales', onRowClick, compact = false }) {
  const { t } = useI18n();
  const { amount, date } = useReportFormat();
  const showParty = groupBy !== 'item';
  const showItem = groupBy !== 'party';
  const unitOf = (row) => (row.item?.unit ? ` ${row.item.unit}` : '');
  const qty = (row) => (groupBy === 'party' ? '' : `${formatQuantity(row.quantity)}${unitOf(row)}`);

  return (
    <>
      <div className={`hidden overflow-x-auto ${compact ? '' : 'md:block'}`}>
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-secondary-200 text-left text-[11px] uppercase tracking-wide text-secondary-500 dark:border-slate-800">
              {showParty ? <th className="py-2 pr-3 font-semibold">{t('accounts.itemParty.party')}</th> : null}
              {showItem ? <th className="py-2 pr-3 font-semibold">{t('accounts.itemParty.item')}</th> : null}
              {groupBy === 'item' ? <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.partyCount')}</th> : null}
              {groupBy === 'party' ? <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.itemCount')}</th> : null}
              {groupBy !== 'party' ? <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.quantity')}</th> : null}
              {groupBy !== 'party' ? <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.averageRate')}</th> : null}
              <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.amount')}</th>
              <th className="py-2 pr-3 text-right font-semibold">{t('accounts.itemParty.billCount')}</th>
              <th className="py-2 text-right font-semibold">{t('accounts.itemParty.lastDate')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={rowKey(row, index)}
                className="cursor-pointer border-b border-secondary-100 transition hover:bg-primary/5 dark:border-slate-900"
                onClick={() => onRowClick?.(row)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onRowClick?.(row);
                  }
                }}
                tabIndex={0}
              >
                {showParty ? <td className="max-w-[14rem] py-2 pr-3"><PartyName party={row.party} side={side} /></td> : null}
                {showItem ? <td className="max-w-[16rem] py-2 pr-3 font-medium text-ink dark:text-slate-100"><ItemName item={row.item} /></td> : null}
                {groupBy === 'item' ? <td className="py-2 pr-3 text-right tabular-nums">{Number(row.partyCount || 0)}</td> : null}
                {groupBy === 'party' ? <td className="py-2 pr-3 text-right tabular-nums">{Number(row.itemCount || 0)}</td> : null}
                {groupBy !== 'party' ? <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{qty(row)}</td> : null}
                {groupBy !== 'party' ? <td className="py-2 pr-3 text-right tabular-nums text-secondary-600 dark:text-secondary-300">{amount(row.averageRate)}</td> : null}
                <td className="py-2 pr-3 text-right font-semibold tabular-nums text-ink dark:text-slate-100">{amount(row.amount)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{Number(row.billCount || 0)}</td>
                <td className="whitespace-nowrap py-2 text-right text-xs text-secondary-500">{date(row.lastDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className={`space-y-2 ${compact ? '' : 'md:hidden'}`}>
        {rows.map((row, index) => (
          <li key={rowKey(row, index)}>
            <button
              type="button"
              onClick={() => onRowClick?.(row)}
              className="flex w-full items-center gap-3 rounded-xl border border-secondary-200/80 bg-white px-3 py-2.5 text-left transition hover:border-primary/40 dark:border-slate-800 dark:bg-slate-950/50"
            >
              <span className="min-w-0 flex-1 text-sm">
                {showItem ? (
                  <span className="block font-semibold text-ink dark:text-slate-100"><ItemName item={row.item} /></span>
                ) : null}
                {showParty ? (
                  <span className={`block text-secondary-600 dark:text-secondary-300 ${showItem ? 'text-xs' : 'font-semibold'}`}>
                    <PartyName party={row.party} side={side} />
                  </span>
                ) : null}
                <span className="mt-0.5 block text-[11px] text-secondary-400">
                  {[
                    groupBy === 'item' ? `${Number(row.partyCount || 0)} ${t('accounts.itemParty.partyCount').toLowerCase()}` : null,
                    groupBy === 'party' ? `${Number(row.itemCount || 0)} ${t('accounts.itemParty.itemCount').toLowerCase()}` : null,
                    qty(row) || null,
                    Number(row.billCount) === 1 ? t('accounts.common.oneBill') : t('accounts.common.bills', { count: Number(row.billCount || 0) }),
                    date(row.lastDate),
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-ink dark:text-slate-100">{amount(row.amount)}</span>
              <ChevronRight size={16} className="shrink-0 text-secondary-400" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
