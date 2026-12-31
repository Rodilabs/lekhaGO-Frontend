import { useEffect, useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import PaymentMethodFields from '@/components/form/PaymentMethodFields.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import { api } from '@/lib/api';
import dayjs from '@/lib/dates/datetime';
import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';
import { buildPaymentPayload, requiresBankSelection } from '@/lib/money/payments';
import { shopTodayISO } from '@/lib/dates/shopDay';
import useDraftKey from '@/hooks/useDraftKey';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import { toNumber } from '@/lib/goldLoans/format';
import { FigureRow, LoanDate, useMoney } from './LoanBits';
import { ReleaseReceipt, useLoanPrint } from './LoanPrints';
import { QuoteFigures } from './PaymentDialog';
import useLoanQuote from './useLoanQuote';
import { useGoldLoansModule } from './useGoldLoansModule';

function DialogButtons({ formId, saving, disabled = false, onCancel, submitLabel }) {
  const { t } = useI18n();
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>{t('goldLoans.form.cancel')}</button>
      <button type="submit" form={formId} className="btn-primary" disabled={saving || disabled}>
        {saving ? t('goldLoans.form.saving') : (submitLabel || t('goldLoans.form.save'))}
      </button>
    </div>
  );
}

function DateField({ id, value, onChange, disabled }) {
  const { t } = useI18n();
  return (
    <div>
      <label className="label" htmlFor={id}>{t('goldLoans.form.date')}</label>
      <FlexibleDateInput id={id} value={value} onChange={(event) => onChange(event.target.value || shopTodayISO())} disabled={disabled} />
    </div>
  );
}

/** Same day as the server: start + months, kept to the month's last day. */
export function addMonthsISO(iso, months) {
  const start = dayjs(iso);
  if (!start.isValid() || !(Number(months) > 0)) return '';
  return start.add(Number(months), 'month').format('YYYY-MM-DD');
}

// ------------------------------------------------------------------ top up --

/** More money given on the same gold. POST /api/gold-loans/:id/top-ups. */
export function TopUpDialog({ isOpen, loan, onClose, onSaved }) {
  const { t } = useI18n();
  const { handleError } = useGoldLoansModule();
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setForm({ date: shopTodayISO(), amount: '', paymentMethod: 'cash', bankId: '', note: '' });
    setError('');
    setWarnings(null);
  }, [isOpen, loan?.id]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      const amount = toNumber(form.amount);
      if (!(amount > 0)) return setError(t('goldLoans.form.amountRequired'));
      if (requiresBankSelection(form, amount)) return setError(t('goldLoans.form.bankRequired'));
      setError('');
      try {
        const body = {
          amount,
          date: form.date,
          ...buildPaymentPayload({ paymentMethod: form.paymentMethod, bankId: form.bankId }),
          ...(form.note.trim() ? { note: form.note.trim() } : {}),
        };
        const response = await saveOnce((idempotencyKey) => api.topUpGoldLoan(loan.id, body, { idempotencyKey }));
        onSaved?.(response?.loan);
        const list = Array.isArray(response?.warnings) ? response.warnings : [];
        if (list.length) setWarnings(list);
        else onClose?.();
      } catch (err) {
        const text = handleError(err);
        if (text) setError(text);
      }
      return undefined;
    });
  };

  const close = () => {
    if (!saving) onClose?.();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={`${t('goldLoans.topUp.title')} · ${loan?.loanNo || ''}`}
      size="md"
      footer={warnings ? (
        <div className="flex justify-end"><button type="button" className="btn-primary" onClick={close}>{t('goldLoans.form.close')}</button></div>
      ) : <DialogButtons formId="gold-loan-topup-form" saving={saving} onCancel={close} />}
    >
      {warnings ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 size={22} />
            <p className="font-semibold">{t('goldLoans.topUp.saved')}</p>
          </div>
          {warnings.map((warning) => <Notice key={warning.code || warning.message} tone="warn" title={warning.message} />)}
        </div>
      ) : (
        <form id="gold-loan-topup-form" className="space-y-4" onSubmit={submit} noValidate>
          <p className="text-sm text-secondary-600">{t('goldLoans.topUp.hint')}</p>
          {error ? <Notice tone="error" title={error} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <DateField id="gl-topup-date" value={form.date} onChange={(date) => update({ date })} disabled={saving} />
            <div>
              <label className="label" htmlFor="gl-topup-amount">{t('goldLoans.form.amount')}</label>
              <input id="gl-topup-amount" className="input" type="number" min="0" step="any" inputMode="decimal" value={form.amount || ''} onChange={(event) => update({ amount: event.target.value })} disabled={saving} autoFocus />
            </div>
          </div>
          <PaymentMethodFields
            value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
            onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
          />
          <div>
            <label className="label" htmlFor="gl-topup-note">{t('goldLoans.form.note')}</label>
            <input id="gl-topup-note" className="input" maxLength={500} value={form.note || ''} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
          </div>
        </form>
      )}
    </Dialog>
  );
}

