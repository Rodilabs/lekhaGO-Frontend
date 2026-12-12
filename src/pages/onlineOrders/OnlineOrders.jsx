import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, Clock, PackageCheck, RefreshCw, Search, Settings2, ShoppingBag, Truck, Wallet, X } from 'lucide-react';
import PageHeader from '@/components/layout/PageHeader';
import Notice from '@/components/ui/Notice';
import StatsCard, { STATS_GRID_CLASS } from '@/components/ui/StatsCard.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import OrderStatusBadge, { PaymentChip } from '@/components/onlineOrders/OrderStatusBadge.jsx';
import OnlineOrderDialog from '@/components/onlineOrders/OnlineOrderDialog.jsx';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { SSE_EVENTS, useSSEEvent } from '@/hooks/useSSE';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMaybeDateTime } from '@/lib/dates/datetime';
import { formatMoney } from '@/lib/money/formatting';
import { buildSettingsTabPath, ONLINE_STORE_SETTINGS_TAB } from '@/lib/business/settingsTabs';
import { ORDER_STATUSES, orderListQuery } from '@/lib/onlineStore/access.js';

const PAGE_SIZE = 25;
const EMPTY_META = { page: 1, pages: 1, total: 0, statusCounts: {}, toReview: 0 };

/**
 * Orders from the shop's own website (Online store add-on). New orders come
 * in as PENDING; confirming one makes a normal sale and moves the stock.
 */
