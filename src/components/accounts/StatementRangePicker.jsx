import { useMemo, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import FlexibleDateInput from '../form/FlexibleDateInput.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { todayISODate } from '@/lib/dates/datetime';
import { findPreset, getStatementPresets } from '@/lib/accounts/fiscalYear.js';
import { useReportFormat } from '@/lib/accounts/format.js';

const PILL = 'min-h-[36px] rounded-full border px-3 text-xs font-semibold transition disabled:opacity-50';
const PILL_ON = 'border-primary bg-primary text-white shadow-sm';
const PILL_OFF = 'border-secondary-200 bg-white text-secondary-700 hover:border-primary/50 hover:text-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300';

/**
 * Period for the accounts reports: This fiscal year, Last fiscal year, This
 * month, or Custom dates. `mode="asOf"` shows one date (the Balance Sheet).
 * `fiscalYear` is the backend's `{ from, to, label }` when it has answered.
 */
export default function StatementRangePicker({
  from,
  to,
  fiscalYear,
  mode = 'range',
  onChange,
  disabled = false,
  idPrefix = 'statement',
}) {
  const { t } = useI18n();
  const { calendar, range } = useReportFormat();
  const today = todayISODate();
  const presets = useMemo(
    () => getStatementPresets({ today, fiscalYear, calendar }),
    [calendar, fiscalYear, today],
  );
  const active = mode === 'asOf'
    ? presets.find((preset) => preset.to === to && preset.key !== 'thisMonth') || null
    : findPreset(presets, from, to);
  const [customOpen, setCustomOpen] = useState(false);
  const showCustom = customOpen || (!active && Boolean(from || to));

  const pick = (preset) => {
    setCustomOpen(false);
    onChange({ from: preset.from, to: preset.to, preset: preset.key });
  };

  const handleFrom = (value) => {
    if (!value) return;
    onChange({ from: value, to: to && to < value ? value : to || today, preset: 'custom' });
  };

  const handleTo = (value) => {
    if (!value) return;
    if (mode === 'asOf') {
      onChange({ from: undefined, to: value, preset: 'custom' });
      return;
    }
    onChange({ from: from && from > value ? value : from || value, to: value, preset: 'custom' });
  };

  const presetLabel = (preset) => {
    if (mode === 'asOf') {
      return preset.key === 'thisFiscalYear'
        ? t('dates.today')
        : t('accounts.range.endOfFiscalYear', { label: preset.label });
    }
    if (preset.key === 'thisMonth') return t('accounts.range.thisMonth');
    const base = t(`accounts.range.${preset.key}`);
    return preset.label ? `${base} · ${preset.label}` : base;
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('accounts.range.label')}>
        {presets
          .filter((preset) => mode !== 'asOf' || preset.key !== 'thisMonth')
          .map((preset) => (
            <button
              key={preset.key}
              type="button"
              aria-pressed={active?.key === preset.key && !customOpen}
              disabled={disabled}
              onClick={() => pick(preset)}
              className={`${PILL} ${active?.key === preset.key && !customOpen ? PILL_ON : PILL_OFF}`}
            >
              {presetLabel(preset)}
            </button>
          ))}
        <button
          type="button"
          aria-pressed={showCustom}
          disabled={disabled}
          onClick={() => setCustomOpen(true)}
          className={`${PILL} ${showCustom ? PILL_ON : PILL_OFF}`}
        >
          {t('accounts.range.custom')}
        </button>
      </div>

      {showCustom ? (
        <div className={`grid gap-3 ${mode === 'asOf' ? 'sm:max-w-xs' : 'sm:grid-cols-2'}`}>
          {mode !== 'asOf' ? (
            <div className="min-w-0">
              <label className="label" htmlFor={`${idPrefix}-from`}>{t('accounts.common.from')}</label>
              <div className="mt-1">
                <FlexibleDateInput
                  id={`${idPrefix}-from`}
                  value={from || ''}
                  disabled={disabled}
                  onChange={(event) => handleFrom(event.target.value)}
                />
              </div>
            </div>
          ) : null}
          <div className="min-w-0">
            <label className="label" htmlFor={`${idPrefix}-to`}>
              {mode === 'asOf' ? t('accounts.common.asOf') : t('accounts.common.to')}
            </label>
            <div className="mt-1">
              <FlexibleDateInput
                id={`${idPrefix}-to`}
                value={to || ''}
                disabled={disabled}
                onChange={(event) => handleTo(event.target.value)}
              />
            </div>
          </div>
        </div>
      ) : null}

      {from || to ? (
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-secondary-600 dark:text-secondary-400">
          <CalendarRange size={12} className="shrink-0 text-primary" aria-hidden />
          <span className="truncate">{mode === 'asOf' ? `${t('accounts.common.asOf')} ${range(to, to)}` : range(from, to)}</span>
        </p>
      ) : null}
    </div>
  );
}
