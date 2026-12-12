import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, MapPin, Phone, X } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import OrderStatusBadge, { PaymentChip } from '@/components/onlineOrders/OrderStatusBadge.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMaybeDateTime } from '@/lib/dates/datetime';
import { formatMoney } from '@/lib/money/formatting';
import {
  codDue,
  nextStatusesFor,
  paymentToReview,
  serialLines,
  serialsComplete,
  shippingLine,
  statusChangeBody,
  statusNeedsNote,
} from '@/lib/onlineStore/access.js';

const ACTION_STYLES = {
  CONFIRMED: 'btn-primary',
  PROCESSING: 'btn-secondary',
  SHIPPED: 'btn-primary',
  DELIVERED: 'btn-primary',
  CANCELLED: 'btn-ghost text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30',
  RETURNED: 'btn-ghost text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30',
};

function errorText(err, fallback) {
  return err?.payload?.message || err?.message || fallback;
}

function Section({ title, children, aside = null }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-secondary-500">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * One website order. Staff move it along (confirm → pack → ship → deliver),
 * pick serial numbers when confirming, choose where cash on delivery went,
 * check QR payment screenshots, and keep a private note.
 */
export default function OnlineOrderDialog({ isOpen, orderNumber, onClose, onChanged, canManage = false }) {
  const { t } = useI18n();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [panel, setPanel] = useState(''); // '' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED' | 'RETURNED' | 'reject'
  const [reason, setReason] = useState('');
  const [picks, setPicks] = useState({});
  const [serialOptions, setSerialOptions] = useState({});
  const [banks, setBanks] = useState([]);
  const [bankId, setBankId] = useState('');
  const [staffNote, setStaffNote] = useState('');

  const money = (value) => formatMoney(t, value);

  const load = useCallback(async () => {
    if (!orderNumber) return null;
    setLoading(true);
    try {
      const result = await api.getOnlineOrder(orderNumber);
      setOrder(result?.order || null);
      setStaffNote(result?.order?.staffNote || '');
      return result?.order || null;
    } catch (err) {
      setError(errorText(err, t('onlineOrders.messages.loadFailed')));
      return null;
    } finally {
      setLoading(false);
    }
  }, [orderNumber, t]);

  useEffect(() => {
    if (!isOpen) return;
    setOrder(null);
    setError('');
    setNotice('');
    setPanel('');
    setReason('');
    setPicks({});
    setSerialOptions({});
    setBankId('');
    load();
  }, [isOpen, load]);

  const closePanel = () => {
    setPanel('');
    setReason('');
    setError('');
  };

  const openPanel = async (next) => {
    setError('');
    setNotice('');
    setReason('');
    setPanel(next);
    if (next === 'CONFIRMED') {
      const lines = serialLines(order);
      const entries = await Promise.all(lines.map(async (item) => {
        try {
          const result = await api.getProductSerials(item.productId, { status: 'in_stock' });
          return [item.id, Array.isArray(result?.items) ? result.items : []];
        } catch {
          return [item.id, []];
        }
      }));
      setSerialOptions(Object.fromEntries(entries));
    }
    if (next === 'DELIVERED' && !banks.length) {
      try {
        const result = await api.listBanks();
        setBanks(Array.isArray(result?.items) ? result.items : []);
      } catch {
        setBanks([]);
      }
    }
  };

  const changeStatus = async (status) => {
    if (statusNeedsNote(status) && !reason.trim()) {
      setError(t('onlineOrders.actions.reasonNeeded'));
      return;
    }
    if (status === 'CONFIRMED' && !serialsComplete(order, picks)) {
      setError(t('onlineOrders.serials.needed'));
      return;
    }
    setBusy(status);
    setError('');
    setNotice('');
    try {
      const result = await api.changeOnlineOrderStatus(
        order.orderNumber,
        statusChangeBody(order, status, { note: reason, picks, bankId }),
      );
      if (result?.order) {
        setOrder(result.order);
        setStaffNote(result.order.staffNote || '');
      }
      const warnings = Array.isArray(result?.stockWarnings) ? result.stockWarnings : [];
      const names = warnings
        .map((warning) => warning?.ingredientName || warning?.name || warning?.menuItemName)
        .filter(Boolean);
      setNotice([
        status === 'CONFIRMED' ? t('onlineOrders.messages.confirmed') : t('onlineOrders.messages.updated'),
        warnings.length ? t('onlineOrders.messages.stockWarning', { items: names.join(', ') || warnings.length }) : '',
      ].filter(Boolean).join(' '));
      setPanel('');
      setReason('');
      setPicks({});
      onChanged?.();
    } catch (err) {
      if (err?.status === 409 && err?.payload?.code === 'BAD_STATUS_CHANGE') {
        await load();
        setPanel('');
        setNotice(t('onlineOrders.messages.reloaded'));
        onChanged?.();
      } else {
        setError(errorText(err, t('onlineOrders.messages.loadFailed')));
      }
    } finally {
      setBusy('');
    }
  };

  const startAction = (status) => {
    if (status === 'CONFIRMED' && serialLines(order).length) return openPanel('CONFIRMED');
    if (status === 'DELIVERED' && codDue(order) > 0) return openPanel('DELIVERED');
    if (statusNeedsNote(status)) return openPanel(status);
    return changeStatus(status);
  };

  const reviewPayment = async (action) => {
    if (action === 'reject' && !reason.trim()) {
      setError(t('onlineOrders.paymentReview.rejectNeeded'));
      return;
    }
    setBusy(action);
    setError('');
    setNotice('');
    try {
      await api.reviewOnlineOrderPayment(order.orderNumber, action, action === 'reject' ? reason.trim() : '');
      await load();
      setNotice(action === 'approve' ? t('onlineOrders.messages.approved') : t('onlineOrders.messages.rejected'));
      setPanel('');
      setReason('');
      onChanged?.();
    } catch (err) {
      setError(errorText(err, t('onlineOrders.messages.loadFailed')));
    } finally {
      setBusy('');
    }
  };

  const saveNote = async () => {
    setBusy('note');
    setError('');
    setNotice('');
    try {
      await api.updateOnlineOrderNote(order.orderNumber, staffNote.trim());
      setOrder((current) => ({ ...current, staffNote: staffNote.trim() }));
      setNotice(t('onlineOrders.order.noteSaved'));
    } catch (err) {
      setError(errorText(err, t('onlineOrders.messages.loadFailed')));
    } finally {
      setBusy('');
    }
  };

  const togglePick = (item, serialId) => {
    setPicks((current) => {
      const list = current[item.id] || [];
      if (list.includes(serialId)) return { ...current, [item.id]: list.filter((id) => id !== serialId) };
      if (list.length >= Number(item.quantity || 0)) return current;
      return { ...current, [item.id]: [...list, serialId] };
    });
  };

  const title = order ? t('onlineOrders.order.title', { orderNumber: order.orderNumber }) : t('onlineOrders.title');
  const customer = order?.customer || {};
  const shipping = order?.shipping || {};
  const due = codDue(order);
  const toReview = paymentToReview(order);
  const actions = canManage && order ? nextStatusesFor(order) : [];
  const forwardActions = actions.filter((status) => !statusNeedsNote(status));
  const backActions = actions.filter((status) => statusNeedsNote(status));
  const pickedElsewhere = (item) => new Set(
    Object.entries(picks).filter(([itemId]) => itemId !== item.id).flatMap(([, ids]) => ids),
  );

  let footer = null;
  if (order && canManage && panel === '' && actions.length) {
    footer = (
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {backActions.map((status) => (
            <button key={status} id={`online-order-${status.toLowerCase()}`} type="button" className={ACTION_STYLES[status]} onClick={() => startAction(status)} disabled={Boolean(busy)}>
              {t(`onlineOrders.actions.${status}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {forwardActions.map((status) => (
            <button key={status} id={`online-order-${status.toLowerCase()}`} type="button" className={`${ACTION_STYLES[status]} gap-2`} onClick={() => startAction(status)} disabled={Boolean(busy)}>
              {busy === status ? '…' : null}
              {t(`onlineOrders.actions.${status}`)}
            </button>
          ))}
        </div>
      </div>
    );
  } else if (order && panel && panel !== 'reject') {
    const ready = panel === 'CONFIRMED' ? serialsComplete(order, picks) : !statusNeedsNote(panel) || Boolean(reason.trim());
    footer = (
      <div className="flex w-full flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={closePanel} disabled={Boolean(busy)}>
          {statusNeedsNote(panel) ? t('onlineOrders.actions.keep') : t('onlineOrders.actions.back')}
        </button>
        <button
          id="online-order-panel-submit"
          type="button"
          className={statusNeedsNote(panel) ? 'btn-primary !bg-rose-600 hover:!bg-rose-700' : 'btn-primary'}
          onClick={() => changeStatus(panel)}
          disabled={Boolean(busy) || !ready}
        >
          {busy === panel ? '…' : t(`onlineOrders.actions.${panel}`)}
        </button>
      </div>
    );
  }

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={title} size="full" footer={footer}>
      {!order ? (
        <div className="py-10 text-center text-sm text-secondary-500">
          {loading ? t('common.loading') : (error || t('onlineOrders.messages.loadFailed'))}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={order.status} />
            <PaymentChip method={order.paymentMethod} status={order.paymentStatus} />
            <span className="text-xs text-secondary-500">
              {t('onlineOrders.order.placed', { date: formatMaybeDateTime(order.createdAt, 'D MMM YYYY, HH:mm') })}
            </span>
          </div>

          {error ? <Notice title={error} tone="error" /> : null}
          {notice ? <Notice title={notice} tone="success" /> : null}
          {!canManage ? <Notice title={t('onlineOrders.order.readOnly')} tone="info" /> : null}

          {panel === 'CONFIRMED' ? (
            <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary-50/30 p-4 dark:bg-primary-950/10">
              <div>
                <p className="font-semibold text-ink">{t('onlineOrders.serials.title')}</p>
                <p className="text-xs text-secondary-500">{t('onlineOrders.actions.confirmHint')}</p>
              </div>
              {serialLines(order).map((item) => {
                const chosen = picks[item.id] || [];
                const taken = pickedElsewhere(item);
                const options = (serialOptions[item.id] || []).filter((serial) => !taken.has(serial.id));
                return (
                  <div key={item.id} className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium text-ink">
                        {t('onlineOrders.serials.hint', { count: item.quantity, name: item.variantTitle ? `${item.productName} (${item.variantTitle})` : item.productName })}
                      </span>
                      <span className={`text-xs font-semibold ${chosen.length === Number(item.quantity) ? 'text-emerald-600' : 'text-secondary-500'}`}>
                        {t('onlineOrders.serials.picked', { count: chosen.length, total: item.quantity })}
                      </span>
                    </div>
                    {options.length ? (
                      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                        {options.map((serial) => {
                          const on = chosen.includes(serial.id);
                          return (
                            <button
                              key={serial.id}
                              type="button"
                              onClick={() => togglePick(item, serial.id)}
                              aria-pressed={on}
                              className={`rounded-lg border px-2.5 py-1 font-mono text-xs transition ${
                                on
                                  ? 'border-primary bg-primary text-white'
                                  : 'border-secondary-200 bg-white text-ink hover:border-primary/60 dark:border-slate-700 dark:bg-slate-900'
                              }`}
                            >
                              {serial.serialNo || serial.chassisNo}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-rose-600">{t('onlineOrders.serials.none')}</p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {panel === 'DELIVERED' ? (
            <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary-50/30 p-4 dark:bg-primary-950/10">
              <p className="font-semibold text-ink">{t('onlineOrders.actions.deliverTitle')}</p>
              <p className="text-sm text-secondary-600">{t('onlineOrders.actions.codHint', { amount: money(due) })}</p>
              <div>
                <label className="label" htmlFor="online-order-bank">{t('onlineOrders.actions.moneyWentTo')}</label>
                <select id="online-order-bank" className="input mt-1" value={bankId} onChange={(event) => setBankId(event.target.value)}>
                  <option value="">{t('onlineOrders.actions.cashInHand')}</option>
                  {banks.map((bank) => (
                    <option key={bank.id} value={bank.id}>{bank.name || bank.bankName || bank.accountName}</option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          {statusNeedsNote(panel) ? (
            <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900 dark:bg-rose-950/20">
              <p className="font-semibold text-ink">
                {panel === 'CANCELLED' ? t('onlineOrders.actions.cancelTitle') : t('onlineOrders.actions.returnTitle')}
              </p>
              {order.sale ? <p className="text-sm text-secondary-600">{t('onlineOrders.actions.undoHint')}</p> : null}
              <div>
                <label className="label" htmlFor="online-order-reason">{t('onlineOrders.actions.reason')}</label>
                <textarea
                  id="online-order-reason"
                  className="input mt-1 min-h-[72px]"
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={t('onlineOrders.actions.reasonPlaceholder')}
                />
              </div>
            </div>
          ) : null}

          {toReview ? (
            <div id="online-order-payment-review" className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/70 p-4 dark:border-amber-800 dark:bg-amber-950/20">
              <div>
                <p className="font-semibold text-ink">{t('onlineOrders.paymentReview.title')}</p>
                <p className="text-xs text-secondary-600">
                  {t('onlineOrders.paymentReview.hint')}
                  {Number(toReview.receiptsNeeded) > 1 ? ` ${t('onlineOrders.paymentReview.needsTwo')}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {toReview.receiptUrls.map((url, index) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="group block">
                    <img
                      src={url}
                      alt={t('onlineOrders.paymentReview.screenshot', { number: index + 1 })}
                      className="h-40 w-auto rounded-xl border border-secondary-200 object-contain transition group-hover:border-primary dark:border-slate-700"
                    />
                    <span className="mt-1 block text-xs text-secondary-500">{t('onlineOrders.paymentReview.screenshot', { number: index + 1 })}</span>
                  </a>
                ))}
              </div>
              <p className="text-sm font-semibold text-ink">{money(toReview.amount)}</p>
              {canManage && panel === 'reject' ? (
                <div className="space-y-2">
                  <label className="label" htmlFor="online-order-reject-note">{t('onlineOrders.paymentReview.rejectNote')}</label>
                  <textarea
                    id="online-order-reject-note"
                    className="input min-h-[64px]"
                    maxLength={500}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder={t('onlineOrders.paymentReview.rejectPlaceholder')}
                  />
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className="btn-secondary" onClick={closePanel} disabled={Boolean(busy)}>{t('onlineOrders.actions.back')}</button>
                    <button id="online-order-reject-submit" type="button" className="btn-primary !bg-rose-600 hover:!bg-rose-700" onClick={() => reviewPayment('reject')} disabled={Boolean(busy) || !reason.trim()}>
                      {busy === 'reject' ? '…' : t('onlineOrders.paymentReview.reject')}
                    </button>
                  </div>
                </div>
              ) : canManage && !panel ? (
                <div className="flex flex-wrap gap-2">
                  <button id="online-order-approve-payment" type="button" className="btn-primary gap-2" onClick={() => reviewPayment('approve')} disabled={Boolean(busy)}>
                    <Check size={16} />
                    {busy === 'approve' ? '…' : t('onlineOrders.paymentReview.approve')}
                  </button>
                  <button id="online-order-reject-payment" type="button" className="btn-secondary gap-2" onClick={() => { setReason(''); setError(''); setPanel('reject'); }} disabled={Boolean(busy)}>
                    <X size={16} />
                    {t('onlineOrders.paymentReview.reject')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-5 md:grid-cols-2">
            <Section
              title={t('onlineOrders.order.customer')}
              aside={customer.partyId ? (
                <Link to={`/app/ledger?partyId=${customer.partyId}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {t('onlineOrders.order.openParty')}
                  <ExternalLink size={12} />
                </Link>
              ) : null}
            >
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-ink">{customer.name}</p>
                {customer.phone ? (
                  <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1.5 text-secondary-600 hover:text-primary">
                    <Phone size={14} />
                    {customer.phone}
                  </a>
                ) : null}
                {customer.email ? <p className="text-secondary-600">{customer.email}</p> : null}
              </div>
            </Section>
            <Section title={t('onlineOrders.order.delivery')}>
              <div className="space-y-1 text-sm text-secondary-600">
                {shipping.name && shipping.name !== customer.name ? <p className="font-medium text-ink">{shipping.name}</p> : null}
                {shipping.phone && shipping.phone !== customer.phone ? <p>{shipping.phone}</p> : null}
                <p className="flex items-start gap-1.5">
                  <MapPin size={14} className="mt-0.5 shrink-0" />
                  <span>{shippingLine(shipping) || '—'}</span>
                </p>
                {shipping.landmark ? <p>{t('onlineOrders.order.landmark', { text: shipping.landmark })}</p> : null}
              </div>
            </Section>
          </div>

          {order.customerNote ? (
            <Section title={t('onlineOrders.order.customerNote')}>
              <p className="whitespace-pre-line rounded-xl bg-mist p-3 text-sm text-ink dark:bg-slate-900">{order.customerNote}</p>
            </Section>
          ) : null}

          <Section title={t('onlineOrders.order.items')}>
            <div className="overflow-x-auto rounded-xl border border-secondary-100 dark:border-slate-800">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="bg-mist/70 text-left text-xs text-secondary-500 dark:bg-slate-900">
                  <tr>
                    <th className="px-3 py-2 font-semibold">{t('onlineOrders.order.items')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.order.qty')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.order.rate')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('onlineOrders.order.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary-100 dark:divide-slate-800">
                  {(order.items || []).map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-3">
                          {item.imageUrl ? (
                            <img src={item.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg border border-secondary-100 object-cover dark:border-slate-800" />
                          ) : null}
                          <div className="min-w-0">
                            <p className="font-medium text-ink">{item.productName}</p>
                            <p className="text-xs text-secondary-500">
                              {[item.variantTitle, item.sku, item.trackSerial ? t('onlineOrders.order.serialTracked') : ''].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">{item.quantity}</td>
                      <td className="px-3 py-2 text-right">{money(item.unitPrice)}</td>
                      <td className="px-3 py-2 text-right font-medium text-ink">{money(item.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="ml-auto max-w-xs space-y-1 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-secondary-500">{t('onlineOrders.order.subTotal')}</dt><dd>{money(order.subTotal)}</dd></div>
              {Number(order.shippingFee) ? (
                <div className="flex justify-between gap-4"><dt className="text-secondary-500">{t('onlineOrders.order.shippingFee')}</dt><dd>{money(order.shippingFee)}</dd></div>
              ) : null}
              {Number(order.discountTotal) ? (
                <div className="flex justify-between gap-4"><dt className="text-secondary-500">{t('onlineOrders.order.discount')}</dt><dd>-{money(order.discountTotal)}</dd></div>
              ) : null}
              <div className="flex justify-between gap-4 border-t border-secondary-100 pt-1 font-semibold text-ink dark:border-slate-800"><dt>{t('onlineOrders.order.grandTotal')}</dt><dd>{money(order.grandTotal)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-secondary-500">{t('onlineOrders.order.amountPaid')}</dt><dd>{money(order.amountPaid)}</dd></div>
              {due > 0 ? (
                <div className="flex justify-between gap-4 font-semibold text-amber-700 dark:text-amber-300"><dt>{t('onlineOrders.order.toCollect')}</dt><dd>{money(due)}</dd></div>
              ) : null}
            </dl>
          </Section>

          {order.sale ? (
            <Section title={t('onlineOrders.order.sale')}>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary-100 px-3 py-2 text-sm dark:border-slate-800">
                <span className="text-ink">
                  {order.sale.invoiceNo ? t('onlineOrders.order.invoice', { invoiceNo: order.sale.invoiceNo }) : t('onlineOrders.order.noInvoiceNo')}
                  <span className="ml-2 text-secondary-500">{money(order.sale.grandTotal)}</span>
                </span>
                <Link to={`/app/invoice/sales/${order.sale.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                  {t('onlineOrders.order.openSale')}
                  <ExternalLink size={12} />
                </Link>
              </div>
            </Section>
          ) : null}

          {(order.payments || []).length ? (
            <Section title={t('onlineOrders.order.payments')}>
              <ul className="space-y-1.5 text-sm">
                {order.payments.map((payment) => (
                  <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary-100 px-3 py-2 dark:border-slate-800">
                    <span className="flex flex-wrap items-center gap-2">
                      <PaymentChip method={payment.provider} status={payment.status} />
                      {payment.reference ? <span className="text-xs text-secondary-500">{t('onlineOrders.order.reference', { reference: payment.reference })}</span> : null}
                      {payment.status === 'FAILED' && payment.reviewNote ? (
                        <span className="text-xs text-rose-600">{t('onlineOrders.paymentReview.rejected', { note: payment.reviewNote })}</span>
                      ) : null}
                    </span>
                    <span className="font-medium text-ink">{money(payment.amount)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <Section title={t('onlineOrders.order.staffNote')}>
            <textarea
              id="online-order-staff-note"
              className="input min-h-[64px]"
              maxLength={2000}
              value={staffNote}
              onChange={(event) => setStaffNote(event.target.value)}
              disabled={!canManage}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-secondary-500">{t('onlineOrders.order.staffNoteHint')}</p>
              {canManage ? (
                <button
                  id="online-order-save-note"
                  type="button"
                  className="btn-secondary"
                  onClick={saveNote}
                  disabled={Boolean(busy) || staffNote.trim() === (order.staffNote || '')}
                >
                  {busy === 'note' ? '…' : t('onlineOrders.order.saveNote')}
                </button>
              ) : null}
            </div>
          </Section>

          {(order.events || []).length ? (
            <Section title={t('onlineOrders.order.history')}>
              <ol className="space-y-2 border-l border-secondary-200 pl-4 text-sm dark:border-slate-700">
                {order.events.map((event, index) => (
                  <li key={`${event.at}-${index}`} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" />
                    <p className="text-ink">
                      {event.from ? `${t(`onlineOrders.statuses.${event.from}`)} → ` : ''}
                      <span className="font-semibold">{t(`onlineOrders.statuses.${event.to}`)}</span>
                    </p>
                    <p className="text-xs text-secondary-500">
                      {[
                        formatMaybeDateTime(event.at, 'D MMM, HH:mm'),
                        event.staff?.name || (event.actor ? t(`onlineOrders.order.actors.${event.actor}`) : ''),
                      ].filter(Boolean).join(' · ')}
                    </p>
                    {event.note ? <p className="mt-0.5 text-xs text-secondary-600">{event.note}</p> : null}
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