export default function OnlineOrders() {
  const { t } = useI18n();
  const { businessId, canManageFeature, canViewFeature } = useAuth();
  const canManage = canManageFeature('onlineOrders');
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState([]);
  const [meta, setMeta] = useState(EMPTY_META);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newOrder, setNewOrder] = useState(null);
  const requestRef = useRef(0);
  const openOrderNumber = searchParams.get('order') || '';

  const loadSummary = useCallback(async () => {
    if (!businessId) return;
    try {
      setSummary(await api.getOnlineOrderSummary());
    } catch {
      setSummary(null);
    }
  }, [businessId]);

  const loadOrders = useCallback(async () => {
    if (!businessId) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      const result = await api.getOnlineOrders(
        orderListQuery({ tab, q: debouncedSearch, from, to, page, limit: PAGE_SIZE }),
      );
      if (requestId !== requestRef.current) return;
      setOrders(Array.isArray(result?.orders) ? result.orders : []);
      setMeta({ ...EMPTY_META, ...(result?.meta || {}) });
    } catch (err) {
      if (requestId === requestRef.current) {
        setOrders([]);
        setError(err?.payload?.message || err?.message || t('onlineOrders.messages.loadFailed'));
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [businessId, tab, debouncedSearch, from, to, page, t]);

  const reload = useCallback(() => {
    loadOrders();
    loadSummary();
  }, [loadOrders, loadSummary]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    setPage(1);
  }, [tab, debouncedSearch, from, to]);

  useSSEEvent(SSE_EVENTS.ONLINE_ORDERS_CHANGED, (detail) => {
    if (detail?.type === 'created' && detail.orderNumber) setNewOrder(detail.orderNumber);
    reload();
  });

  const openOrder = (orderNumber) => {
    const next = new URLSearchParams(searchParams);
    if (orderNumber) next.set('order', String(orderNumber));
    else next.delete('order');
    setSearchParams(next, { replace: true });
  };

  const counts = meta.statusCounts || {};
  const allCount = ORDER_STATUSES.reduce((sum, key) => sum + (Number(counts[key]) || 0), 0);
  const filters = [
    { id: '', label: t('onlineOrders.all'), count: allCount },
    ...ORDER_STATUSES.map((id) => ({ id, label: t(`onlineOrders.statuses.${id}`), count: Number(counts[id] || 0) })),
    { id: 'review', label: t('onlineOrders.review'), count: Number(meta.toReview || 0), alert: Number(meta.toReview || 0) > 0 },
  ];
  const money = (value) => formatMoney(t, value);
  const filtered = Boolean(tab || debouncedSearch || from || to);
  const todayOrders = Number(summary?.todayOrders || 0);

  return (
    <div className="space-y-5">
      <PageHeader
        id="online-orders-header"
        title={t('onlineOrders.title')}
        subtitle={t('onlineOrders.subtitle')}
        action={(
          <div className="flex flex-wrap gap-2">
            {canViewFeature('settings') ? (
              <Link
                id="online-orders-settings"
                to={buildSettingsTabPath(ONLINE_STORE_SETTINGS_TAB)}
                className="btn-secondary gap-2"
              >
                <Settings2 size={16} />
                {t('onlineOrders.settingsLink')}
              </Link>
            ) : null}
            <button id="online-orders-refresh" type="button" className="btn-secondary gap-2" onClick={reload} disabled={loading}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
              {t('onlineOrders.refresh')}
            </button>
          </div>
        )}
      />

      {newOrder ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
        >
          <Bell size={16} className="shrink-0" />
          <span className="min-w-0 flex-1 font-medium">{t('onlineOrders.newOrder', { orderNumber: newOrder })}</span>
          <button
            type="button"
            className="font-semibold underline-offset-2 hover:underline"
            onClick={() => {
              openOrder(newOrder);
              setNewOrder(null);
            }}
          >
            {t('onlineOrders.open')}
          </button>
          <button type="button" className="rounded-lg p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/40" onClick={() => setNewOrder(null)} aria-label={t('common.close')}>
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div className={STATS_GRID_CLASS}>
        <StatsCard
          id="online-orders-stat-pending"
          title={t('onlineOrders.summary.pending')}
          value={summary ? Number(summary.pending || 0) : '…'}
          icon={Clock}
          tone={Number(summary?.pending) ? 'warning' : 'default'}
          onClick={() => setTab('PENDING')}
          isActive={tab === 'PENDING'}
        />
        <StatsCard
          id="online-orders-stat-to-ship"
          title={t('onlineOrders.summary.toShip')}
          value={summary ? Number(summary.toShip || 0) : '…'}
          icon={PackageCheck}
          tone="info"
        />
        <StatsCard
          id="online-orders-stat-on-the-way"
          title={t('onlineOrders.summary.onTheWay')}
          value={summary ? Number(summary.onTheWay || 0) : '…'}
          icon={Truck}
          onClick={() => setTab('SHIPPED')}
          isActive={tab === 'SHIPPED'}
        />
        <StatsCard
          id="online-orders-stat-today"
          title={t('onlineOrders.summary.today')}
          value={summary ? money(summary.todaySales) : '…'}
          hint={summary
            ? (todayOrders === 1 ? t('onlineOrders.summary.todayOrdersOne') : t('onlineOrders.summary.todayOrders', { count: todayOrders }))
            : ''}
          icon={Wallet}
          tone="success"
        />
      </div>

      <div className="card space-y-4 p-4">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist">
          {filters.map((filter) => (
            <button
              key={filter.id || 'all'}
              id={`online-orders-filter-${filter.id || 'all'}`}
              type="button"
              role="tab"
              aria-selected={tab === filter.id}
              onClick={() => setTab(filter.id)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                tab === filter.id
                  ? 'border-primary bg-primary text-white'
                  : filter.alert
                    ? 'border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-400 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                    : 'border-secondary-200 text-secondary-600 hover:border-primary/60 dark:border-slate-700 dark:text-secondary-300'
              }`}
            >
              {filter.label}
              <span className={`ml-1.5 ${tab === filter.id ? 'text-white/80' : 'text-secondary-400'}`}>{filter.count}</span>
            </button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto_auto] md:items-end">
          <label className="relative block">
            <span className="sr-only">{t('onlineOrders.searchPlaceholder')}</span>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-secondary-400" />
            <input
              id="online-orders-search"
              className="input w-full !pl-9"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('onlineOrders.searchPlaceholder')}
            />
          </label>
          <div className="min-w-0">
            <label className="label" htmlFor="online-orders-from">{t('onlineOrders.from')}</label>
            <FlexibleDateInput id="online-orders-from" className="input mt-1" value={from} onChange={(event) => setFrom(event.target.value)} showConvertedHint={false} />
          </div>
          <div className="min-w-0">
            <label className="label" htmlFor="online-orders-to">{t('onlineOrders.to')}</label>
            <FlexibleDateInput id="online-orders-to" className="input mt-1" value={to} onChange={(event) => setTo(event.target.value)} showConvertedHint={false} />
          </div>
          {from || to ? (
            <button type="button" className="btn-ghost h-10" onClick={() => { setFrom(''); setTo(''); }}>
              {t('onlineOrders.clearDates')}
            </button>
          ) : <span className="hidden md:block" />}
        </div>

        {error ? <Notice title={error} tone="error" /> : null}

        {!orders.length && !loading ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <span className="rounded-full bg-mist p-4 dark:bg-slate-900">
              <ShoppingBag className="h-6 w-6 text-secondary-400" />
            </span>
            <p className="text-sm text-secondary-500">
              {filtered ? t('onlineOrders.emptyFiltered') : t('onlineOrders.empty')}
            </p>
          </div>
        ) : (
          <div className="-mx-4 overflow-x-auto">
            <table id="online-orders-table" className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-secondary-100 text-left text-xs text-secondary-500 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2 font-semibold">{t('onlineOrders.columns.order')}</th>
                  <th className="px-3 py-2 font-semibold">{t('onlineOrders.columns.customer')}</th>
                  <th className="hidden px-3 py-2 font-semibold lg:table-cell">{t('onlineOrders.columns.district')}</th>
                  <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.columns.total')}</th>
                  <th className="px-3 py-2 font-semibold">{t('onlineOrders.columns.payment')}</th>
                  <th className="px-4 py-2 font-semibold">{t('onlineOrders.columns.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-secondary-100 dark:divide-slate-800">
                {orders.map((order) => {
                  const units = Number(order.itemCount || 0);
                  return (
                    <tr
                      key={order.id}
                      id={`online-order-row-${order.orderNumber}`}
                      tabIndex={0}
                      className="cursor-pointer transition hover:bg-mist/60 focus:bg-mist/60 focus:outline-none dark:hover:bg-slate-900/40"
                      onClick={() => openOrder(order.orderNumber)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') openOrder(order.orderNumber);
                      }}
                    >
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-ink">#{order.orderNumber}</p>
                        <p className="text-xs text-secondary-500">{formatMaybeDateTime(order.createdAt, 'D MMM, HH:mm')}</p>
                      </td>
                      <td className="max-w-[14rem] px-3 py-3 align-top">
                        <p className="truncate font-medium text-ink">{order.customerName}</p>
                        <p className="truncate text-xs text-secondary-500">
                          {order.customerPhone}
                          {' · '}
                          {units === 1 ? t('onlineOrders.itemsCountOne') : t('onlineOrders.itemsCount', { count: units })}
                        </p>
                      </td>
                      <td className="hidden px-3 py-3 align-top text-secondary-600 lg:table-cell">{order.shipDistrict || '—'}</td>
                      <td className="px-3 py-3 text-right align-top font-semibold text-ink">{money(order.grandTotal)}</td>
                      <td className="px-3 py-3 align-top">
                        <PaymentChip method={order.paymentMethod} status={order.paymentStatus} />
                        {order.needsReview ? (
                          <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">{t('onlineOrders.checkPayment')}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 align-top"><OrderStatusBadge status={order.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {Number(meta.pages) > 1 ? (
          <div className="flex items-center justify-between gap-3 border-t border-secondary-100 pt-3 text-sm dark:border-slate-800">
            <button
              id="online-orders-prev"
              type="button"
              className="btn-secondary"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={loading || page <= 1}
            >
              {t('onlineOrders.previous')}
            </button>
            <span className="text-secondary-500">{t('onlineOrders.page', { page: meta.page, pages: meta.pages })}</span>
            <button
              id="online-orders-next"
              type="button"
              className="btn-secondary"
              onClick={() => setPage((value) => Math.min(Number(meta.pages) || 1, value + 1))}
              disabled={loading || page >= Number(meta.pages)}
            >
              {t('onlineOrders.next')}
            </button>
          </div>
        ) : null}
      </div>

      <OnlineOrderDialog
        isOpen={Boolean(openOrderNumber)}
        orderNumber={openOrderNumber}
        canManage={canManage}
        onClose={() => openOrder('')}
        onChanged={reload}
      />
    </div>
  );
}
