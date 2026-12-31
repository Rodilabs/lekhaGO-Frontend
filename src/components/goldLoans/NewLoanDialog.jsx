import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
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

  const footer = result ? (
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={printPledge}>
        <Printer size={16} />
        {t('goldLoans.detail.printPledge')}
      </button>
      <button type="button" className="btn-primary" onClick={close}>{t('goldLoans.newLoan.openLoan')}</button>
    </div>
  ) : (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={close} disabled={saving}>{t('goldLoans.form.cancel')}</button>
      <button type="submit" form="gold-loan-new-form" className="btn-primary" disabled={saving}>
        {saving ? t('goldLoans.form.saving') : t('goldLoans.form.save')}
      </button>
    </div>
  );

  return (
    <Dialog isOpen={isOpen} onClose={close} title={t('goldLoans.newLoan.title')} size="xl" footer={footer} closeOnOverlayClick={false}>
      {result ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 size={22} />
            <div>
              <p className="font-semibold">{t('goldLoans.newLoan.saved', { loanNo: result.loan.loanNo })}</p>
              <p className="text-sm tabular-nums">{result.loan.party?.name} · {money(result.loan.principalAmount)}</p>
            </div>
          </div>
          {result.warnings.map((warning) => (
            <Notice key={warning.code || warning.message} tone="warn" title={warning.message} />
          ))}
          {resultPartyId ? <KycCard partyId={resultPartyId} kyc={kyc} onSaved={setKyc} /> : null}
          <div className="hidden">
            <PledgeReceipt ref={pledgeRef} loan={result.loan} kyc={kyc} />
          </div>
        </div>
      ) : (
        <form id="gold-loan-new-form" className="space-y-5" onSubmit={submit} noValidate>
          {error ? <Notice tone="error" title={error} /> : null}

          <section className="space-y-2">
            <p className="label">{t('goldLoans.newLoan.client')}</p>
            <ClientPicker value={form.client} onChange={(client) => update({ client })} disabled={saving} />
            {pickedPartyId ? <KycCard partyId={pickedPartyId} kyc={kyc} onSaved={setKyc} compactView /> : null}
          </section>

          <section className="space-y-3">
            <Switch
              id="gl-paper-register"
              checked={form.existingLoan}
              onChange={(existingLoan) => update({ existingLoan })}
              label={t('goldLoans.newLoan.paperRegister')}
              hint={t('goldLoans.newLoan.paperRegisterHint')}
              disabled={saving}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="gl-amount">{t('goldLoans.newLoan.amount')}</label>
                <input id="gl-amount" className="input" type="number" min="0" step="any" inputMode="decimal" value={form.amount} onChange={(event) => update({ amount: event.target.value })} disabled={saving} />
              </div>
              <div>
                <label className="label" htmlFor="gl-start-date">{t('goldLoans.newLoan.startDate')}</label>
                <FlexibleDateInput id="gl-start-date" value={form.startDate} onChange={(event) => update({ startDate: event.target.value || today })} disabled={saving} />
              </div>
              <div>
                <label className="label" htmlFor="gl-loan-no">{form.existingLoan ? t('goldLoans.newLoan.oldLoanNo') : t('goldLoans.newLoan.loanNo')}</label>
                <input id="gl-loan-no" className="input font-mono" maxLength={60} placeholder={form.existingLoan ? '' : t('goldLoans.newLoan.loanNoAuto')} value={form.loanNo} onChange={(event) => update({ loanNo: event.target.value })} disabled={saving} />
              </div>
              {form.existingLoan ? (
                <div>
                  <label className="label" htmlFor="gl-paid-through">{t('goldLoans.newLoan.interestPaidThrough')}</label>
                  <input id="gl-paid-through" className="input" type="date" min={form.startDate} max={today} value={form.interestPaidThrough} onChange={(event) => update({ interestPaidThrough: event.target.value })} disabled={saving} />
                  <p className="mt-1 text-[11px] text-secondary-500">{t('goldLoans.newLoan.interestPaidThroughHint')}</p>
                </div>
              ) : null}
            </div>
            {!form.existingLoan ? (
              <PaymentMethodFields
                value={{ paymentMethod: form.paymentMethod, bankId: form.bankId }}
                onChange={(next) => update({ paymentMethod: next.paymentMethod, bankId: next.bankId || '' })}
              />
            ) : null}
          </section>

          <section className="space-y-2">
            <p className="label">{t('goldLoans.items.title')}</p>
            <ItemsEditor items={form.items} onChange={(items) => update({ items })} disabled={saving} />
            <div className="rounded-xl bg-secondary-50 px-3 py-2.5 text-sm dark:bg-slate-800/60" data-testid="gl-ltv">
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary-600">{t('goldLoans.newLoan.ltv')}</span>
                <span className="font-semibold tabular-nums text-ink">
                  {ltv === null ? '—' : t('goldLoans.newLoan.ltvValue', { percent: ltv, value: money(totalValue) })}
                </span>
              </div>
              {ltv === null ? (
                <p className="mt-1 text-xs text-secondary-500">{t('goldLoans.newLoan.noValue')}</p>
              ) : ltvLimit > 0 && ltv > ltvLimit ? (
                <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">{t('goldLoans.newLoan.ltvAbove', { limit: ltvLimit })}</p>
              ) : null}
            </div>
          </section>

          <details className="rounded-2xl border border-secondary-200/70 px-3 py-2 dark:border-slate-800/60">
            <summary className="cursor-pointer text-sm font-semibold text-ink">
              {t('goldLoans.newLoan.terms')}
              <span className="ml-2 text-xs font-normal text-secondary-500">{t('goldLoans.newLoan.termsHint')}</span>
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="gl-rate">{t('goldLoans.newLoan.interestRate')}</label>
                <input id="gl-rate" className="input" type="number" min="0" step="any" value={form.terms.interestRate ?? ''} onChange={(event) => updateTerms({ interestRate: event.target.value })} disabled={saving} />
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
                <input id="gl-min-days" className="input" type="number" min="0" step="1" value={form.terms.minimumDays ?? ''} onChange={(event) => updateTerms({ minimumDays: event.target.value })} disabled={saving} />
              </div>
              <div>
                <label className="label" htmlFor="gl-term">{t('goldLoans.newLoan.termMonths')}</label>
                <input id="gl-term" className="input" type="number" min="0" step="1" value={form.terms.termMonths ?? ''} onChange={(event) => updateTerms({ termMonths: event.target.value })} disabled={saving} />
              </div>
              <div>
                <label className="label" htmlFor="gl-due-date">{t('goldLoans.newLoan.dueDate')}</label>
                <input id="gl-due-date" className="input" type="date" min={form.startDate} value={form.dueDate} onChange={(event) => update({ dueDate: event.target.value })} disabled={saving} />
                <p className="mt-1 text-[11px] text-secondary-500">{t('goldLoans.newLoan.dueDateAuto')}</p>
              </div>
            </div>
          </details>

          <div>
            <label className="label" htmlFor="gl-note">{t('goldLoans.form.note')}</label>
            <input id="gl-note" className="input" maxLength={2000} value={form.note} onChange={(event) => update({ note: event.target.value })} disabled={saving} />
          </div>
        </form>
      )}
    </Dialog>
  );
}
