import { ArrowRight, Barcode, History, Pencil, Plus } from 'lucide-react';
import ActionMenu from '@/components/ui/ActionMenu.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { variantLabel } from '@/lib/inventory/onlineProduct.js';
import StockPill from './StockPill.jsx';

/**
 * The variants of one item, shown under its row in the inventory list when
 * the row is opened. Each variant keeps its own stock and quick actions, so a
 * shop can restock "Lenga - Blue" without leaving the list.
 */
export default function VariantQuickList({
  id,
  variants = [],
  loading = false,
  error = '',
  onRetry,
  unit = '',
  canManage = false,
  canPrintLabels = false,
  onRestock,
  onEdit,
  onPrintLabel,
  onHistory,
  onOpenPage,
}) {
  const { t } = useI18n();
  const money = (amount) => t('currency.formatted', {
    symbol: t('currency.symbol'),
    amount: Number(amount || 0).toFixed(2),
  });

  return (
    <div
      id={id}
      className="rounded-2xl border border-secondary-200/80 bg-secondary-50/40 p-2 dark:border-slate-800 dark:bg-slate-950/40"
      aria-busy={loading || undefined}
    >
      {loading && !variants.length ? (
        <div className="space-y-2 p-1" aria-label={t('common.loading')}>
          {[0, 1].map((key) => (
            <div key={key} className="h-11 animate-pulse rounded-xl bg-secondary-100 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-sm text-rose-700 dark:text-rose-300">
          <span>{error}</span>
          {onRetry ? (
            <button type="button" className="btn-ghost min-h-9 px-3 text-xs" onClick={onRetry}>
              {t('inventory.group.retry')}
            </button>
          ) : null}
        </div>
      ) : !variants.length ? (
        <p className="px-2 py-2 text-sm text-secondary-500">{t('inventory.group.noVariants')}</p>
      ) : (
        <ul className="divide-y divide-secondary-200/70 dark:divide-slate-800">
          {variants.map((variant) => {
            const label = variantLabel(variant.variantOptions) || variant.name;
            return (
              <li
                key={variant.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2 py-2"
                data-variant-id={variant.id}
              >
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-semibold text-ink dark:text-white">{label}</p>
                  <p className="truncate text-xs text-secondary-500">
                    {[variant.sku, money(variant.salePrice)].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <StockPill quantity={variant.sellableStock} unit={unit} />
                <div className="ml-auto flex items-center gap-1">
                  {canManage ? (
                    <button
                      type="button"
                      className="btn-ghost min-h-9 gap-1 rounded-xl px-2.5 text-xs font-semibold"
                      onClick={() => onRestock?.(variant.id)}
                      aria-label={`${t('inventory.restock')}: ${label}`}
                    >
                      <Plus size={14} aria-hidden="true" />
                      <span>{t('inventory.restock')}</span>
                    </button>
                  ) : null}
                  <ActionMenu
                    label={t('common.actions')}
                    actions={[
                      ...(canManage ? [{ label: t('common.edit'), icon: Pencil, onClick: () => onEdit?.(variant.id) }] : []),
                      ...(canPrintLabels && variant.sku
                        ? [{ label: t('barcode.labels.rowAction'), icon: Barcode, onClick: () => onPrintLabel?.(variant.id) }]
                        : []),
                      { label: t('inventory.detail.history') || 'History', icon: History, onClick: () => onHistory?.(variant.id) },
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {onOpenPage ? (
        <div className="border-t border-secondary-200/70 px-2 pt-2 dark:border-slate-800">
          <button
            type="button"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg text-xs font-semibold text-primary hover:underline"
            onClick={onOpenPage}
          >
            {t('inventory.group.openPage')} <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
