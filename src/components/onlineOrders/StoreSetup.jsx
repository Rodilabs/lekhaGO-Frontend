import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Plus } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import { API_BASE, api } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { formatMaybeDate } from '@/lib/dates/datetime';
import { storeFormToSettings, storeSettingsToForm } from '@/lib/onlineStore/access.js';

function CopyButton({ id, text }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      id={id}
      type="button"
      className="btn-secondary shrink-0 gap-1.5 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
    >
      <Copy size={14} />
      {copied ? t('onlineOrders.setup.copied') : t('onlineOrders.setup.copy')}
    </button>
  );
}

/**
 * The shop's website settings (open for orders, delivery fee, cash on
 * delivery, contact details) and the store keys the website uses.
 * Everyone with online orders can read these; only the owner changes them.
 */
export default function StoreSetup({ isOwner = false }) {
  const { t } = useI18n();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });
  const [keys, setKeys] = useState([]);
  const [keyLabel, setKeyLabel] = useState('');
  const [newKey, setNewKey] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [keyBusy, setKeyBusy] = useState(false);
  const storeApi = `${API_BASE}/api/store/v1`;

  const load = useCallback(async () => {
    try {
      const settings = await api.getOnlineStoreSettings();
      setForm(storeSettingsToForm(settings || {}));
      if (isOwner) {
        const list = await api.getStoreKeys();
        setKeys(Array.isArray(list?.items) ? list.items : []);
      }
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || t('onlineOrders.messages.loadFailed') });
    }
  }, [isOwner, t]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));

  const save = async (event) => {
    event.preventDefault();
    if (!isOwner) return;
    setSaving(true);
    setStatus({ type: '', message: '' });
    try {
      const saved = await api.updateOnlineStoreSettings(storeFormToSettings(form));
      setForm(storeSettingsToForm(saved || {}));
      setStatus({ type: 'success', message: t('onlineOrders.setup.saved') });
    } catch (err) {
      setStatus({ type: 'error', message: err?.payload?.message || err?.message });
    } finally {
      setSaving(false);
    }
  };

  const createKey = async () => {
    setKeyBusy(true);
    setStatus({ type: '', message: '' });
    try {
      const created = await api.createStoreKey(keyLabel.trim());
      setNewKey(created);
      setKeyLabel('');
      setKeys((previous) => [created, ...previous]);
    } catch (err) {
      setStatus({ type: 'error', message: err?.payload?.message || err?.message });
    } finally {
      setKeyBusy(false);
    }
  };

  const revoke = async () => {
    const key = revoking;
    if (!key) return;
    setKeyBusy(true);
    try {
      const updated = await api.revokeStoreKey(key.id);
      setKeys((previous) => previous.map((entry) => (entry.id === key.id ? { ...entry, ...updated } : entry)));
      if (newKey?.id === key.id) setNewKey(null);
      setRevoking(null);
    } catch (err) {
      setStatus({ type: 'error', message: err?.payload?.message || err?.message });
    } finally {
      setKeyBusy(false);
    }
  };

  if (!form) {
    return status.message ? (
      <Notice title={status.message} tone="error" />
    ) : (
      <p className="text-sm text-secondary-500">{t('common.loading')}</p>
    );
  }

  const readOnly = !isOwner;

  return (
    <div className="space-y-5">
      {status.message ? <Notice title={status.message} tone={status.type} /> : null}
      {readOnly ? <Notice title={t('onlineOrders.setup.ownerOnly')} tone="info" /> : null}

      <form id="store-setup-form" onSubmit={save}>
        <FormSectionCard title={t('onlineOrders.setup.shopTitle')} hint={t('onlineOrders.setup.shopHint')}>
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Switch
                id="store-is-open"
                checked={form.isOpen}
                disabled={readOnly}
                onChange={(next) => setForm((previous) => ({ ...previous, isOpen: next }))}
                label={t('onlineOrders.setup.isOpen')}
                hint={t('onlineOrders.setup.isOpenHint')}
              />
              <Switch
                id="store-cod"
                checked={form.codEnabled}
                disabled={readOnly}
                onChange={(next) => setForm((previous) => ({ ...previous, codEnabled: next }))}
                label={t('onlineOrders.setup.codEnabled')}
                hint={t('onlineOrders.setup.codEnabledHint')}
              />
            </div>

            <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['storeName', 'text'],
                ['phone', 'tel'],
                ['email', 'email'],
              ].map(([field, type]) => (
                <div key={field}>
                  <label className="label" htmlFor={`store-${field}`}>{t(`onlineOrders.setup.${field}`)}</label>
                  <input id={`store-${field}`} className="input mt-1 w-full" type={type} value={form[field]} onChange={set(field)} />
                </div>
              ))}
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label" htmlFor="store-address">{t('onlineOrders.setup.address')}</label>
                <input id="store-address" className="input mt-1 w-full" value={form.address} onChange={set('address')} />
              </div>
              {['deliveryFee', 'freeDeliveryOver', 'minOrderAmount'].map((field) => (
                <div key={field}>
                  <label className="label" htmlFor={`store-${field}`}>{t(`onlineOrders.setup.${field}`)}</label>
                  <input
                    id={`store-${field}`}
                    className="input mt-1 w-full"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form[field]}
                    onChange={set(field)}
                  />
                  {field === 'freeDeliveryOver' ? (
                    <p className="mt-1 text-xs text-secondary-500">{t('onlineOrders.setup.freeDeliveryOverHint')}</p>
                  ) : null}
                </div>
              ))}
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label" htmlFor="store-logoUrl">{t('onlineOrders.setup.logoUrl')}</label>
                <input id="store-logoUrl" className="input mt-1 w-full" type="url" value={form.logoUrl} onChange={set('logoUrl')} placeholder="https://" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label" htmlFor="store-orderNote">{t('onlineOrders.setup.orderNote')}</label>
                <textarea
                  id="store-orderNote"
                  className="input mt-1 min-h-[72px] w-full"
                  maxLength={1000}
                  value={form.orderNote}
                  onChange={set('orderNote')}
                  placeholder={t('onlineOrders.setup.orderNotePlaceholder')}
                />
              </div>
            </fieldset>

            {!readOnly ? (
              <div className="flex justify-end">
                <button id="store-setup-save" type="submit" className="btn-primary" disabled={saving}>
                  {saving ? t('common.loading') : t('onlineOrders.setup.save')}
                </button>
              </div>
            ) : null}
          </div>
        </FormSectionCard>
      </form>

      {isOwner ? (
        <FormSectionCard title={t('onlineOrders.setup.apiTitle')} hint={t('onlineOrders.setup.apiHint')}>
          <div className="space-y-5">
            <div>
              <p className="label">{t('onlineOrders.setup.apiAddress')}</p>
              <div className="mt-1 flex items-center gap-2">
                <code id="store-api-address" className="min-w-0 flex-1 truncate rounded-xl bg-mist px-3 py-2.5 text-xs dark:bg-slate-900">
                  {storeApi}
                </code>
                <CopyButton id="store-api-copy" text={storeApi} />
              </div>
            </div>

            {newKey?.key ? (
              <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/20">
                <p className="text-sm font-semibold text-ink">{t('onlineOrders.setup.newKeyTitle')}</p>
                <p className="text-xs text-amber-800 dark:text-amber-300">{t('onlineOrders.setup.newKeyHint')}</p>
                <div className="flex items-center gap-2">
                  <code id="store-new-key" className="min-w-0 flex-1 break-all rounded-xl bg-white px-3 py-2.5 text-xs dark:bg-slate-900">
                    {newKey.key}
                  </code>
                  <CopyButton id="store-new-key-copy" text={newKey.key} />
                </div>
              </div>
            ) : null}

            <div>
              <p className="label">{t('onlineOrders.setup.keysTitle')}</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="store-key-label"
                  className="input flex-1"
                  value={keyLabel}
                  maxLength={100}
                  onChange={(event) => setKeyLabel(event.target.value)}
                  placeholder={t('onlineOrders.setup.keyLabelPlaceholder')}
                  aria-label={t('onlineOrders.setup.keyLabel')}
                />
                <button id="store-key-create" type="button" className="btn-primary gap-1.5" onClick={createKey} disabled={keyBusy}>
                  <Plus size={16} />
                  {t('onlineOrders.setup.createKey')}
                </button>
              </div>
              {keys.length ? (
                <ul className="mt-3 divide-y divide-secondary-100 rounded-2xl border border-secondary-200/80 dark:divide-slate-800 dark:border-slate-800">
                  {keys.map((key) => (
                    <li key={key.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <KeyRound size={16} className={key.revokedAt ? 'text-secondary-300' : 'text-primary'} />
                      <div className="min-w-0 flex-1">
                        <p className={`text-sm font-semibold ${key.revokedAt ? 'text-secondary-400 line-through' : 'text-ink'}`}>
                          {key.label || t('onlineOrders.setup.keysTitle')} · •••• {key.last4}
                        </p>
                        <p className="text-xs text-secondary-500">
                          {t('onlineOrders.setup.created', { date: formatMaybeDate(key.createdAt, 'D MMM YYYY') })}
                          {' · '}
                          {key.lastUsedAt
                            ? t('onlineOrders.setup.lastUsed', { date: formatMaybeDate(key.lastUsedAt, 'D MMM YYYY') })
                            : t('onlineOrders.setup.neverUsed')}
                        </p>
                      </div>
                      {key.revokedAt ? (
                        <span className="text-xs font-semibold text-secondary-400">{t('onlineOrders.setup.revoked')}</span>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost text-sm text-rose-600"
                          onClick={() => setRevoking(key)}
                          disabled={keyBusy}
                        >
                          {t('onlineOrders.setup.revoke')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-secondary-500">{t('onlineOrders.setup.noKeys')}</p>
              )}
            </div>
          </div>
        </FormSectionCard>
      ) : null}

      <ConfirmDialog
        isOpen={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
        title={t('onlineOrders.setup.revoke')}
        description={t('onlineOrders.setup.revokeConfirm')}
        confirmLabel={t('onlineOrders.setup.revoke')}
        confirming={keyBusy}
      />
    </div>
  );
}
