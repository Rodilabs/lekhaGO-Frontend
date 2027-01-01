import { useEffect, useState } from 'react';
import { CheckCircle2, HandCoins, Loader2, Printer } from 'lucide-react';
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
    <div className={`rounded-2xl border border-secondary-200/80 bg-secondary-50/70 px-4 py-3 transition-opacity dark:border-slate-700 dark:bg-slate-800/60 ${loading ? 'opacity-60' : ''}`} aria-busy={loading} aria-live="polite" data-testid="gl-quote">
      <p className="text-xs font-semibold text-secondary-500">
        {quote?.asOf ? <>{t('goldLoans.payment.owedOn')} <LoanDate date={quote.asOf} /></> : t('goldLoans.payment.quoteLoading')}
      </p>
      {quote ? (
        <div className="mt-1 divide-y divide-secondary-200/70 dark:divide-slate-700">
          <FigureRow label={t('goldLoans.payment.interestDue')} value={money(quote.interestDue)} />
          {toNumber(quote.capitalised) > 0 ? <FigureRow label={t('goldLoans.payment.renewedInterest')} value={money(quote.capitalised)} /> : null}
          <FigureRow label={t('goldLoans.payment.principal')} value={money(quote.principal)} />
          <FigureRow label={t('goldLoans.payment.totalOwed')} value={money(quote.totalDue)} strong />
        </div>
      ) : (
        <div className="mt-2 space-y-2" aria-hidden>
          <div className="h-3 w-2/3 animate-pulse rounded bg-secondary-200/70" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-secondary-200/70" />
        </div>
      )}
    </div>
  );
}

