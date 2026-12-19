import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Loader2 } from 'lucide-react';
import { Dialog } from '../ui/Dialog.tsx';
import FlexibleDateInput from '../form/FlexibleDateInput.jsx';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import {
  NOTE_MAX_LENGTH,
  OPENING_CASH_MODES,
  buildAmount,
  buildChoicePayload,
  fieldForMessage,
  getErrorMessage,
  isOpeningCashUnavailable,
  previewFigure,
  validateChoice,
} from '../../lib/finance/openingCash';

const HELP_KEYS = ['start', 'tonight', 'cashOnly', 'earlier', 'order'];

/**
 * Sets Cash in Hand at the start of one day: start from zero, add to what was
 * left, or use a counted amount. A live preview shows what cash will start at
 * before anything is saved.
 */
export default function OpeningCashDialog({ isOpen, onClose, defaultDate, money, onSaved, onUnavailable }) {
  const { t } = useI18n();
  const baseId = useId();
  const [date, setDate] = useState(defaultDate);
  const [mode, setMode] = useState('');
  const [takeOut, setTakeOut] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);
  const [previewState, setPreviewState] = useState('idle');
  const previewRequest = useRef(0);

  // Start fresh each time it opens.
  useEffect(() => {
    if (!isOpen) return;
    setDate(defaultDate);
    setMode('');
    setTakeOut(false);
    setAmountText('');
    setNote('');
    setErrors({});
    setPreview(null);
    setPreviewState('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Reset needs no amount, so the preview is asked without one.
  const signedAmount = mode === 'reset' ? undefined : buildAmount(mode || 'set', amountText, mode === 'add' && takeOut);
  const debouncedAmount = useDebouncedValue(signedAmount, 300);

  useEffect(() => {
    if (!isOpen || !date) return undefined;
    const current = ++previewRequest.current;
    setPreviewState('loading');
    const params = { date, ...(debouncedAmount !== undefined ? { amount: debouncedAmount } : {}) };
    api.previewDayBookCashAdjustment(params)
      .then((payload) => {
        if (current !== previewRequest.current) return;
        setPreview(payload || null);
        setPreviewState('ready');
      })
      .catch((error) => {
        if (current !== previewRequest.current) return;
        setPreview(null);
        setPreviewState('failed');
        if (isOpeningCashUnavailable(error)) {
          setErrors({ general: getErrorMessage(error, t('openingCash.unavailable')) });
          onUnavailable?.(getErrorMessage(error, t('openingCash.unavailable')));
        } else if (fieldForMessage(getErrorMessage(error)) === 'date') {
          setErrors((prev) => ({ ...prev, date: getErrorMessage(error) }));
        }
      });
    return () => { previewRequest.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, date, debouncedAmount]);

  const handleSave = async (event) => {
    event?.preventDefault?.();
    if (saving) return;
    const amount = buildAmount(mode, amountText, takeOut);
    const problem = validateChoice({ mode, amount, note });
    if (problem) {
      setErrors({ [problem.field]: t(problem.key) });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const result = await api.createDayBookCashAdjustment(buildChoicePayload({ mode, date, amount, note }));
      onSaved?.(result);
    } catch (error) {
      const message = getErrorMessage(error, t('openingCash.saveFailed'));
      if (isOpeningCashUnavailable(error)) onUnavailable?.(message);
      const field = error?.status === 400 ? fieldForMessage(message) : null;
      setErrors(field ? { [field]: message } : { general: message });
    } finally {
      setSaving(false);
    }
  };

  const before = preview ? (preview.leftover ?? preview.carriedForward) : null;
  const after = mode ? previewFigure(preview, mode) : null;
  const existing = Array.isArray(preview?.existing) ? preview.existing : [];
  const needsAmount = mode === 'add' || mode === 'set';
  const amountId = `${baseId}-amount`;
  const noteId = `${baseId}-note`;
  const dateId = `${baseId}-date`;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      title={t('openingCash.dialogTitle')}
      size="xl"
      closeOnOverlayClick={!saving}
      showCloseButton={!saving}
      footer={(
        <>
          <button type="button" className="btn-secondary w-full sm:w-auto" onClick={onClose} disabled={saving}>
            {t('openingCash.cancel')}
          </button>
          <button
            type="submit"
            form={`${baseId}-form`}
            className="btn-primary w-full gap-2 sm:w-auto"
            disabled={saving || !mode}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : null}
            {saving ? t('openingCash.saving') : t('openingCash.save')}
          </button>
        </>
      )}
    >
      <form id={`${baseId}-form`} className="space-y-4" onSubmit={handleSave} noValidate>
        <div>
          <label className="label" htmlFor={dateId}>{t('openingCash.date')}</label>
          <FlexibleDateInput
            id={dateId}
            value={date}
            onChange={(event) => {
              const next = typeof event === 'string' ? event : event?.target?.value;
              setDate(next || '');
              setErrors((prev) => ({ ...prev, date: undefined }));
            }}
          />
          <p className="mt-1 text-xs text-secondary-500 dark:text-secondary-400">{t('openingCash.dateHint')}</p>
          <FieldError message={errors.date} />
        </div>

        <fieldset>
          <legend className="label">{t('openingCash.choice')}</legend>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
            {OPENING_CASH_MODES.map((option) => {
              const selected = mode === option;
              return (
                <label
                  key={option}
                  className={`flex min-h-[88px] cursor-pointer flex-col gap-1 rounded-2xl border p-3 transition ${
                    selected
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                      : 'border-secondary-200/80 hover:border-primary/40 dark:border-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`${baseId}-mode`}
                      value={option}
                      checked={selected}
                      onChange={() => {
                        setMode(option);
                        setErrors((prev) => ({ ...prev, mode: undefined, amount: undefined }));
                      }}
                      className="h-4 w-4 accent-primary"
                    />
                    <span className="text-sm font-semibold text-ink dark:text-slate-100">
                      {t(`openingCash.modes.${option}.title`)}
                    </span>
                  </span>
                  <span className="text-xs text-secondary-500 dark:text-secondary-400">
                    {t(`openingCash.modes.${option}.example`)}
                  </span>
                </label>
              );
            })}
          </div>
          <FieldError message={errors.mode} />
        </fieldset>

        {needsAmount ? (
          <div>
            <label className="label" htmlFor={amountId}>
              {mode === 'set' ? t('openingCash.countedAmount') : t('openingCash.amount')}
            </label>
            <div className="flex flex-wrap items-stretch gap-2">
              {mode === 'add' ? (
                <div className="inline-flex rounded-xl border border-secondary-200/80 p-0.5 dark:border-slate-800" role="group">
                  {[false, true].map((isTakeOut) => (
                    <button
                      key={String(isTakeOut)}
                      type="button"
                      aria-pressed={takeOut === isTakeOut}
                      onClick={() => setTakeOut(isTakeOut)}
                      className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${
                        takeOut === isTakeOut
                          ? 'bg-primary text-white'
                          : 'text-secondary-600 hover:bg-secondary-100 dark:text-secondary-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isTakeOut ? t('openingCash.direction.takeOut') : t('openingCash.direction.add')}
                    </button>
                  ))}
                </div>
              ) : null}
              <input
                id={amountId}
                className="input min-w-[140px] flex-1"
                type="number"
                inputMode="decimal"
                step="0.01"
                min={mode === 'set' ? 0 : undefined}
                value={amountText}
                onChange={(event) => {
                  setAmountText(event.target.value);
                  setErrors((prev) => ({ ...prev, amount: undefined }));
                }}
              />
            </div>
            <FieldError message={errors.amount} />
          </div>
        ) : null}

        <div>
          <label className="label" htmlFor={noteId}>{t('openingCash.note')}</label>
          <input
            id={noteId}
            className="input"
            maxLength={NOTE_MAX_LENGTH}
            value={note}
            placeholder={t('openingCash.notePlaceholder')}
            onChange={(event) => setNote(event.target.value)}
          />
          <p className="mt-1 text-right text-[11px] text-secondary-400">
            {t('openingCash.noteCount', { count: note.length, max: NOTE_MAX_LENGTH })}
          </p>
          <FieldError message={errors.note} />
        </div>

        <PreviewBox
          state={previewState}
          before={before}
          after={after}
          mode={mode}
          hasAmount={signedAmount !== undefined}
          money={money}
          t={t}
        />

        {existing.length ? (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>{t('openingCash.existingWarning')}</span>
          </p>
        ) : null}

        {errors.general ? (
          <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">
            {errors.general}
          </p>
        ) : null}

        <details className="group rounded-xl border border-secondary-200/80 px-3 py-2 text-xs text-secondary-600 dark:border-slate-800 dark:text-secondary-300">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-ink dark:text-slate-200">
            {t('openingCash.helpTitle')}
            <ChevronDown size={14} className="transition group-open:rotate-180" />
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {HELP_KEYS.map((key) => <li key={key}>{t(`openingCash.help.${key}`)}</li>)}
          </ul>
        </details>
      </form>
    </Dialog>
  );
}

function FieldError({ message }) {
  if (!message) return null;
  return <p role="alert" className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">{message}</p>;
}

function PreviewBox({ state, before, after, mode, hasAmount, money, t }) {
  let body;
  if (state === 'loading' && before == null) {
    body = (
      <span className="inline-flex items-center gap-2 text-secondary-500">
        <Loader2 size={14} className="animate-spin" /> {t('openingCash.previewLoading')}
      </span>
    );
  } else if (state === 'failed') {
    body = <span className="text-secondary-500">{t('openingCash.previewFailed')}</span>;
  } else if (before == null) {
    return null;
  } else if (!mode || ((mode === 'add' || mode === 'set') && !hasAmount) || after == null) {
    body = (
      <span>
        {t('openingCash.previewLine', { before: money(before), after: '…' })}
        {mode && mode !== 'reset' && !hasAmount ? (
          <span className="mt-0.5 block text-xs text-secondary-500">{t('openingCash.previewNeedsAmount')}</span>
        ) : null}
      </span>
    );
  } else {
    body = <span className="font-semibold">{t('openingCash.previewLine', { before: money(before), after: money(after) })}</span>;
  }

  return (
    <div
      aria-live="polite"
      data-testid="opening-cash-preview"
      className="rounded-xl bg-mist px-3 py-2.5 text-sm text-ink dark:bg-slate-900 dark:text-slate-100"
    >
      {body}
    </div>
  );
}
