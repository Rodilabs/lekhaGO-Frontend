import { useEffect, useMemo, useState } from 'react';
import { Banknote, Landmark } from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import BankQuickCreate from './BankQuickCreate.jsx';
import NoteTextarea from './NoteTextarea.jsx';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n.jsx';
import { getEffectivePaymentMethod } from '../../lib/money/payments';

function uniqById(items = []) {
  const seen = new Set();

  return items.filter((item) => {
    if (!item?.id || seen.has(item.id)) return false;

    seen.add(item.id);
    return true;
  });
}

export default function PaymentMethodFields({
  value = {},
  onChange,
  bankAccountError = '',
  showPaymentNote = false,
  noteLabel,
  notePlaceholder,
  className = '',
  variant = 'segmented',
}) {
  const { t } = useI18n();

  const [banks, setBanks] = useState([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankError, setBankError] = useState('');

  const paymentMethod = getEffectivePaymentMethod(
    value.paymentMethod,
    value.bankId
  );

  const bankId = String(value.bankId || '').trim();

  const formatMoney = (amount) =>
    t('currency.formatted', {
      symbol: t('currency.symbol'),
      amount: Number(amount || 0).toFixed(2),
    });

  const updateValue = (patch) => {
    onChange({
      paymentMethod,
      bankId,
      paymentNote: value.paymentNote || '',
      ...patch,
    });
  };

  useEffect(() => {
    let isMounted = true;

    const loadBanks = async () => {
      try {
        setLoadingBanks(true);
        setBankError('');

        const response = await api.listBanks({
          isActive: true,
          limit: 100,
          offset: 0,
        });

        if (!isMounted) return;

        setBanks(uniqById(response?.items));
      } catch (error) {
        if (!isMounted) return;

        setBanks([]);
        setBankError(error.message || t('common.error'));
      } finally {
        if (isMounted) {
          setLoadingBanks(false);
        }
      }
    };

    loadBanks();

    return () => {
      isMounted = false;
    };
  }, [t]);

  useEffect(() => {
    if (!bankId || banks.some((bank) => bank.id === bankId)) return;

    let isMounted = true;

    const loadSelectedBank = async () => {
      try {
        const bank = await api.getBank(bankId);

        if (!isMounted || !bank?.id) return;

        setBanks((previous) => uniqById([...previous, bank]));
      } catch {
        //
      }
    };

    loadSelectedBank();

    return () => {
      isMounted = false;
    };
  }, [bankId, banks]);

  const bankOptions = useMemo(
    () =>
      banks.map((bank) => {
        const label = bank.name || t('banks.unnamed');
        const description = [
          bank.accountNumber || bank.accountName,
          formatMoney(bank.currentBalance),
        ]
          .filter(Boolean)
          .join(' • ');

        return {
          value: bank.id,
          label,
          description,
          searchText: [label, bank.accountNumber, bank.accountName].filter(Boolean).join(' '),
        };
      }),
    [banks, t]
  );

  const handleBankCreated = (bank) => {
    if (!bank?.id) return;
    setBanks((previous) => uniqById([...previous, bank]));
    setBankError('');
    updateValue({ paymentMethod: 'bank', bankId: bank.id });
  };

  const selectedBank = useMemo(
    () => banks.find((bank) => bank.id === bankId) || null,
    [banks, bankId]
  );

  const fieldClassName =
    'h-10 w-full rounded-2xl border border-secondary-200 bg-white px-3 text-sm font-medium text-ink-light shadow-sm transition focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-100';

  const noteFieldClassName =
    'min-h-[88px] w-full resize-none rounded-2xl border border-secondary-200 bg-white px-3 py-2 text-sm font-medium text-ink-light shadow-sm transition focus:border-primary-400 focus:outline-none focus:ring-4 focus:ring-primary-100';

  const labelClassName =
    'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-secondary-400';

  const helperClassName = 'text-[11px] leading-5';

  return (
    <div className={`grid gap-3 ${variant === 'segmented' ? '' : 'sm:grid-cols-2'} ${className}`}>
      <div className="min-w-0">
        <label className={labelClassName}>
          {t('payments.paymentMethod')}
        </label>

        {variant === 'segmented' ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                updateValue({
                  paymentMethod: 'cash',
                  bankId: '',
                })
              }
              className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-bold transition ${
                paymentMethod === 'cash'
                  ? 'border-primary bg-primary text-white shadow-sm'
                  : 'border-secondary-200 bg-white text-ink-light hover:border-primary/40 hover:bg-primary/5'
              }`}
            >
              <Banknote size={18} />
              {t('payments.cash')}
            </button>

            {bankOptions.length > 0 ? (
              bankOptions.slice(0, 4).map((bank) => {
                const active =
                  paymentMethod === 'bank' && bankId === bank.value;
                return (
                  <button
                    key={bank.value}
                    type="button"
                    title={bank.description || bank.label}
                    onClick={() =>
                      updateValue({
                        paymentMethod: 'bank',
                        bankId: bank.value,
                      })
                    }
                    className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-bold transition ${
                      active
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-secondary-200 bg-white text-ink-light hover:border-primary/40 hover:bg-primary/5'
                    }`}
                  >
                    <Landmark size={18} />
                    <span className="truncate">{bank.label}</span>
                  </button>
                );
              })
            ) : (
              <button
                type="button"
                onClick={() =>
                  updateValue({
                    paymentMethod: 'bank',
                    bankId,
                  })
                }
                className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-bold transition ${
                  paymentMethod === 'bank'
                    ? 'border-primary bg-primary text-white shadow-sm'
                    : 'border-secondary-200 bg-white text-ink-light hover:border-primary/40 hover:bg-primary/5'
                }`}
              >
                <Landmark size={18} />
                {t('payments.bank')}
              </button>
            )}
          </div>
        ) : (
          <select
            className={fieldClassName}
            value={paymentMethod}
            onChange={(event) => {
              const nextMethod = event.target.value;

              updateValue({
                paymentMethod: nextMethod,
                bankId: nextMethod === 'bank' ? bankId : '',
              });
            }}
          >
            <option value="cash">{t('payments.cash')}</option>
            <option value="bank">{t('payments.bank')}</option>
          </select>
        )}
      </div>

      {paymentMethod === 'bank' && (
        <div className="min-w-0">
          <label className={labelClassName}>
            {t('payments.bankAccount')}
          </label>

          <SearchableSelect
              options={bankOptions}
              value={bankId}
              onChange={(nextBankId) =>
                updateValue({
                  bankId: nextBankId,
                  paymentMethod: nextBankId ? 'bank' : paymentMethod,
                })
              }
              placeholder={
                loadingBanks
                  ? t('common.loading')
                  : t('payments.selectBank')
              }
            />

          <div className="mt-1.5 space-y-1">
            {selectedBank && (
              <p className={`${helperClassName} text-secondary-500`}>
                {t('payments.bankBalanceHint', {
                  amount: formatMoney(selectedBank.currentBalance),
                })}
              </p>
            )}

            {!loadingBanks &&
              !selectedBank &&
              bankOptions.length === 0 && (
                <p className={`${helperClassName} text-amber-600`}>
                  {t('payments.noBanks')}
                </p>
              )}

            {bankAccountError && (
              <p className={`${helperClassName} font-semibold text-rose-600`}>
                {bankAccountError}
              </p>
            )}

            {bankError && (
              <p className={`${helperClassName} text-rose-600`}>
                {bankError}
              </p>
            )}

            <BankQuickCreate onCreated={handleBankCreated} disabled={loadingBanks} />
          </div>
        </div>
      )}

      {showPaymentNote && (
        <div className="sm:col-span-2">
          <label className={labelClassName}>
            {noteLabel || t('payments.paymentNote')}
          </label>

          <NoteTextarea
            className={noteFieldClassName}
            value={value.paymentNote || ''}
            onChange={(event) =>
              updateValue({
                paymentNote: event.target.value,
              })
            }
            placeholder={
              notePlaceholder ||
              t('payments.paymentNotePlaceholder')
            }
          />
        </div>
      )}
    </div>
  );
}