/** "This payment pays": the split, shown before and after saving. */
export function SplitBox({ split, testId, title }) {
  const { t } = useI18n();
  const money = useMoney();
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-500/30 dark:bg-emerald-500/10" data-testid={testId}>
      <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-200">{title || t('goldLoans.payment.split')}</p>
      <div className="mt-1 divide-y divide-emerald-100 dark:divide-emerald-500/20">
        <FigureRow label={t('goldLoans.payment.splitInterest')} value={money(split.interestPart)} />
        {toNumber(split.capitalisedPart) > 0 ? <FigureRow label={t('goldLoans.payment.splitRenewed')} value={money(split.capitalisedPart)} /> : null}
        <FigureRow label={t('goldLoans.payment.splitPrincipal')} value={money(split.principalPart)} />
      </div>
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
      <button type="button" className="btn-secondary min-h-[44px] gap-2" onClick={printReceipt}>
        <Printer size={16} aria-hidden />
        {t('goldLoans.payment.printReceipt')}
      </button>
      <button type="button" className="btn-primary min-h-[44px]" onClick={close}>{t('goldLoans.form.close')}</button>
    </div>
  ) : (
    <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
      <button type="button" className="btn-secondary min-h-[44px]" onClick={close} disabled={saving}>{t('goldLoans.form.cancel')}</button>
      <button type="submit" form="gold-loan-payment-form" className="btn-primary min-h-[44px] gap-2" disabled={saving}>
        {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <HandCoins size={16} aria-hidden />}
        {saving ? t('goldLoans.form.saving') : t('goldLoans.payment.submit')}
      </button>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={close} title={`${t('goldLoans.payment.title')} · ${loan?.loanNo || ''}`} size="md" footer={footer}>
      {result ? (
        <div className="space-y-4">
          <div className="flex flex-col items-center rounded-2xl bg-emerald-50 px-4 py-6 text-center text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 size={36} aria-hidden />
            <p className="mt-2 font-semibold">{t('goldLoans.payment.received')}</p>
            <p className="font-serif text-3xl font-semibold tabular-nums">{money(result.split?.amount)}</p>
          </div>
          <SplitBox split={result.split || {}} testId="gl-payment-split" />
          <div className="divide-y divide-secondary-100 rounded-2xl border border-secondary-200/80 px-4 py-1 dark:divide-slate-800 dark:border-slate-700">
            <FigureRow label={t('goldLoans.payment.newPrincipal')} value={money(principalLeft(result.loan?.figures))} strong />
            <FigureRow label={t('goldLoans.payment.stillOwed')} value={money(result.loan?.figures?.totalDue)} />
          </div>
          <div className="hidden">
            <PaymentReceipt ref={receiptRef} loan={result.loan} payment={result.payment} split={result.split} />
          </div>
        </div>
      ) : (
        <form id="gold-loan-payment-form" className="space-y-5" onSubmit={submit} noValidate>
          {error ? <Notice tone="error" title={error} /> : null}

          <QuoteFigures quote={quote} loading={loading} error={quoteError} />

          <div>
            <label className="text-sm font-semibold text-ink" htmlFor="gl-pay-amount">{t('goldLoans.payment.howMuch')}</label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base font-semibold text-secondary-400">Rs</span>
              <input
                id="gl-pay-amount"
                className="input !py-3.5 !pl-12 !text-xl font-semibold tabular-nums"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="0"
                value={form.amount}
                onChange={(event) => update({ amount: event.target.value })}
                disabled={saving}
                autoFocus
              />
            </div>
            {quote ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`min-h-[52px] rounded-xl border px-3 py-2 text-left transition ${form.interestOnly && toNumber(form.amount) === toNumber(quote.interestDue) ? 'border-primary bg-primary/5' : 'border-secondary-200 hover:border-primary/50 hover:bg-primary/5'}`}
                  onClick={() => update({ amount: String(quote.interestDue), interestOnly: true })}
                  disabled={!(toNumber(quote.interestDue) > 0) || saving}
                >
                  <span className="block text-xs text-secondary-500">{t('goldLoans.payment.quickInterest')}</span>
                  <span className="block text-sm font-semibold tabular-nums text-ink">{money(quote.interestDue)}</span>
                </button>
                <button
                  type="button"
                  className={`min-h-[52px] rounded-xl border px-3 py-2 text-left transition ${!form.interestOnly && toNumber(form.amount) === toNumber(quote.totalDue) ? 'border-primary bg-primary/5' : 'border-secondary-200 hover:border-primary/50 hover:bg-primary/5'}`}
                  onClick={() => update({ amount: String(quote.totalDue), interestOnly: false })}
                  disabled={saving}
                >
                  <span className="block text-xs text-secondary-500">{t('goldLoans.payment.quickAll')}</span>
                  <span className="block text-sm font-semibold tabular-nums text-ink">{money(quote.totalDue)}</span>
                </button>
              </div>
            ) : null}
            <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl px-1 py-1 text-sm text-ink">
              <input type="checkbox" className="mt-0.5 h-5 w-5 rounded border-secondary-300 text-primary focus:ring-primary" checked={form.interestOnly} onChange={(event) => update({ interestOnly: event.target.checked })} disabled={saving} />
              <span>
                <span className="block font-medium">{t('goldLoans.payment.interestOnlyLabel')}</span>
                <span className="block text-xs text-secondary-500">{t('goldLoans.payment.interestOnlyHint')}</span>
              </span>
            </label>
          </div>

          {split ? <SplitBox split={split} testId="gl-split-preview" /> : null}

          <PaymentMethodFields
            value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
            onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="gl-pay-date">{t('goldLoans.form.date')}</label>
              <FlexibleDateInput id="gl-pay-date" value={form.date} onChange={(event) => update({ date: event.target.value || shopTodayISO() })} disabled={saving} />
            </div>
            <div>
              <label className="label" htmlFor="gl-pay-note">
                {t('goldLoans.form.note')} <span className="font-normal text-secondary-400">({t('goldLoans.form.optional')})</span>
              </label>
              <input id="gl-pay-note" className="input" maxLength={500} value={form.note} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
            </div>
          </div>
        </form>
      )}
    </Dialog>
  );
}
