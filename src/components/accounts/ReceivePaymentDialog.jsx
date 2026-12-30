import { useEffect, useState } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import Notice from '../ui/Notice';
import FlexibleDateInput from '../form/FlexibleDateInput.jsx';
import PaymentMethodFields from '../form/PaymentMethodFields.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { todayISODate } from '@/lib/dates/datetime';
import { buildPaymentPayload, requiresBankSelection } from '@/lib/money/payments';
import { getInstallmentDirection } from '@/lib/accounts/bills.js';
import useSubmitOnce from "@/hooks/useSubmitOnce.js";
import useDraftKey from "@/hooks/useDraftKey.js";

/**
 * The next installment on a bill with a party. It is saved the way the Parties
 * screen saves one: a party Payment-In (or Payment-Out for supplier bills)
 * through POST /api/party-transactions. Nothing about the bill itself changes.
 */
export default function ReceivePaymentDialog({ isOpen, onClose, billType, party, suggestedAmount = 0, onSaved }) {
  const { t } = useI18n();
  const direction = getInstallmentDirection(billType);
  const [amount, setAmount] = useState('');
  const [txDate, setTxDate] = useState(todayISODate());
  const [payment, setPayment] = useState({ paymentMethod: 'cash', bankId: '', paymentNote: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setAmount(suggestedAmount > 0 ? String(suggestedAmount) : '');
    setTxDate(todayISODate());
    setPayment({ paymentMethod: 'cash', bankId: '', paymentNote: '' });
    setError('');
    // Only reset when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // One save at a time: a double click or a slow connection must never
  // send the same bill twice.
  const [runSaveOnce, saveOnceBusy, isSaveRunning] = useSubmitOnce();
  // One key per bill being entered, so a retry can never save it twice.
  const saveWithDraftKey = useDraftKey();
  const handleSubmit = (...args) => {
    args[0]?.preventDefault?.();
    return runSaveOnce(() => handleSubmitOnce(...args));
  };
  const handleSubmitOnce = async (event) => {
    event.preventDefault();
    if (saving) return;
    const value = Number(String(amount).replace(/,/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('accounts.payments.amountRequired'));
      return;
    }
    if (requiresBankSelection(payment, value)) {
      setError(t('payments.bankRequired'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveWithDraftKey((idempotencyKey) => api.createPartyTransaction({
        partyId: party.id,
        direction,
        amount: value,
        txDate,
        ...buildPaymentPayload(payment, { noteKey: 'note' }),
      }, { idempotencyKey }));
      onSaved?.(saved);
    } catch (err) {
      setError(err?.payload?.message || err?.message || t('accounts.common.noData'));
    } finally {
      setSaving(false);
    }
  };

  const name = party?.name || '';
  const kind = direction === 'give' ? t('accounts.payments.paymentOut') : t('accounts.payments.paymentIn');

  return (
    <Dialog
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      title={direction === 'give'
        ? t('accounts.payments.dialogGiveTitle', { name })
        : t('accounts.payments.dialogReceiveTitle', { name })}
      size="md"
      closeOnOverlayClick={!saving}
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <p className="text-xs text-secondary-500 dark:text-secondary-400">
          {t('accounts.payments.dialogHint', { kind, name })}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="bill-installment-amount">{t('accounts.payments.amountLabel')}</label>
            <input
              id="bill-installment-amount"
              className="input mt-1"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              autoFocus
            />
          </div>
          <div>
            <label className="label" htmlFor="bill-installment-date">{t('accounts.payments.dateLabel')}</label>
            <div className="mt-1">
              <FlexibleDateInput
                id="bill-installment-date"
                value={txDate}
                onChange={(event) => setTxDate(event.target.value || todayISODate())}
              />
            </div>
          </div>
        </div>
        <PaymentMethodFields value={payment} onChange={setPayment} showPaymentNote noteLabel={t('accounts.payments.noteLabel')} />
        {error ? <Notice title={error} tone="error" /> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            {t('accounts.direct.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={saving || saveOnceBusy}>
            {saving || saveOnceBusy ? t('accounts.payments.saving') : t('accounts.payments.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
