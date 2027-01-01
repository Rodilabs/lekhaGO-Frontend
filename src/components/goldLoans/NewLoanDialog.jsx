import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Gem, Loader2, Printer, Settings2 } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import PaymentMethodFields from '@/components/form/PaymentMethodFields.jsx';
import FlexibleDateInput from '@/components/form/FlexibleDateInput.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMoney } from '@/lib/money/formatting';
import { buildPaymentPayload, requiresBankSelection } from '@/lib/money/payments';
import { shopTodayISO } from '@/lib/dates/shopDay';
import useDraftKey from '@/hooks/useDraftKey';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import { itemRowValue, loanToValuePercent, toNumber } from '@/lib/goldLoans/format';
import ClientPicker from './ClientPicker';
import ItemsEditor, { draftProblem, draftToPayload, emptyItem } from './ItemsEditor';
import KycCard from './KycCard';
import { PledgeReceipt, useLoanPrint } from './LoanPrints';
import { AmountInput, OptionalLabel, SavedPanel, SectionTitle } from './LoanBits';
import { useGoldLoansModule } from './useGoldLoansModule';

const TERM_FIELDS = ['interestRate', 'ratePeriod', 'countingUnit', 'minimumDays', 'termMonths'];
const NUMERIC_TERMS = new Set(['interestRate', 'minimumDays', 'termMonths']);

function emptyForm(presetParty) {
  return {
    client: presetParty ? { mode: 'existing', party: presetParty } : { mode: 'existing', party: null },
    amount: '',
    startDate: shopTodayISO(),
    paymentMethod: 'cash',
    bankId: '',
    note: '',
    existingLoan: false,
    loanNo: '',
    interestPaidThrough: '',
    dueDate: '',
    terms: {},
    items: [emptyItem()],
  };
}

function termsFromSettings(settings) {
  if (!settings) return {};
  return Object.fromEntries(TERM_FIELDS.map((field) => [field, settings[field] === undefined || settings[field] === null ? '' : String(settings[field])]));
}

/**
 * Give a new gold loan: client, money given, the pledged pieces and the
 * interest rules (copied from the shop settings unless changed here).
 * POST /api/gold-loans with an Idempotency-Key kept for every try of this form.
 */
