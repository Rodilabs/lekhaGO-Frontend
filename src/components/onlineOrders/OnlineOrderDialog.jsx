import { useEffect, useState } from 'react';
import { Check, MapPin, Phone, Truck, X } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import OrderStatusBadge from '@/components/onlineOrders/OrderStatusBadge.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMaybeDateTime } from '@/lib/dates/datetime';
import { formatMoney } from '@/lib/money/formatting';
import { optionsLabel, orderActions } from '@/lib/onlineStore/access.js';

const TIME_FIELDS = ['placedAt', 'confirmedAt', 'packedAt', 'shippedAt', 'deliveredAt', 'cancelledAt'];
const NEXT_LABELS = { packed: 'markPacked', shipped: 'markShipped', delivered: 'markDelivered' };

/**
 * One website order: who ordered, what, the totals and its history, with the
 * next steps staff can take (confirm, packed, shipped, delivered, cancel).
 * `onChanged(order)` gets the order as the server returns it after a step.
 */
export default function OnlineOrderDialog({ order: initial, isOpen, onClose, onChanged, canManage = false }) {
  const { t } = useI18n();
  const [order, setOrder] = useState(initial);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState(''); // '' | 'cancel' | 'delivered'
  const [reason, setReason] = useState('');
  const [cash, setCash] = useState('');

  useEffect(() => {
    setOrder(initial);
    setError('');
    setNotice('');
    setPanel('');
    setReason('');
  }, [initial]);

  if (!order) return null;
  const money = (value) => formatMoney(t, value);
  const actions = orderActions(order);

  const run = async (label, call, success) => {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      const updated = await call();
      if (updated?.id) {
        setOrder(updated);
        onChanged?.(updated);
      }
      const warnings = Array.isArray(updated?.stockWarnings) ? updated.stockWarnings : [];
      const short = warnings
        .map((entry) => entry?.productName || entry?.name)
        .filter(Boolean)
        .join(', ');
      setNotice(short ? `${success} ${t('onlineOrders.messages.stockWarning', { items: short })}` : success);
      setPanel('');
    } catch (err) {
      setError(err?.payload?.message || err?.message || String(err));
    } finally {
      setBusy('');
    }
  };

  const confirm = () =>
    run('confirm', () => api.confirmOnlineOrder(order.id), t('onlineOrders.messages.confirmed'));
  const moveTo = (status) => {
    if (status === 'delivered') {
      const due = order.sale ? Number(order.sale.dueAmount || 0) : Number(order.grandTotal || 0);
      setCash(order.partyId && due > 0 ? String(due) : '0');
      setPanel('delivered');
      return;
    }
    run(status, () => api.updateOnlineOrderStatus(order.id, { status }), t('onlineOrders.messages.updated'));
  };
  const deliver = () => {
    const amount = Number(String(cash).replace(/,/g, '')) || 0;
    run(
      'delivered',
      () => api.updateOnlineOrderStatus(order.id, {
        status: 'delivered',
        ...(order.partyId && amount > 0 ? { amountReceived: amount, paymentMethod: 'cash' } : {}),
      }),
      t('onlineOrders.messages.updated'),
    );
  };
  const cancel = () =>
    run('cancel', () => api.cancelOnlineOrder(order.id, reason.trim()), t('onlineOrders.messages.cancelled'));

  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];

  const footer = canManage && (actions.canConfirm || actions.next.length || actions.canCancel) ? (
    <div className="flex w-full flex-wrap justify-end gap-2">
      {actions.canCancel ? (
        <button
          id="online-order-cancel"
          type="button"
          className="btn-ghost mr-auto text-rose-600"
          onClick={() => setPanel(panel === 'cancel' ? '' : 'cancel')}
          disabled={Boolean(busy)}
        >
          <X size={16} className="mr-1 inline" />
          {t('onlineOrders.actions.cancel')}
        </button>
      ) : null}
      {actions.next.map((status, index) => (
        <button
          key={status}
          id={`online-order-${status}`}
          type="button"
          className={index === 0 ? 'btn-primary' : 'btn-secondary'}
          onClick={() => moveTo(status)}
          disabled={Boolean(busy)}
        >
          {status === 'delivered' ? <Check size={16} className="mr-1 inline" /> : <Truck size={16} className="mr-1 inline" />}
          {busy === status ? t('common.loading') : t(`onlineOrders.actions.${NEXT_LABELS[status]}`)}
        </button>
      ))}
      {actions.canConfirm ? (
        <button id="online-order-confirm" type="button" className="btn-primary" onClick={confirm} disabled={Boolean(busy)}>
          <Check size={16} className="mr-1 inline" />
          {busy === 'confirm' ? t('common.loading') : t('onlineOrders.actions.confirm')}
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={busy ? () => {} : onClose}
      title={t('onlineOrders.order', { orderNo: order.orderNo })}
      size="xl"
      footer={footer}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <OrderStatusBadge status={order.status} />
          <span className="rounded-full bg-secondary-100 px-2.5 py-0.5 text-xs font-semibold text-secondary-700 dark:bg-slate-800 dark:text-secondary-300">
            {t(`onlineOrders.payment.${order.paymentStatus || 'unpaid'}`)}
            {order.paymentMethod === 'cod' ? ` · ${t('onlineOrders.payment.cod')}` : ''}
          </span>
          <span className="ml-auto text-xs text-secondary-500">
            {t('onlineOrders.placed')} {formatMaybeDateTime(order.placedAt)}
          </span>
        </div>

        {error ? <Notice title={error} tone="error" /> : null}
        {notice ? <Notice title={notice} tone="success" /> : null}

        {actions.canConfirm && canManage ? (
          <p className="rounded-xl bg-primary/5 px-3 py-2 text-xs text-secondary-600">{t('onlineOrders.actions.confirmHint')}</p>
        ) : null}

        {panel === 'cancel' ? (
          <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900 dark:bg-rose-950/20">
            <p className="text-sm font-semibold text-ink">{t('onlineOrders.actions.cancelTitle')}</p>
            <p className="text-xs text-secondary-600">{t('onlineOrders.actions.cancelHint')}</p>
            <textarea
              id="online-order-cancel-reason"
              className="input min-h-[72px] w-full"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={t('onlineOrders.actions.cancelReasonPlaceholder')}
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPanel('')} disabled={Boolean(busy)}>
                {t('onlineOrders.actions.keep')}
              </button>
              <button
                id="online-order-cancel-confirm"
                type="button"
                className="btn-primary bg-rose-600 hover:bg-rose-700"
                onClick={cancel}
                disabled={Boolean(busy)}
              >
                {busy === 'cancel' ? t('common.loading') : t('onlineOrders.actions.cancel')}
              </button>
            </div>
          </div>
        ) : null}

        {panel === 'delivered' ? (
          <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
            <p className="text-sm font-semibold text-ink">{t('onlineOrders.actions.deliveredTitle')}</p>
            {order.partyId ? (
              <div>
                <label className="label" htmlFor="online-order-cash">{t('onlineOrders.actions.cashCollected')}</label>
                <input
                  id="online-order-cash"
                  className="input mt-1 w-full sm:w-56"
                  type="number"
                  min="0"
                  step="0.01"
                  value={cash}
                  onChange={(event) => setCash(event.target.value)}
                />
                <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.actions.cashCollectedHint')}</p>
              </div>
            ) : (
              <p className="text-xs text-secondary-600">{t('onlineOrders.actions.noParty')}</p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setPanel('')} disabled={Boolean(busy)}>
                {t('common.cancel')}
              </button>
              <button id="online-order-delivered-save" type="button" className="btn-primary" onClick={deliver} disabled={Boolean(busy)}>
                {busy === 'delivered' ? t('common.loading') : t('onlineOrders.actions.saveDelivered')}
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-secondary-200/80 p-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary-400">{t('onlineOrders.customer')}</p>
            <p className="mt-1 font-semibold text-ink">{customer.name}</p>
            {customer.phone ? (
              <a className="mt-1 inline-flex items-center gap-1.5 text-sm text-primary" href={`tel:${customer.phone}`}>
                <Phone size={14} /> {customer.phone}
              </a>
            ) : null}
            {customer.email ? <p className="mt-1 text-sm text-secondary-600">{customer.email}</p> : null}
          </div>
          <div className="rounded-2xl border border-secondary-200/80 p-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary-400">{t('onlineOrders.delivery')}</p>
            <p className="mt-1 flex items-start gap-1.5 text-sm text-ink">
              <MapPin size={14} className="mt-0.5 shrink-0 text-secondary-400" />
              <span>{[customer.address, customer.city].filter(Boolean).join(', ') || '—'}</span>
            </p>
            {order.notes ? (
              <p className="mt-2 rounded-lg bg-mist px-2 py-1.5 text-xs text-secondary-600 dark:bg-slate-900">
                <span className="font-semibold">{t('onlineOrders.note')}:</span> {order.notes}
              </p>
            ) : null}
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-secondary-200/80 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="bg-mist text-left text-xs text-secondary-500 dark:bg-slate-900">
              <tr>
                <th className="px-3 py-2 font-semibold">{t('onlineOrders.items')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.qty')}</th>
                <th className="hidden px-3 py-2 text-right font-semibold sm:table-cell">{t('onlineOrders.rate')}</th>
                <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={`${item.productId}-${index}`} className="border-t border-secondary-100 dark:border-slate-800">
                  <td className="px-3 py-2">
                    <p className="font-medium text-ink">{item.name}</p>
                    {optionsLabel(item.variantOptions) ? (
                      <p className="text-xs text-secondary-500">{optionsLabel(item.variantOptions)}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right">{item.quantity}</td>
                  <td className="hidden px-3 py-2 text-right sm:table-cell">{money(item.unitPrice)}</td>
                  <td className="px-3 py-2 text-right font-medium">{money(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="space-y-1 border-t border-secondary-200/80 bg-mist/50 px-3 py-3 text-sm dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex justify-between"><dt className="text-secondary-500">{t('onlineOrders.subTotal')}</dt><dd>{money(order.subTotal)}</dd></div>
            {Number(order.taxTotal) ? (
              <div className="flex justify-between"><dt className="text-secondary-500">{t('onlineOrders.tax')}</dt><dd>{money(order.taxTotal)}</dd></div>
            ) : null}
            <div className="flex justify-between"><dt className="text-secondary-500">{t('onlineOrders.deliveryFee')}</dt><dd>{money(order.deliveryFee)}</dd></div>
            <div className="flex justify-between text-base font-semibold text-ink"><dt>{t('onlineOrders.grandTotal')}</dt><dd>{money(order.grandTotal)}</dd></div>
          </dl>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {order.sale ? (
            <div className="rounded-2xl border border-secondary-200/80 p-4 text-sm dark:border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-secondary-400">{t('onlineOrders.sale')}</p>
              <p className="mt-1 font-semibold text-ink">{order.sale.invoiceNo || '—'}</p>
              <p className="text-xs text-secondary-500">{t('onlineOrders.saleDue', { amount: money(order.sale.dueAmount) })}</p>
            </div>
          ) : null}
          <div className="rounded-2xl border border-secondary-200/80 p-4 text-sm dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary-400">{t('onlineOrders.history')}</p>
            <ol className="mt-2 space-y-1">
              {TIME_FIELDS.filter((field) => order[field]).map((field) => (
                <li key={field} className="flex justify-between gap-3">
                  <span className="text-secondary-600">{t(`onlineOrders.times.${field}`)}</span>
                  <span className="text-xs text-secondary-500">{formatMaybeDateTime(order[field])}</span>
                </li>
              ))}
            </ol>
            {order.cancelReason ? (
              <p className="mt-2 text-xs text-rose-600">{t('onlineOrders.cancelReason')}: {order.cancelReason}</p>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
