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

  return (
    <div className="space-y-2 rounded-xl border border-secondary-200/80 p-2 dark:border-slate-700/60">
      <input
        id={`${idPrefix}-name`}
        className="input-compact w-full min-w-0"
        placeholder={t('banks.name')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={handleKeyDown}
        autoFocus
      />
      <div className="flex gap-2">
        <input
          id={`${idPrefix}-account-number`}
          className="input-compact w-full min-w-0"
          placeholder={t('banks.accountNumber')}
          value={accountNumber}
          onChange={(event) => setAccountNumber(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <input
          id={`${idPrefix}-opening-balance`}
          className="input-compact w-32 shrink-0"
          type="number"
          inputMode="decimal"
          step="0.01"
          placeholder={t('banks.openingBalance')}
          value={openingBalance}
          onChange={(event) => setOpeningBalance(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          id={`${idPrefix}-save`}
          className="btn-primary min-h-[32px] px-3 text-xs"
          onClick={handleCreate}
          disabled={saving}
        >
          {saving ? t('common.loading') : t('banks.addBank')}
        </button>
        <button
          type="button"
          className="btn-ghost min-h-[32px] gap-1 px-2 text-xs"
          onClick={close}
          disabled={saving}
        >
          <X size={12} />
          {t('common.cancel')}
        </button>
      </div>
      {message ? <p className="text-xs text-rose-600">{message}</p> : null}
    </div>
  );
}
