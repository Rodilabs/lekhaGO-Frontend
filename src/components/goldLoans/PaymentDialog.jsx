import { useEffect, useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import PaymentMethodFields from '@/components/form/PaymentMethodFields.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { buildPaymentPayload, requiresBankSelection } from '@/lib/money/payments';
import { shopTodayISO } from '@/lib/dates/shopDay';
import useDraftKey from '@/hooks/useDraftKey';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import { principalLeft, toNumber } from '@/lib/goldLoans/format';
import { FigureRow, LoanDate, useMoney } from './LoanBits';
import { PaymentReceipt, useLoanPrint } from './LoanPrints';
import useLoanQuote, { previewSplit } from './useLoanQuote';
import { useGoldLoansModule } from './useGoldLoansModule';

function emptyForm() {
  return { date: shopTodayISO(), amount: '', paymentMethod: 'cash', bankId: '', note: '', interestOnly: false };
}

/** What a loan owes on the chosen day, line by line. */
export function QuoteFigures({ quote, loading, error }) {
  const { t } = useI18n();
  const money = useMoney();
  if (error) return <Notice tone="error" title={error} />;
  return (
    <div className={`rounded-xl bg-secondary-50 px-3 py-2 dark:bg-slate-800/60 ${loading ? 'opacity-60' : ''}`} aria-busy={loading} data-testid="gl-quote">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-secondary-500">
        {quote?.asOf ? <>{t('goldLoans.payment.owedOn')} <LoanDate date={quote.asOf} /></> : t('goldLoans.payment.quoteLoading')}
      </p>
      {quote ? (
        <>
          <FigureRow label={t('goldLoans.payment.interestDue')} value={money(quote.interestDue)} />
          {toNumber(quote.capitalised) > 0 ? <FigureRow label={t('goldLoans.payment.renewedInterest')} value={money(quote.capitalised)} /> : null}
          <FigureRow label={t('goldLoans.payment.principal')} value={money(quote.principal)} />
          <div className="border-t border-secondary-200 dark:border-slate-700">
            <FigureRow label={t('goldLoans.payment.totalOwed')} value={money(quote.totalDue)} strong />
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * Take a payment on a loan. While the date changes, the amount owed that day
 * is asked from the server; the split shown is interest first, then renewed
 * interest, then principal. POST /api/gold-loans/:id/payments.
 */
export default function PaymentDialog({ isOpen, loan, onClose, onSaved }) {
  const { t } = useI18n();
  const money = useMoney();
  const { handleError } = useGoldLoansModule();
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [receiptRef, printReceipt] = useLoanPrint();
  const { quote, loading, error: quoteError } = useLoanQuote({
    loanId: loan?.id,
    date: form.date,
    enabled: isOpen && !result,
    onError: handleError,
  });

  useEffect(() => {
    if (!isOpen) return;
    setForm(emptyForm());
    setError('');
    setResult(null);
  }, [isOpen, loan?.id]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const split = previewSplit(quote, form.amount, form.interestOnly);

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      const amount = toNumber(form.amount);
      if (!(amount > 0)) {
        setError(t('goldLoans.form.amountRequired'));
        return;
      }
      if (requiresBankSelection(form, amount)) {
        setError(t('goldLoans.form.bankRequired'));
        return;
      }
      setError('');
      try {
        const body = {
          amount,
          date: form.date,
          ...buildPaymentPayload({ paymentMethod: form.paymentMethod, bankId: form.bankId }),
          interestOnly: form.interestOnly,
          ...(form.note.trim() ? { note: form.note.trim() } : {}),
        };
        const response = await saveOnce((idempotencyKey) => api.payGoldLoan(loan.id, body, { idempotencyKey }));
        setResult(response);
        onSaved?.(response?.loan);
      } catch (err) {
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
      <button type="button" className="btn-secondary" onClick={printReceipt}>
        <Printer size={16} />
        {t('goldLoans.payment.printReceipt')}
      </button>
      <button type="button" className="btn-primary" onClick={close}>{t('goldLoans.form.close')}</button>
    </div>
  ) : (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={close} disabled={saving}>{t('goldLoans.form.cancel')}</button>
      <button type="submit" form="gold-loan-payment-form" className="btn-primary" disabled={saving}>
        {saving ? t('goldLoans.form.saving') : t('goldLoans.form.save')}
      </button>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={close} title={`${t('goldLoans.payment.title')} · ${loan?.loanNo || ''}`} size="md" footer={footer}>
      {result ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 size={22} />
            <div>
              <p className="font-semibold">{t('goldLoans.payment.received')}</p>
              <p className="text-sm tabular-nums">{money(result.split?.amount)}</p>
            </div>
          </div>
          <div className="rounded-xl border border-secondary-200 px-3 py-2 dark:border-slate-700" data-testid="gl-payment-split">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-secondary-500">{t('goldLoans.payment.split')}</p>
            <FigureRow label={t('goldLoans.payment.splitInterest')} value={money(result.split?.interestPart)} />
            {toNumber(result.split?.capitalisedPart) > 0 ? <FigureRow label={t('goldLoans.payment.splitRenewed')} value={money(result.split.capitalisedPart)} /> : null}
            <FigureRow label={t('goldLoans.payment.splitPrincipal')} value={money(result.split?.principalPart)} />
            <div className="border-t border-secondary-200 dark:border-slate-700">
              <FigureRow label={t('goldLoans.payment.newPrincipal')} value={money(principalLeft(result.loan?.figures))} strong />
              <FigureRow label={t('goldLoans.payment.stillOwed')} value={money(result.loan?.figures?.totalDue)} />
            </div>
          </div>
          <div className="hidden">
            <PaymentReceipt ref={receiptRef} loan={result.loan} payment={result.payment} split={result.split} />
          </div>
        </div>
      ) : (
        <form id="gold-loan-payment-form" className="space-y-4" onSubmit={submit} noValidate>
          {error ? <Notice tone="error" title={error} /> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="gl-pay-date">{t('goldLoans.form.date')}</label>
              <FlexibleDateInput id="gl-pay-date" value={form.date} onChange={(event) => update({ date: event.target.value || shopTodayISO() })} disabled={saving} />
            </div>
            <div>
              <label className="label" htmlFor="gl-pay-amount">{t('goldLoans.form.amount')}</label>
              <input id="gl-pay-amount" className="input" type="number" min="0" step="any" inputMode="decimal" value={form.amount} onChange={(event) => update({ amount: event.target.value })} disabled={saving} autoFocus />
              {quote ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="rounded-full border border-secondary-200 px-3 py-1 text-xs font-semibold text-ink-light hover:bg-mist" onClick={() => update({ amount: String(quote.interestDue), interestOnly: true })} disabled={!(toNumber(quote.interestDue) > 0)}>
                    {t('goldLoans.payment.payInterest')}
                  </button>
                  <button type="button" className="rounded-full border border-secondary-200 px-3 py-1 text-xs font-semibold text-ink-light hover:bg-mist" onClick={() => update({ amount: String(quote.totalDue), interestOnly: false })}>
                    {t('goldLoans.payment.payAll')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" className="rounded" checked={form.interestOnly} onChange={(event) => update({ interestOnly: event.target.checked })} disabled={saving} />
            {t('goldLoans.payment.interestOnly')}
          </label>

          <QuoteFigures quote={quote} loading={loading} error={quoteError} />

          {split ? (
            <div className="rounded-xl border border-secondary-200 px-3 py-2 dark:border-slate-700" data-testid="gl-split-preview">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-secondary-500">{t('goldLoans.payment.split')}</p>
              <FigureRow label={t('goldLoans.payment.splitInterest')} value={money(split.interestPart)} />
              {split.capitalisedPart > 0 ? <FigureRow label={t('goldLoans.payment.splitRenewed')} value={money(split.capitalisedPart)} /> : null}
              <FigureRow label={t('goldLoans.payment.splitPrincipal')} value={money(split.principalPart)} />
            </div>
          ) : null}

          <PaymentMethodFields
            value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
            onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
          />
          <div>
            <label className="label" htmlFor="gl-pay-note">{t('goldLoans.form.note')}</label>
            <input id="gl-pay-note" className="input" maxLength={500} value={form.note} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
          </div>
        </form>
      )}
    </Dialog>
  );
}
