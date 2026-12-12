import { useEffect, useState } from 'react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import StoreImageField from '@/components/onlineStore/StoreImageField.jsx';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { PAYMENT_METHODS, paymentAccountBody, QR_FIELDS, storeErrorText, WALLET_PROVIDERS } from '@/lib/onlineStore/access.js';

const emptyKeyForm = (account) => ({
  productCode: account?.hint?.productCode || '',
  secretKey: '',
  mode: account?.mode === 'live' ? 'live' : 'test',
  isEnabled: account ? account.isEnabled === true : false,
});

/** eSewa or Khalti merchant keys. Saved secrets never come back; only their last characters. */
function MerchantKeys({ provider, account, onSaved }) {
  const { t } = useI18n();
  const name = t(`onlineOrders.store.keys.${provider}`);
  const [form, setForm] = useState(() => emptyKeyForm(account));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setForm(emptyKeyForm(account));
  }, [account]);

  const set = (field, value) => {
    setMessage('');
    setForm((current) => ({ ...current, [field]: value }));
  };

  const save = async () => {
    setBusy('save');
    setError('');
    setMessage('');
    try {
      await api.saveStorePaymentAccount(provider, paymentAccountBody(provider, form));
      setMessage(t('onlineOrders.store.keys.saved', { provider: name }));
      await onSaved();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm(t('onlineOrders.store.keys.removeConfirm', { provider: name }))) return;
    setBusy('remove');
    setError('');
    setMessage('');
    try {
      await api.deleteStorePaymentAccount(provider);
      setMessage(t('onlineOrders.store.keys.removed', { provider: name }));
      await onSaved();
    } catch (err) {
      setError(storeErrorText(err, t));
    } finally {
      setBusy('');
    }
  };

  const configured = account?.configured === true;
  const last = account?.hint?.secretKeyEndsWith;

  return (
    <div className="space-y-3 rounded-xl border border-secondary-200/70 p-4 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">{name}</p>
        {configured ? (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            account.mode === 'live'
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300'
          }`}
          >
            {account.mode === 'live' ? t('onlineOrders.store.keys.liveBadge') : t('onlineOrders.store.keys.testBadge')}
          </span>
        ) : (
          <span className="text-xs text-secondary-500">{t('onlineOrders.store.keys.notSet')}</span>
        )}
      </div>
      {error ? <Notice title={error} tone="error" /> : null}
      {message ? <Notice title={message} tone="success" /> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {provider === 'esewa' ? (
          <div>
            <label className="label" htmlFor={`store-keys-${provider}-code`}>{t('onlineOrders.store.keys.productCode')}</label>
            <input
              id={`store-keys-${provider}-code`}
              className="input mt-1 font-mono"
              value={form.productCode}
              onChange={(event) => set('productCode', event.target.value)}
              autoComplete="off"
            />
          </div>
        ) : null}
        <div>
          <label className="label" htmlFor={`store-keys-${provider}-secret`}>{t('onlineOrders.store.keys.secretKey')}</label>
          <input
            id={`store-keys-${provider}-secret`}
            type="password"
            className="input mt-1 font-mono"
            value={form.secretKey}
            onChange={(event) => set('secretKey', event.target.value)}
            placeholder={t('onlineOrders.store.keys.secretPlaceholder')}
            autoComplete="new-password"
          />
          {configured && last ? (
            <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.keys.secretSaved', { last })}</p>
          ) : null}
        </div>
        <div>
          <label className="label" htmlFor={`store-keys-${provider}-mode`}>{t('onlineOrders.store.keys.mode')}</label>
          <select id={`store-keys-${provider}-mode`} className="input mt-1" value={form.mode} onChange={(event) => set('mode', event.target.value)}>
            <option value="test">{t('onlineOrders.store.keys.modes.test')}</option>
            <option value="live">{t('onlineOrders.store.keys.modes.live')}</option>
          </select>
        </div>
      </div>
      <Switch
        id={`store-keys-${provider}-enabled`}
        checked={form.isEnabled}
        onChange={(value) => set('isEnabled', value)}
        label={t('onlineOrders.store.keys.enabled')}
        size="sm"
      />
      <div className="flex flex-wrap justify-end gap-2">
        {configured ? (
          <button type="button" className="btn-ghost text-rose-600" onClick={remove} disabled={Boolean(busy)}>
            {busy === 'remove' ? '…' : t('onlineOrders.store.keys.remove')}
          </button>
        ) : null}
        <button id={`store-keys-${provider}-save`} type="button" className="btn-primary" onClick={save} disabled={Boolean(busy)}>
          {busy === 'save' ? '…' : t('onlineOrders.store.keys.save')}
        </button>
      </div>
    </div>
  );
}

/**
 * Ways to pay on the website, the QR the shopper scans, and (owner only)
 * the eSewa and Khalti merchant keys.
 */
export default function StorePaymentsPanel({ form, setField, setSectionField, disabled = false, isOwner = false, onError, onQrUploaded }) {
  const { t } = useI18n();
  const [accounts, setAccounts] = useState([]);
  const [accountsError, setAccountsError] = useState('');

  const loadAccounts = async () => {
    if (!isOwner) return;
    try {
      const result = await api.getStorePaymentAccounts();
      setAccounts(Array.isArray(result?.accounts) ? result.accounts : []);
      setAccountsError('');
    } catch (err) {
      setAccountsError(storeErrorText(err, t));
    }
  };

  useEffect(() => {
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  const accountFor = (provider) => accounts.find((account) => account.provider === provider) || null;
  const toggleMethod = (method, on) => {
    const list = new Set(form.payments);
    if (on) list.add(method);
    else list.delete(method);
    setField('payments', PAYMENT_METHODS.filter((entry) => list.has(entry)));
  };

  const uploadQr = async (file) => {
    const result = await api.uploadStoreQrImage(file);
    onQrUploaded?.(result?.imageUrl || '');
    return result?.imageUrl || '';
  };

  return (
    <div className="space-y-4">
      <FormSectionCard title={t('onlineOrders.store.payments.title')}>
        <div className="space-y-3">
          {PAYMENT_METHODS.map((method) => {
            const wallet = method.toLowerCase();
            const account = WALLET_PROVIDERS.includes(wallet) ? accountFor(wallet) : null;
            const needsKeys = WALLET_PROVIDERS.includes(wallet) && isOwner && !account?.configured;
            return (
              <Switch
                key={method}
                id={`store-payment-${wallet}`}
                checked={form.payments.includes(method)}
                onChange={(value) => toggleMethod(method, value)}
                label={t(`onlineOrders.methods.${method}`)}
                hint={needsKeys ? t('onlineOrders.store.payments.needsKeys') : ''}
                disabled={disabled}
              />
            );
          })}
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.payments.qrTitle')} hint={t('onlineOrders.store.payments.qrHint')}>
        <div className="space-y-4">
          {form.exists ? (
            <div className="flex flex-wrap items-start gap-4">
              {form.qr.imageUrl ? (
                <img src={form.qr.imageUrl} alt={t('onlineOrders.store.payments.qrImage')} className="h-40 w-40 rounded-xl border border-secondary-200 bg-white object-contain p-1 dark:border-slate-700" />
              ) : null}
              <div className="min-w-[16rem] flex-1">
                <StoreImageField
                  id="store-qr-image"
                  label={t('onlineOrders.store.payments.qrImage')}
                  value={form.qr.imageUrl}
                  onChange={(value) => setSectionField('qr', 'imageUrl', value)}
                  disabled={disabled}
                  upload={uploadQr}
                  onError={onError}
                />
              </div>
            </div>
          ) : (
            <Notice title={t('onlineOrders.store.payments.saveFirst')} tone="info" />
          )}
          <div className="grid gap-4 md:grid-cols-2">
            {QR_FIELDS.map((field) => (
              <div key={field} className={field === 'note' ? 'md:col-span-2' : ''}>
                <label className="label" htmlFor={`store-qr-${field}`}>{t(`onlineOrders.store.payments.${field}`)}</label>
                <input
                  id={`store-qr-${field}`}
                  className="input mt-1"
                  value={form.qr[field]}
                  onChange={(event) => setSectionField('qr', field, event.target.value)}
                  disabled={disabled}
                />
              </div>
            ))}
            <div>
              <label className="label" htmlFor="store-two-receipts">{t('onlineOrders.store.payments.twoReceiptsAbove')}</label>
              <input
                id="store-two-receipts"
                type="number"
                min="0"
                className="input mt-1"
                value={form.twoReceiptsAbove}
                onChange={(event) => setField('twoReceiptsAbove', event.target.value)}
                disabled={disabled}
                placeholder="100000"
              />
              <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.payments.twoReceiptsHint')}</p>
            </div>
            <div>
              <label className="label" htmlFor="store-return-path">{t('onlineOrders.store.payments.returnPath')}</label>
              <input
                id="store-return-path"
                className="input mt-1 font-mono text-sm"
                value={form.returnPath}
                onChange={(event) => setField('returnPath', event.target.value)}
                disabled={disabled}
                placeholder="/order/{orderNumber}"
              />
              <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.store.payments.returnPathHint')}</p>
            </div>
          </div>
        </div>
      </FormSectionCard>

      <FormSectionCard title={t('onlineOrders.store.keys.title')} hint={isOwner ? t('onlineOrders.store.keys.hint') : ''}>
        {isOwner ? (
          <div className="space-y-3">
            {accountsError ? <Notice title={accountsError} tone="error" /> : null}
            <div className="grid gap-3 lg:grid-cols-2">
              {WALLET_PROVIDERS.map((provider) => (
                <MerchantKeys key={provider} provider={provider} account={accountFor(provider)} onSaved={loadAccounts} />
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-secondary-500">{t('onlineOrders.store.keys.ownerOnly')}</p>
        )}
      </FormSectionCard>
    </div>
  );
}
