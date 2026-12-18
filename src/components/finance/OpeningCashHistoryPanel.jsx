import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import SidePanel from '../accounts/SidePanel.jsx';
import Notice from '../ui/Notice';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { choiceLabel, creatorName, getErrorMessage, isOpeningCashUnavailable, signedMoney } from '../../lib/finance/openingCash';

const PAGE_SIZE = 50;

/** Every opening cash choice the shop has saved, newest first. */
export default function OpeningCashHistoryPanel({
  open,
  onClose,
  canManage,
  money,
  formatDate,
  onRemove,
  onUnavailable,
  refreshKey = 0,
}) {
  const { t } = useI18n();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const loadPage = useCallback(async (offset) => {
    const current = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const payload = await api.dayBookCashAdjustments({ limit: PAGE_SIZE, offset }, { force: true });
      if (current !== requestId.current) return;
      const next = Array.isArray(payload?.items) ? payload.items : [];
      setItems((prev) => (offset === 0 ? next : [...prev, ...next]));
      setTotal(Number(payload?.total) || 0);
    } catch (err) {
      if (current !== requestId.current) return;
      const message = getErrorMessage(err, t('openingCash.history.loadFailed'));
      setError(message);
      if (isOpeningCashUnavailable(err)) onUnavailable?.(message);
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [onUnavailable, t]);

  useEffect(() => {
    if (!open) return undefined;
    loadPage(0);
    return () => { requestId.current += 1; };
  }, [open, refreshKey, loadPage]);

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={t('openingCash.history.title')}
      subtitle={t('openingCash.history.subtitle')}
      closeLabel={t('common.close')}
      footer={total > items.length ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-secondary-500">
            {t('openingCash.history.shown', { shown: items.length, total })}
          </span>
          <button
            type="button"
            className="btn-secondary min-h-[36px] gap-2 text-xs"
            onClick={() => loadPage(items.length)}
            disabled={loading}
          >
            {loading ? <Loader2 size={13} className="animate-spin" /> : null}
            {t('openingCash.history.loadMore')}
          </button>
        </div>
      ) : null}
    >
      {error ? <Notice title={error} tone="error" /> : null}

      {loading && !items.length ? (
        <p className="flex items-center gap-2 text-sm text-secondary-500">
          <Loader2 size={14} className="animate-spin" /> {t('common.loading')}
        </p>
      ) : null}

      {!loading && !error && !items.length ? (
        <p className="rounded-xl bg-mist px-3 py-4 text-center text-sm text-secondary-500 dark:bg-slate-900">
          {t('openingCash.history.empty')}
        </p>
      ) : null}

      {items.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-secondary-500">
              <tr>
                <th className="py-2 pr-2">{t('openingCash.history.date')}</th>
                <th className="py-2 pr-2">{t('openingCash.history.choice')}</th>
                <th className="py-2 pr-2 text-right">{t('openingCash.history.amount')}</th>
                <th className="py-2 pr-2">{t('openingCash.history.note')}</th>
                <th className="py-2 pr-2">{t('openingCash.history.savedBy')}</th>
                {canManage ? <th className="py-2"><span className="sr-only">{t('openingCash.remove')}</span></th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary-100 dark:divide-slate-800">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap py-2 pr-2 text-xs">{formatDate(item.date)}</td>
                  <td className="py-2 pr-2 text-xs">{choiceLabel(item, t, money)}</td>
                  <td className="whitespace-nowrap py-2 pr-2 text-right text-xs font-semibold">
                    {item.mode === 'reset' ? '—' : item.mode === 'add' ? signedMoney(item.amount, money) : money(item.amount)}
                  </td>
                  <td className="py-2 pr-2 text-xs text-secondary-500">{item.note || '—'}</td>
                  <td className="py-2 pr-2 text-xs text-secondary-500">{creatorName(item.createdBy) || '—'}</td>
                  {canManage ? (
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
                        onClick={() => onRemove?.(item)}
                      >
                        {t('openingCash.remove')}
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </SidePanel>
  );
}
