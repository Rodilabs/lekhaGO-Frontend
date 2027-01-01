import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import Notice from '@/components/ui/Notice';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useOptionalSnackbar } from '@/lib/snackbar.jsx';
import useSubmitOnce from '@/hooks/useSubmitOnce';
import { useGoldLoansModule } from './useGoldLoansModule';
import { LoadingRows, MoneyHelp } from './LoanBits';

const FIELDS = ['interestRate', 'ratePeriod', 'countingUnit', 'minimumDays', 'termMonths', 'ltvWarnPercent'];
const NUMERIC = new Set(['interestRate', 'minimumDays', 'termMonths', 'ltvWarnPercent']);

function toForm(settings) {
  return Object.fromEntries(FIELDS.map((field) => [field, settings?.[field] === undefined || settings?.[field] === null ? '' : String(settings[field])]));
}

/**
 * Settings → Gold loans: the interest rules new loans start with.
 * GET / PUT /api/gold-loans/settings. Old loans keep their own rules.
 */
export default function GoldLoanSettingsPanel() {
  const { t } = useI18n();
  const snackbar = useOptionalSnackbar();
  const { canManage, handleError } = useGoldLoansModule({ leaveOnAddonGone: false });
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [runOnce, saving] = useSubmitOnce();

  useEffect(() => {
    let active = true;
    api.getGoldLoanSettings({ force: true })
      .then((settings) => {
        if (active) setForm(toForm(settings));
      })
      .catch((err) => {
        if (active) setError(handleError(err));
      });
    return () => {
      active = false;
    };
  }, [handleError]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  const submit = (event) => {
    event.preventDefault();
    if (!canManage) return;
    runOnce(async () => {
      setError('');
      try {
        const body = Object.fromEntries(FIELDS.map((field) => [field, NUMERIC.has(field) ? Number(form[field] || 0) : form[field]]));
        const saved = await api.updateGoldLoanSettings(body);
        setForm(toForm(saved || body));
        snackbar?.showSuccess?.(t('goldLoans.settings.saved'));
      } catch (err) {
        const text = handleError(err);
        if (text) setError(text);
      }
    });
  };

  const disabled = !canManage || saving;

  return (
    <div className="card space-y-4" data-testid="gold-loan-settings">
      <Notice tone="info" title={t('goldLoans.settings.intro')} />
      {!canManage ? <p className="text-sm text-secondary-500">{t('goldLoans.settings.viewOnly')}</p> : null}
      {error ? <Notice tone="error" title={error} /> : null}
      {form ? (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="gls-rate">{t('goldLoans.settings.interestRate')}</label>
              <input id="gls-rate" className="input" type="number" min="0" step="any" value={form.interestRate} onChange={(event) => update({ interestRate: event.target.value })} disabled={disabled} />
            </div>
            <div>
              <label className="label" htmlFor="gls-period">{t('goldLoans.settings.ratePeriod')}</label>
              <select id="gls-period" className="input" value={form.ratePeriod} onChange={(event) => update({ ratePeriod: event.target.value })} disabled={disabled}>
                <option value="month">{t('goldLoans.newLoan.perMonth')}</option>
                <option value="year">{t('goldLoans.newLoan.perYear')}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="gls-counting">{t('goldLoans.settings.countingUnit')}</label>
              <select id="gls-counting" className="input" value={form.countingUnit} onChange={(event) => update({ countingUnit: event.target.value })} disabled={disabled}>
                <option value="day">{t('goldLoans.newLoan.countDay')}</option>
                <option value="month">{t('goldLoans.newLoan.countMonth')}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="gls-min-days">{t('goldLoans.settings.minimumDays')}</label>
              <input id="gls-min-days" className="input" type="number" min="0" step="1" value={form.minimumDays} onChange={(event) => update({ minimumDays: event.target.value })} disabled={disabled} />
              <p className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.settings.minimumDaysHint')}</p>
            </div>
            <div>
              <label className="label" htmlFor="gls-term">{t('goldLoans.settings.termMonths')}</label>
              <input id="gls-term" className="input" type="number" min="0" step="1" value={form.termMonths} onChange={(event) => update({ termMonths: event.target.value })} disabled={disabled} />
            </div>
            <div>
              <label className="label" htmlFor="gls-ltv">{t('goldLoans.settings.ltvWarnPercent')}</label>
              <input id="gls-ltv" className="input" type="number" min="0" max="100" step="any" value={form.ltvWarnPercent} onChange={(event) => update({ ltvWarnPercent: event.target.value })} disabled={disabled} />
              <p className="mt-1.5 text-xs text-secondary-500">{t('goldLoans.settings.ltvHint')}</p>
            </div>
          </div>
          {canManage ? (
            <div className="flex justify-end">
              <button type="submit" className="btn-primary min-h-[44px] gap-2" disabled={saving}>
                {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
                {saving ? t('goldLoans.form.saving') : t('goldLoans.form.save')}
              </button>
            </div>
          ) : null}
        </form>
      ) : !error ? (
        <LoadingRows rows={2} label={t('common.loading')} />
      ) : null}
      <MoneyHelp />
    </div>
  );
}
