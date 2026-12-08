import { useI18n } from '@/lib/i18n.jsx';
import { stockStatus } from '@/lib/inventory/variantGroup.js';

const TONES = {
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
  low: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
  out: 'bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
};

export const formatQty = (value) =>
  Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });

/**
 * A stock count with its state in words as well as colour:
 * "8 pcs", "3 pcs · Low", "Out of stock".
 */
export default function StockPill({ quantity, unit = '', className = '' }) {
  const { t } = useI18n();
  const status = stockStatus(quantity);
  const text = status === 'out'
    ? t('inventory.group.outOfStock')
    : `${formatQty(quantity)}${unit ? ` ${unit}` : ''}${status === 'low' ? ` · ${t('inventory.group.low')}` : ''}`;
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONES[status]} ${className}`}
    >
      {text}
    </span>
  );
}
