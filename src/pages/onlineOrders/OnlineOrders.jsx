import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Search, ShoppingBag } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import Notice from '@/components/ui/Notice';
import OrderStatusBadge from '@/components/onlineOrders/OrderStatusBadge.jsx';
import OnlineOrderDialog from '@/components/onlineOrders/OnlineOrderDialog.jsx';
import StoreSetup from '@/components/onlineOrders/StoreSetup.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMaybeDateTime } from '@/lib/dates/datetime';
import { formatMoney } from '@/lib/money/formatting';
import { ORDER_STATUSES, countOrderItems } from '@/lib/onlineStore/access.js';

const PAGE_SIZE = 30;

/**
 * Orders from the shop's own website (Online store add-on). New orders come
 * in as "pending"; confirming one makes a sale and takes the stock.
 */
export default function OnlineOrders() {
  const { t } = useI18n();
  const { businessId, role, canManageFeature } = useAuth();
  const canManage = canManageFeature('onlineOrders');
  const isOwner = role === 'owner' || role === 'admin' || role === 'super_admin';
  const [tab, setTab] = useState('orders');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [orders, setOrders] = useState([]);
  const [counts, setCounts] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const requestRef = useRef(0);

  const load = useCallback(async ({ append = false, offset = 0 } = {}) => {
    if (!businessId) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      const page = await api.getOnlineOrders({ status, search: debouncedSearch, limit: PAGE_SIZE, offset });
      if (requestId !== requestRef.current) return;
      const items = Array.isArray(page?.items) ? page.items : [];
      setOrders((previous) => (append ? [...previous, ...items] : items));
      setCounts(page?.counts || {});
      setTotal(Number(page?.total || 0));
    } catch (err) {
      if (requestId === requestRef.current) {
        setError(err?.payload?.message || err?.message || t('onlineOrders.messages.loadFailed'));
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [businessId, status, debouncedSearch, t]);

  useEffect(() => {
    if (tab === 'orders') load();
  }, [load, tab]);

  const allCount = Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const filters = [{ id: '', label: t('onlineOrders.all'), count: allCount }].concat(
    ORDER_STATUSES.map((id) => ({ id, label: t(`onlineOrders.statuses.${id}`), count: Number(counts[id] || 0) })),
  );

  const onChanged = (updated) => {
    setOrders((previous) => previous.map((entry) => (entry.id === updated.id ? updated : entry)));
    setOpen(updated);
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        id="online-orders-header"
        title={t('onlineOrders.title')}
        subtitle={t('onlineOrders.subtitle')}
        action={
          tab === 'orders' ? (
            <button id="online-orders-refresh" type="button" className="btn-secondary gap-2" onClick={() => load()} disabled={loading}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              {t('onlineOrders.refresh')}
            </button>
          ) : null
        }
      />

      <div role="tablist" className="inline-flex rounded-xl bg-secondary-100 p-1 dark:bg-slate-800">
        {['orders', 'setup'].map((id) => (
          <button
            key={id}
            id={`online-orders-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === id ? 'bg-white text-ink shadow-sm dark:bg-slate-950' : 'text-secondary-500 hover:text-ink'
            }`}
          >
            {t(`onlineOrders.tabs.${id}`)}
            {id === 'orders' && Number(counts.pending) ? (
              <span className="ml-2 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{counts.pending}</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'setup' ? (
        <StoreSetup isOwner={isOwner} />
      ) : (
        <div className="card space-y-4 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {filters.map((filter) => (
                <button
                  key={filter.id || 'all'}
                  id={`online-orders-filter-${filter.id || 'all'}`}
                  type="button"
                  aria-pressed={status === filter.id}
                  onClick={() => setStatus(filter.id)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    status === filter.id
                      ? 'border-primary bg-primary text-white'
                      : 'border-secondary-200 text-secondary-600 hover:border-primary/60 dark:border-slate-700 dark:text-secondary-300'
                  }`}
                >
                  {filter.label}
                  <span className={`ml-1.5 ${status === filter.id ? 'text-white/80' : 'text-secondary-400'}`}>{filter.count}</span>
                </button>
              ))}
            </div>
            <label className="relative block w-full lg:w-72">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
              <input
                id="online-orders-search"
                className="input w-full !pl-9"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('onlineOrders.searchPlaceholder')}
              />
            </label>
          </div>

          {error ? <Notice title={error} tone="error" /> : null}

          {!orders.length && !loading ? (
            <div className="flex flex-col items-center gap-2 py-14 text-center">
              <span className="rounded-full bg-mist p-4 dark:bg-slate-900">
                <ShoppingBag className="h-6 w-6 text-secondary-400" />
              </span>
              <p className="text-sm text-secondary-500">
                {status || debouncedSearch ? t('onlineOrders.emptyFiltered') : t('onlineOrders.empty')}
              </p>
            </div>
          ) : (
            <ul id="online-orders-list" className="divide-y divide-secondary-100 dark:divide-slate-800">
              {orders.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-1 py-3 text-left transition hover:bg-mist/60 dark:hover:bg-slate-900/40"
                    onClick={() => setOpen(order)}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{order.orderNo}</span>
                        <OrderStatusBadge status={order.status} />
                      </p>
                      <p className="mt-0.5 truncate text-sm text-secondary-600">
                        {order.customer?.name}
                        {order.customer?.phone ? ` · ${order.customer.phone}` : ''}
                        {order.customer?.city ? ` · ${order.customer.city}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-ink">{formatMoney(t, order.grandTotal)}</p>
                      <p className="text-xs text-secondary-500">
                        {countOrderItems(order) === 1
                          ? t('onlineOrders.itemsCountOne')
                          : t('onlineOrders.itemsCount', { count: countOrderItems(order) })}
                        {' · '}
                        {formatMaybeDateTime(order.placedAt, 'D MMM, HH:mm')}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {orders.length < total ? (
            <div className="flex justify-center">
              <button
                id="online-orders-more"
                type="button"
                className="btn-secondary"
                onClick={() => load({ append: true, offset: orders.length })}
                disabled={loading}
              >
                {loading ? t('common.loading') : t('onlineOrders.loadMore')}
              </button>
            </div>
          ) : null}
        </div>
      )}

      <OnlineOrderDialog
        isOpen={Boolean(open)}
        order={open}
        canManage={canManage}
        onClose={() => setOpen(null)}
        onChanged={onChanged}
      />
    </div>
  );
}
