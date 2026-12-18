import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import SidePanel from './SidePanel.jsx';
import Notice from '../ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatQuantity, useReportFormat } from '@/lib/accounts/format.js';
import { useReportQuery } from '@/lib/accounts/useReportQuery.js';

const PAGE_SIZE = 100;

/** The items and values behind an opening or closing stock figure. */
export default function StockValuationPanel({ open, onClose, asOf, title }) {
  const { t } = useI18n();
  const { money, amount, date } = useReportFormat();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { data, loading, error } = useReportQuery(
    api.stockValuationReport,
    { to: asOf, limit, offset: 0 },
    { enabled: open && Boolean(asOf) },
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const total = Number(data?.total ?? items.length);

  return (
    <SidePanel
      open={open}
      onClose={() => {
        setLimit(PAGE_SIZE);
        onClose();
      }}
      title={title || t('accounts.stock.title')}
      subtitle={t('accounts.stock.subtitle', { date: date(data?.asOf || asOf), count: total.toLocaleString('en-IN') })}
      closeLabel={t('accounts.common.close')}
      footer={(
        <div className="flex items-center justify-between text-sm font-bold text-ink dark:text-slate-100">
          <span>{t('accounts.stock.totalValue')}</span>
          <span className="tabular-nums">{loading && !data ? '…' : money(data?.totalValue)}</span>
        </div>
      )}
    >
      {error ? <Notice title={error.message || t('accounts.common.noData')} tone="error" /> : null}
      {loading && !data ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-secondary-500">
          <Loader2 size={16} className="animate-spin" /> {t('accounts.common.loading')}
        </p>
      ) : items.length === 0 && !error ? (
        <p className="py-10 text-center text-sm text-secondary-500">{t('accounts.stock.empty')}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-secondary-200 text-[11px] uppercase tracking-wide text-secondary-500 dark:border-slate-800">
              <th className="py-2 text-left font-semibold">{t('accounts.stock.item')}</th>
              <th className="py-2 text-right font-semibold">{t('accounts.stock.quantity')}</th>
              <th className="py-2 text-right font-semibold">{t('accounts.stock.cost')}</th>
              <th className="py-2 text-right font-semibold">{t('accounts.stock.value')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.productId || item.name} className="border-b border-secondary-100 align-top dark:border-slate-900">
                <td className="py-2 pr-2">
                  <p className="font-medium text-ink dark:text-slate-100">{item.name}</p>
                  {item.sku ? <p className="text-[11px] text-secondary-400">{item.sku}</p> : null}
                </td>
                <td className="whitespace-nowrap py-2 text-right tabular-nums">
                  {formatQuantity(item.quantity)}{item.unit ? ` ${item.unit}` : ''}
                </td>
                <td className={`py-2 text-right tabular-nums ${Number(item.cost) ? '' : 'text-amber-600 dark:text-amber-400'}`}>
                  {amount(item.cost)}
                </td>
                <td className="py-2 text-right font-semibold tabular-nums">{amount(item.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.length < total ? (
        <div className="pt-4 text-center">
          <button type="button" className="btn-secondary" disabled={loading} onClick={() => setLimit((value) => value + PAGE_SIZE)}>
            {loading ? <Loader2 size={14} className="animate-spin" /> : null} {t('accounts.common.showMore')}
          </button>
        </div>
      ) : null}
    </SidePanel>
  );
}