// ------------------------------------------------------------------- renew --

/** Unpaid interest added to the principal and a new term started. */
export function RenewDialog({ isOpen, loan, onClose, onSaved }) {
  const { t } = useI18n();
  const money = useMoney();
  const { date: dateText } = useReportFormat();
  const { handleError } = useGoldLoansModule();
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [form, setForm] = useState({});
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const { quote, loading, error: quoteError } = useLoanQuote({ loanId: loan?.id, date: form.date, enabled: isOpen, onError: handleError });

  useEffect(() => {
    if (!isOpen) return;
    setForm({ date: shopTodayISO(), termMonths: String(loan?.termMonths || 12), note: '' });
    setConfirming(false);
    setError('');
  }, [isOpen, loan?.id, loan?.termMonths]);

  const update = (patch) => {
    setConfirming(false);
    setForm((current) => ({ ...current, ...patch }));
  };
  // Renewing adds the exact interest, without the shop's rounding.
  const interestToAdd = quote ? toNumber(quote.exactInterestDue ?? quote.interestDue) : 0;
  const newDueDate = addMonthsISO(form.date, form.termMonths);

  const submit = (event) => {
    event.preventDefault();
    if (!confirming) {
      if (!(Number(form.termMonths) >= 1)) return setError(t('goldLoans.renew.termMonths'));
      setError('');
      setConfirming(true);
      return undefined;
    }
    runOnce(async () => {
      try {
        const body = {
          date: form.date,
          termMonths: Number(form.termMonths),
          ...(form.note.trim() ? { note: form.note.trim() } : {}),
        };
        const response = await saveOnce((idempotencyKey) => api.renewGoldLoan(loan.id, body, { idempotencyKey }));
        onSaved?.(response?.loan, t('goldLoans.renew.saved', { amount: money(response?.interestAdded) }));
        onClose?.();
      } catch (err) {
        setConfirming(false);
        const text = handleError(err);
        if (text) setError(text);
      }
    });
    return undefined;
  };

  const close = () => {
    if (!saving) onClose?.();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={confirming ? t('goldLoans.renew.confirmTitle') : `${t('goldLoans.renew.title')} · ${loan?.loanNo || ''}`}
      size="md"
      footer={<DialogButtons formId="gold-loan-renew-form" saving={saving} onCancel={confirming ? () => setConfirming(false) : close} submitLabel={t('goldLoans.renew.submit')} />}
    >
      <form id="gold-loan-renew-form" className="space-y-4" onSubmit={submit} noValidate>
        {error ? <Notice tone="error" title={error} /> : null}
        {confirming ? (
          <Notice
            tone="warn"
            title={newDueDate
              ? t('goldLoans.renew.confirm', { amount: money(interestToAdd), date: dateText(newDueDate) })
              : t('goldLoans.renew.confirmNoDue', { amount: money(interestToAdd) })}
          />
        ) : (
          <>
            <p className="text-sm text-secondary-600">{t('goldLoans.renew.hint')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <DateField id="gl-renew-date" value={form.date} onChange={(date) => update({ date })} disabled={saving} />
              <div>
                <label className="label" htmlFor="gl-renew-term">{t('goldLoans.renew.termMonths')}</label>
                <input id="gl-renew-term" className="input" type="number" min="1" max="600" step="1" value={form.termMonths || ''} onChange={(event) => update({ termMonths: event.target.value })} disabled={saving} />
                {newDueDate ? (
                  <p className="mt-1 text-[11px] text-secondary-500">{t('goldLoans.detail.dueDate')}: <LoanDate date={newDueDate} /></p>
                ) : null}
              </div>
            </div>
            <QuoteFigures quote={quote} loading={loading} error={quoteError} />
            <div>
              <label className="label" htmlFor="gl-renew-note">{t('goldLoans.form.note')}</label>
              <input id="gl-renew-note" className="input" maxLength={500} value={form.note || ''} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------------- close --

/**
 * Close the loan and hand the gold back. Takes exactly what the server says
 * is owed that day, less any interest let go. POST /api/gold-loans/:id/close.
 */
export function CloseLoanDialog({ isOpen, loan, kyc, onClose, onSaved }) {
  const { t } = useI18n();
  const money = useMoney();
  const { handleError } = useGoldLoansModule();
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [releaseRef, printRelease] = useLoanPrint();
  const { quote, loading, error: quoteError, refresh } = useLoanQuote({
    loanId: loan?.id,
    date: form.date,
    enabled: isOpen && !result,
    onError: handleError,
  });

  useEffect(() => {
    if (!isOpen) return;
    setForm({ date: shopTodayISO(), waive: '', paymentMethod: 'cash', bankId: '', note: '' });
    setError('');
    setResult(null);
  }, [isOpen, loan?.id]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const interestDue = toNumber(quote?.interestDue);
  const waive = toNumber(form.waive);
  const take = quote ? Math.max(Math.round((toNumber(quote.totalDue) - waive) * 100) / 100, 0) : 0;

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      if (!quote || loading) return;
      if (waive < 0 || waive > interestDue + 0.0001) {
        setError(t('goldLoans.close.waiveTooHigh'));
        return;
      }
      if (requiresBankSelection(form, take)) {
        setError(t('goldLoans.form.bankRequired'));
        return;
      }
      setError('');
      try {
        const body = {
          date: form.date,
          amount: take,
          waive,
          ...buildPaymentPayload({ paymentMethod: form.paymentMethod, bankId: form.bankId }),
          ...(form.note.trim() ? { note: form.note.trim() } : {}),
        };
        const response = await saveOnce((idempotencyKey) => api.closeGoldLoan(loan.id, body, { idempotencyKey }));
        setResult({ ...response, date: form.date });
        onSaved?.(response?.loan);
      } catch (err) {
        if (err?.status === 400 && err?.payload?.errorCode === 'CLOSE_AMOUNT_MISMATCH') {
          refresh();
          setError(t('goldLoans.close.mismatch', { amount: money(err.payload.required) }));
          return;
        }
        const text = handleError(err);
        if (text) setError(text);
      }
    });
  };

  const close = () => {
    if (!saving) onClose?.();
  };

  const footer = result ? (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={printRelease}>
        <Printer size={16} />
        {t('goldLoans.detail.printRelease')}
      </button>
      <button type="button" className="btn-primary" onClick={close}>{t('goldLoans.form.close')}</button>
    </div>
  ) : <DialogButtons formId="gold-loan-close-form" saving={saving} disabled={loading || !quote} onCancel={close} submitLabel={t('goldLoans.close.submit')} />;

  return (
    <Dialog isOpen={isOpen} onClose={close} title={`${t('goldLoans.close.title')} · ${loan?.loanNo || ''}`} size="md" footer={footer}>
      {result ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 size={22} />
            <div>
              <p className="font-semibold">{t('goldLoans.close.saved')}</p>
              <p className="text-sm tabular-nums">{money(result.paid)}</p>
            </div>
          </div>
          <div className="hidden">
            <ReleaseReceipt ref={releaseRef} loan={result.loan} kyc={kyc} closing={{ date: result.date, paid: result.paid, waived: result.waived }} />
          </div>
        </div>
      ) : (
        <form id="gold-loan-close-form" className="space-y-4" onSubmit={submit} noValidate>
          {error ? <Notice tone="error" title={error} /> : null}
          <DateField id="gl-close-date" value={form.date} onChange={(date) => update({ date })} disabled={saving} />
          <QuoteFigures quote={quote} loading={loading} error={quoteError} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="gl-close-waive">{t('goldLoans.close.waive')}</label>
              <input id="gl-close-waive" className="input" type="number" min="0" max={interestDue || undefined} step="any" inputMode="decimal" value={form.waive || ''} onChange={(event) => update({ waive: event.target.value })} disabled={saving || !(interestDue > 0)} />
              <p className="mt-1 text-[11px] text-secondary-500">{t('goldLoans.close.waiveHint', { amount: money(interestDue) })}</p>
            </div>
            <div className="rounded-xl bg-primary/5 px-3 py-2">
              <FigureRow label={t('goldLoans.close.take')} value={quote ? money(take) : '—'} strong />
            </div>
          </div>
          {take > 0 ? (
            <PaymentMethodFields
              value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
              onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
            />
          ) : null}
          <div>
            <label className="label" htmlFor="gl-close-note">{t('goldLoans.form.note')}</label>
            <input id="gl-close-note" className="input" maxLength={500} value={form.note || ''} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
          </div>
        </form>
      )}
    </Dialog>
  );
}

// -------------------------------------------------------------------- void --

/** Void the newest entry with a reason. POST /api/gold-loans/:id/transactions/:txId/void. */
export function VoidEntryDialog({ isOpen, loan, entry, onlyEntry = false, onClose, onSaved }) {
  const { t } = useI18n();
  const money = useMoney();
  const { date: dateText } = useReportFormat();
  const { handleError } = useGoldLoansModule();
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setReason('');
    setError('');
  }, [isOpen, entry?.id]);

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      const text = reason.trim();
      if (!text) {
        setError(t('goldLoans.voidDialog.reasonRequired'));
        return;
      }
      setError('');
      try {
        const response = await saveOnce((idempotencyKey) => api.voidGoldLoanEntry(loan.id, entry.id, { reason: text }, { idempotencyKey }));
        onSaved?.(response?.loan);
        onClose?.();
      } catch (err) {
        const message = handleError(err);
        if (message) setError(message);
      }
    });
  };

  const close = () => {
    if (!saving) onClose?.();
  };

  const amount = entry?.kind === 'renew' ? entry?.capitalisedPart : entry?.kind === 'waive' ? entry?.interestPart : entry?.amount;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={t('goldLoans.voidDialog.title')}
      size="sm"
      footer={<DialogButtons formId="gold-loan-void-form" saving={saving} onCancel={close} submitLabel={t('goldLoans.voidDialog.submit')} />}
    >
      <form id="gold-loan-void-form" className="space-y-3" onSubmit={submit} noValidate>
        {entry ? (
          <p className="text-sm text-secondary-600">
            {t('goldLoans.voidDialog.body', {
              kind: t(`goldLoans.history.kinds.${entry.kind}`),
              amount: money(amount),
              date: dateText(entry.txDate),
            })}
          </p>
        ) : null}
        {onlyEntry ? <Notice tone="warn" title={t('goldLoans.voidDialog.onlyEntry')} /> : null}
        {error ? <Notice tone="error" title={error} /> : null}
        <div>
          <label className="label" htmlFor="gl-void-reason">{t('goldLoans.voidDialog.reason')}</label>
          <textarea id="gl-void-reason" className="input min-h-[80px]" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={saving} autoFocus />
        </div>
      </form>
    </Dialog>
  );
}