export default function NewLoanDialog({ isOpen, onClose, onCreated, presetParty = null }) {
  const { t } = useI18n();
  const { handleError } = useGoldLoansModule();
  const money = (value) => formatMoney(t, value);
  const saveOnce = useDraftKey();
  const [runOnce, saving] = useSubmitOnce();
  const [form, setForm] = useState(() => emptyForm(presetParty));
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [kyc, setKyc] = useState(null);
  const [pledgeRef, printPledge] = useLoanPrint();

  useEffect(() => {
    if (!isOpen) return undefined;
    setForm(emptyForm(presetParty));
    setError('');
    setResult(null);
    setKyc(null);
    let active = true;
    api.getGoldLoanSettings()
      .then((loaded) => {
        if (!active) return;
        setSettings(loaded);
        setForm((current) => ({ ...current, terms: termsFromSettings(loaded) }));
      })
      .catch((err) => {
        if (active) handleError(err);
      });
    return () => {
      active = false;
    };
    // presetParty is read once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const pickedPartyId = form.client.mode === 'existing' ? form.client.party?.id : null;
  const resultPartyId = result?.loan?.party?.id || result?.loan?.partyId || null;
  const kycPartyId = result ? resultPartyId : pickedPartyId;

  // The client's ID record, shown once a client is picked (or made by the save).
  useEffect(() => {
    if (!isOpen || !kycPartyId) {
      setKyc(null);
      return undefined;
    }
    let active = true;
    api.getGoldLoanClient(kycPartyId, { force: true })
      .then((client) => {
        if (active) setKyc(client?.kyc || null);
      })
      .catch((err) => {
        if (active) handleError(err);
      });
    return () => {
      active = false;
    };
  }, [handleError, isOpen, kycPartyId]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const updateTerms = (patch) => setForm((current) => ({ ...current, terms: { ...current.terms, ...patch } }));

  const totalValue = useMemo(
    () => form.items.reduce((sum, item) => sum + itemRowValue(item), 0),
    [form.items],
  );
  const ltv = loanToValuePercent(form.amount, totalValue);
  const ltvLimit = toNumber(settings?.ltvWarnPercent);
  const today = shopTodayISO();

  const buildBody = () => {
    const client = form.client;
    const body = {};
    if (client.mode === 'existing') body.partyId = client.party.id;
    else {
      body.party = {
        name: client.name.trim(),
        ...(client.phone?.trim() ? { phone: client.phone.trim() } : {}),
        ...(client.address?.trim() ? { address: client.address.trim() } : {}),
      };
    }
    body.amount = toNumber(form.amount);
    if (form.startDate) body.startDate = form.startDate;
    if (form.existingLoan) {
      body.existingLoan = true;
      body.loanNo = form.loanNo.trim();
      if (form.interestPaidThrough) body.interestPaidThrough = form.interestPaidThrough;
    } else {
      Object.assign(body, buildPaymentPayload({ paymentMethod: form.paymentMethod, bankId: form.bankId }));
      if (form.loanNo.trim()) body.loanNo = form.loanNo.trim();
    }
    // Only the rules changed for this loan; the rest come from the settings.
    const base = termsFromSettings(settings);
    TERM_FIELDS.forEach((field) => {
      const value = form.terms[field];
      if (value === undefined || value === '' || value === base[field]) return;
      body[field] = NUMERIC_TERMS.has(field) ? Number(value) : value;
    });
    if (form.dueDate) body.dueDate = form.dueDate;
    if (form.note.trim()) body.note = form.note.trim();
    body.items = form.items.map(draftToPayload);
    return body;
  };

  const validate = () => {
    const client = form.client;
    if (client.mode === 'existing' ? !client.party?.id : !client.name?.trim()) return t('goldLoans.newLoan.clientRequired');
    if (!(toNumber(form.amount) > 0)) return t('goldLoans.form.amountRequired');
    if (form.startDate && form.startDate > today) return t('goldLoans.form.futureDate');
    if (form.existingLoan && !form.loanNo.trim()) return t('goldLoans.newLoan.oldLoanNo');
    if (!form.existingLoan && requiresBankSelection(form, form.amount)) return t('goldLoans.form.bankRequired');
    if (!form.items.length) return t('goldLoans.newLoan.itemsRequired');
    for (const item of form.items) {
      const problem = draftProblem(item, t);
      if (problem) return problem;
    }
    return '';
  };

  const submit = (event) => {
    event.preventDefault();
    runOnce(async () => {
      const problem = validate();
      if (problem) {
        setError(problem);
        return;
      }
      setError('');
      try {
        const body = buildBody();
        const created = await saveOnce((idempotencyKey) => api.createGoldLoan(body, { idempotencyKey }));
        const { warnings = [], ...loan } = created || {};
        setResult({ loan, warnings: Array.isArray(warnings) ? warnings : [] });
        onCreated?.(loan);
      } catch (err) {
        const text = handleError(err);
        if (text) setError(text);
      }
    });
  };

  const close = () => {
    if (saving) return;
    onClose?.(result?.loan || null);
  };

  const ltvAbove = ltv !== null && ltvLimit > 0 && ltv > ltvLimit;
  const ltvBar = ltv === null ? 0 : Math.min(ltv, 100);

  const footer = result ? (
    <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
      <button type="button" className="btn-secondary min-h-[44px] gap-2" onClick={printPledge}>
        <Printer size={16} aria-hidden />
        {t('goldLoans.detail.printPledge')}
      </button>
      <button type="button" className="btn-primary min-h-[44px]" onClick={close}>{t('goldLoans.newLoan.openLoan')}</button>
    </div>
  ) : (
    <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:justify-end">
      <button type="button" className="btn-secondary min-h-[44px]" onClick={close} disabled={saving}>{t('goldLoans.form.cancel')}</button>
      <button type="submit" form="gold-loan-new-form" className="btn-primary min-h-[44px] gap-2" disabled={saving}>
        {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Gem size={16} aria-hidden />}
        {saving ? t('goldLoans.form.saving') : t('goldLoans.newLoan.submit')}
      </button>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={close} title={t('goldLoans.newLoan.title')} size="xl" footer={footer} closeOnOverlayClick={false}>
      {result ? (
        <div className="space-y-4">
          <SavedPanel
            icon={CheckCircle2}
            title={t('goldLoans.newLoan.saved', { loanNo: result.loan.loanNo })}
            amount={money(result.loan.principalAmount)}
          />
          <p className="text-center text-sm text-secondary-600">{result.loan.party?.name}</p>
          {result.warnings.map((warning) => (
            <Notice key={warning.code || warning.message} tone="warn" title={warning.message} />
          ))}
          {resultPartyId ? <KycCard partyId={resultPartyId} kyc={kyc} onSaved={setKyc} /> : null}
          <div className="hidden">
            <PledgeReceipt ref={pledgeRef} loan={result.loan} kyc={kyc} />
          </div>
        </div>
      ) : (
        <form id="gold-loan-new-form" className="space-y-6" onSubmit={submit} noValidate>
          {error ? <Notice tone="error" title={error} /> : null}

          <div className={`rounded-2xl border px-4 py-3 ${form.existingLoan ? 'border-amber-300 bg-amber-50/70 dark:border-amber-500/40 dark:bg-amber-500/10' : 'border-secondary-200/80 dark:border-slate-700'}`}>
            <Switch
              id="gl-paper-register"
              checked={form.existingLoan}
              onChange={(existingLoan) => update({ existingLoan })}
              label={t('goldLoans.newLoan.paperRegister')}
              hint={t('goldLoans.newLoan.paperRegisterHint')}
              disabled={saving}
            />
          </div>

          <section className="space-y-3">
            <SectionTitle step={1} title={t('goldLoans.newLoan.stepClient')} />
            <ClientPicker value={form.client} onChange={(client) => update({ client })} disabled={saving} />
            {pickedPartyId ? <KycCard partyId={pickedPartyId} kyc={kyc} onSaved={setKyc} compactView /> : null}
          </section>

          <section className="space-y-3">
            <SectionTitle step={2} title={t('goldLoans.newLoan.stepGold')} hint={t('goldLoans.newLoan.stepGoldHint')} />
            <ItemsEditor items={form.items} onChange={(items) => update({ items })} disabled={saving} />
          </section>

          <section className="space-y-4">
            <SectionTitle step={3} title={t('goldLoans.newLoan.stepMoney')} />
            <AmountInput
              id="gl-amount"
              label={t('goldLoans.newLoan.amount')}
              value={form.amount}
              onChange={(amount) => update({ amount })}
              disabled={saving}
            />
            <div
              className={`rounded-2xl border px-4 py-3 text-sm ${ltvAbove ? 'border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10' : 'border-secondary-200/80 bg-secondary-50/70 dark:border-slate-700 dark:bg-slate-800/60'}`}
              data-testid="gl-ltv"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-secondary-600">{t('goldLoans.newLoan.goldValue')}</span>
                <span className="font-semibold tabular-nums text-ink">{money(totalValue)}</span>
              </div>
              {ltv === null ? (
                <p className="mt-1 text-xs text-secondary-500">{t('goldLoans.newLoan.noValue')}</p>
              ) : (
                <>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-secondary-200/80 dark:bg-slate-700" aria-hidden>
                    <div className={`h-full rounded-full transition-all ${ltvAbove ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${ltvBar}%` }} />
                  </div>
                  <p className={`mt-2 text-sm font-semibold ${ltvAbove ? 'text-amber-800 dark:text-amber-200' : 'text-ink'}`}>
                    {t('goldLoans.newLoan.ltv')}: {t('goldLoans.newLoan.ltvValue', { percent: ltv, value: money(totalValue) })}
                  </p>
                  {ltvLimit > 0 ? (
                    <p className={`text-xs ${ltvAbove ? 'font-semibold text-amber-800 dark:text-amber-200' : 'text-secondary-500'}`}>
                      {ltvAbove ? t('goldLoans.newLoan.ltvAbove', { limit: ltvLimit }) : t('goldLoans.newLoan.ltvOk', { limit: ltvLimit })}
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="gl-start-date">{t('goldLoans.newLoan.startDate')}</label>
                <FlexibleDateInput id="gl-start-date" value={form.startDate} onChange={(event) => update({ startDate: event.target.value || today })} disabled={saving} />
              </div>
              {form.existingLoan ? (
                <div>
                  <label className="label" htmlFor="gl-loan-no">{t('goldLoans.newLoan.oldLoanNo')}</label>
                  <input id="gl-loan-no" className="input font-mono" maxLength={60} value={form.loanNo} onChange={(event) => update({ loanNo: event.target.value })} disabled={saving} />
                </div>
              ) : null}
              {form.existingLoan ? (
                <div className="sm:col-span-2">
                  <OptionalLabel htmlFor="gl-paid-through">{t('goldLoans.newLoan.interestPaidUpTo')}</OptionalLabel>
                  <FlexibleDateInput id="gl-paid-through" value={form.interestPaidThrough} onChange={(event) => update({ interestPaidThrough: event.target.value })} disabled={saving} />
                  <p className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.newLoan.interestPaidThroughHint')}</p>
                </div>
              ) : null}
            </div>

            {!form.existingLoan ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">{t('goldLoans.newLoan.paidFrom')}</p>
                <PaymentMethodFields
                  value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
                  onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
                />
              </div>
            ) : null}
          </section>

          <details className="group rounded-2xl border border-secondary-200/80 dark:border-slate-700">
            <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <Settings2 size={18} className="shrink-0 text-secondary-500" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{t('goldLoans.newLoan.moreOptions')}</span>
                <span className="block text-xs text-secondary-500">{t('goldLoans.newLoan.moreOptionsHint')}</span>
              </span>
              <ChevronDown size={18} className="shrink-0 text-secondary-400 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-4 border-t border-secondary-100 px-4 py-4 dark:border-slate-800">
              {!form.existingLoan ? (
                <div>
                  <OptionalLabel htmlFor="gl-loan-no">{t('goldLoans.newLoan.loanNo')}</OptionalLabel>
                  <input id="gl-loan-no" className="input font-mono" maxLength={60} value={form.loanNo} onChange={(event) => update({ loanNo: event.target.value })} disabled={saving} />
                  <p className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.newLoan.loanNoAuto')}</p>
                </div>
              ) : null}
              <div>
                <p className="text-sm font-semibold text-ink">{t('goldLoans.newLoan.terms')}</p>
                <p className="text-xs text-secondary-500">{t('goldLoans.newLoan.termsHint')}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor="gl-rate">{t('goldLoans.newLoan.interestRate')}</label>
                  <input id="gl-rate" className="input" type="number" min="0" step="any" inputMode="decimal" value={form.terms.interestRate ?? ''} onChange={(event) => updateTerms({ interestRate: event.target.value })} disabled={saving} />
                </div>
                <div>
                  <label className="label" htmlFor="gl-rate-period">{t('goldLoans.newLoan.ratePeriod')}</label>
                  <select id="gl-rate-period" className="input" value={form.terms.ratePeriod ?? ''} onChange={(event) => updateTerms({ ratePeriod: event.target.value })} disabled={saving}>
                    <option value="month">{t('goldLoans.newLoan.perMonth')}</option>
                    <option value="year">{t('goldLoans.newLoan.perYear')}</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="gl-counting">{t('goldLoans.newLoan.countingUnit')}</label>
                  <select id="gl-counting" className="input" value={form.terms.countingUnit ?? ''} onChange={(event) => updateTerms({ countingUnit: event.target.value })} disabled={saving}>
                    <option value="day">{t('goldLoans.newLoan.countDay')}</option>
                    <option value="month">{t('goldLoans.newLoan.countMonth')}</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="gl-min-days">{t('goldLoans.newLoan.minimumDays')}</label>
                  <input id="gl-min-days" className="input" type="number" min="0" step="1" inputMode="numeric" value={form.terms.minimumDays ?? ''} onChange={(event) => updateTerms({ minimumDays: event.target.value })} disabled={saving} />
                </div>
                <div>
                  <label className="label" htmlFor="gl-term">{t('goldLoans.newLoan.termMonths')}</label>
                  <input id="gl-term" className="input" type="number" min="0" step="1" inputMode="numeric" value={form.terms.termMonths ?? ''} onChange={(event) => updateTerms({ termMonths: event.target.value })} disabled={saving} />
                </div>
                <div>
                  <OptionalLabel htmlFor="gl-due-date">{t('goldLoans.newLoan.dueDateLabel')}</OptionalLabel>
                  <FlexibleDateInput id="gl-due-date" value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} disabled={saving} />
                  <p className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.newLoan.dueDateAuto')}</p>
                </div>
              </div>
              <div>
                <OptionalLabel htmlFor="gl-note">{t('goldLoans.form.note')}</OptionalLabel>
                <input id="gl-note" className="input" maxLength={2000} value={form.note} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
              </div>
            </div>
          </details>
        </form>
      )}
    </Dialog>
  );
}
