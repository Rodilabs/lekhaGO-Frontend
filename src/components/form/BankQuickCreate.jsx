import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';

/**
 * Adds a bank account without leaving the payment form, the same way a new
 * unit or category can be added from the product form. The new bank is handed
 * back so the form can select it straight away.
 */
export default function BankQuickCreate({ idPrefix = 'bank-quick', onCreated, disabled = false, defaultOpen = false }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const [name, setName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const close = () => {
    setOpen(false);
    setName('');
    setAccountNumber('');
    setOpeningBalance('');
    setMessage('');
  };

  const handleCreate = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setMessage(t('banks.validation.nameRequired'));
      return;
    }

    const balance = Number(openingBalance || 0);
    setSaving(true);
    setMessage('');
    try {
      const created = await api.createBank({
        name: trimmedName,
        accountNumber: accountNumber.trim(),
        openingBalance: Number.isFinite(balance) ? balance : 0,
        currentBalance: Number.isFinite(balance) ? balance : 0,
        isActive: true,
      });
      onCreated?.(created?.id ? created : (created?.bank || created?.data || created));
      close();
    } catch (error) {
      setMessage(error?.payload?.message || error?.message || t('common.error'));
    } finally {
      setSaving(false);
    }
  };

  // Payment fields sit inside forms; Enter here should add the bank, not submit the sale.
  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleCreate();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        id={`${idPrefix}-open`}
        className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-800 disabled:opacity-50 dark:text-primary-400"
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        <Plus size={12} />
        {t('banks.addBank')}
      </button>
    );
  }

  // Every field has the same height and a visible label, so nothing gets cut
  // off when the payment column is narrow.
  const fieldClass = 'input-compact block h-11 w-full min-w-0';
  const labelClass = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-secondary-500 dark:text-slate-400';

  return (
    <div className="space-y-3 rounded-xl border border-secondary-200/80 bg-secondary-50/40 p-3 dark:border-slate-700/60 dark:bg-slate-900/40">
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelClass}>
          {t('banks.name')}
        </label>
        <input
          id={`${idPrefix}-name`}
          className={fieldClass}
          placeholder={t('banks.name')}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          autoFocus
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-[2_1_14rem]">
          <label htmlFor={`${idPrefix}-account-number`} className={labelClass}>
            {t('banks.accountNumber')}
          </label>
          <input
            id={`${idPrefix}-account-number`}
            className={fieldClass}
            placeholder={t('banks.accountNumber')}
            value={accountNumber}
            onChange={(event) => setAccountNumber(event.target.value)}
            onKeyDown={handleKeyDown}
            autoComplete="off"
          />
        </div>
        <div className="min-w-0 flex-[1_1_10rem]">
          <label htmlFor={`${idPrefix}-opening-balance`} className={labelClass}>
            {t('banks.openingBalance')}
          </label>
          <input
            id={`${idPrefix}-opening-balance`}
            className={`${fieldClass} text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
            type="number"
            inputMode="decimal"
            step="0.01"
            placeholder="0.00"
            value={openingBalance}
            onChange={(event) => setOpeningBalance(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      {message ? <p className="text-xs text-rose-600" role="alert">{message}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          id={`${idPrefix}-save`}
          className="btn-primary min-h-[40px] px-4 text-sm"
          onClick={handleCreate}
          disabled={saving}
        >
          {saving ? t('common.loading') : t('banks.addBank')}
        </button>
        <button
          type="button"
          className="btn-ghost min-h-[40px] gap-1 px-3 text-sm"
          onClick={close}
          disabled={saving}
        >
          <X size={14} />
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
}
