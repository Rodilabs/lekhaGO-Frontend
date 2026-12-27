import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog.tsx';
import Notice from '@/components/ui/Notice';
import StorageCheckResult from '@/components/onlineStore/storage/StorageCheckResult.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  keysSaved,
  STORAGE_JURISDICTIONS,
  storageErrorText,
  storageFormMissing,
  storageFormToBody,
  storageReadOnlyError,
  storageToForm,
} from '@/lib/onlineStore/storage.js';

const GUIDE_STEPS = ['step1', 'step2', 'step3', 'step4', 'step5'];

function Field({ id, label, help, children }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="mt-1">{children}</div>
      {help ? <p className="mt-1 text-xs text-secondary-500">{help}</p> : null}
    </div>
  );
}

/** Collapsible block, closed until tapped. */
function Fold({ id, title, children }) {
  return (
    <details id={id} className="group rounded-xl border border-secondary-200/70 dark:border-slate-800">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-ink">
        {title}
        <ChevronDown size={16} className="shrink-0 text-secondary-500 transition group-open:rotate-180" />
      </summary>
      <div className="border-t border-secondary-200/70 px-4 py-3 dark:border-slate-800">{children}</div>
    </details>
  );
}

/** The Cloudflare set-up steps, shown under the form and on the connect card. */
export function StorageSetupGuide({ id = 'store-storage-guide' }) {
  const { t } = useI18n();
  return (
    <Fold id={id} title={t('storeStorage.guide.title')}>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-secondary-700 dark:text-secondary-300">
        {GUIDE_STEPS.map((step) => <li key={step}>{t(`storeStorage.guide.${step}`)}</li>)}
      </ol>
    </Fold>
  );
}

/**
 * Connect or edit the bucket. "Test and connect" saves with isEnabled: true;
 * the server tests the keys first. Saved keys never come back, so the key
 * boxes stay empty and are sent only when typed again. On 422 the settings
 * were saved switched off: the form stays filled so one box can be fixed.
 */
export default function StorageForm({ isOpen, onClose, storage, client, readOnly = false, onStorageChange, onReadOnly }) {
  const { t } = useI18n();
  const [form, setForm] = useState(() => storageToForm(storage));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [savedOff, setSavedOff] = useState(false);
  const [result, setResult] = useState(null);
  const [done, setDone] = useState(false);
  // Fixed when the dialog opens, so the title does not change after a save.
  const [editing, setEditing] = useState(storage?.configured === true);

  // Fresh values each time the dialog opens; not while it is open, so a
  // refused save keeps what was typed.
  useEffect(() => {
    if (!isOpen) return;
    setForm(storageToForm(storage));
    setBusy(false);
    setError('');
    setSavedOff(false);
    setResult(null);
    setDone(false);
    setEditing(storage?.configured === true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const haveKeys = keysSaved(storage);
  const last = storage?.hint?.accessKeyIdEnd || '';
  const locked = busy || readOnly || done;

  const set = (field, value) => {
    setError('');
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    if (locked) return;
    const missing = storageFormMissing(form, storage);
    if (missing) {
      setError(t('storeStorage.form.required', { field: t(`storeStorage.form.${missing}`) }));
      document.getElementById(`store-storage-${missing}`)?.focus?.();
      return;
    }
    setBusy(true);
    setError('');
    setSavedOff(false);
    setResult(null);
    try {
      const response = await client.save(storageFormToBody(form, storage));
      if (response?.storage) onStorageChange?.(response.storage);
      setResult(response?.check || null);
      setDone(true);
    } catch (err) {
      const payload = err?.payload || {};
      if (payload.storage) onStorageChange?.(payload.storage);
      if (err?.status === 422 && payload.code === 'STORAGE_CHECK_FAILED') setSavedOff(true);
      if (storageReadOnlyError(err)) onReadOnly?.(err);
      setError(storageErrorText(err, t('storeStorage.loadFailed')));
    } finally {
      setBusy(false);
    }
  };

  const input = (field, props = {}) => (
    <input
      id={`store-storage-${field}`}
      className="input font-mono text-sm"
      value={form[field]}
      onChange={(event) => set(field, event.target.value)}
      disabled={locked}
      autoComplete="off"
      spellCheck={false}
      {...props}
    />
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={busy ? () => {} : onClose}
      title={editing ? t('storeStorage.form.editTitle') : t('storeStorage.form.connectTitle')}
      size="lg"
      showCloseButton={!busy}
      closeOnOverlayClick={!busy}
      footer={done ? (
        <button id="store-storage-close" type="button" className="btn-primary w-full sm:w-auto" onClick={onClose}>
          {t('storeStorage.form.close')}
        </button>
      ) : (
        <>
          <button type="button" className="btn-secondary w-full sm:w-auto" onClick={onClose} disabled={busy}>
            {t('storeStorage.form.cancel')}
          </button>
          <button
            id="store-storage-submit"
            type="submit"
            form="store-storage-form"
            className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            disabled={locked}
          >
            {busy ? t('storeStorage.form.testing') : t('storeStorage.form.submit')}
          </button>
        </>
      )}
    >
      <form id="store-storage-form" className="space-y-4" onSubmit={submit} noValidate>
        {done ? (
          <StorageCheckResult check={result || { ok: true }} successText={t('storeStorage.form.connected')} />
        ) : null}
        {busy ? <Notice tone="info" title={t('storeStorage.form.testing')} /> : null}
        {error ? (
          <div id="store-storage-error">
            <Notice tone="error" title={error} description={savedOff ? t('storeStorage.form.savedOff') : ''} />
          </div>
        ) : null}

        <Field id="store-storage-accountId" label={t('storeStorage.form.accountId')} help={t('storeStorage.form.accountIdHelp')}>
          {input('accountId', { placeholder: '0123456789abcdef0123456789abcdef', maxLength: 64 })}
        </Field>
        <Field id="store-storage-bucket" label={t('storeStorage.form.bucket')} help={t('storeStorage.form.bucketHelp')}>
          {input('bucket', { placeholder: 'kangaroo-media', maxLength: 63 })}
        </Field>
        <Field id="store-storage-publicBaseUrl" label={t('storeStorage.form.publicBaseUrl')} help={t('storeStorage.form.publicBaseUrlHelp')}>
          {input('publicBaseUrl', { type: 'url', inputMode: 'url', placeholder: 'https://media.yourshop.com' })}
        </Field>
        <div className="space-y-2">
          <div className="grid gap-4 md:grid-cols-2">
            <Field id="store-storage-accessKeyId" label={t('storeStorage.form.accessKeyId')}>
              {input('accessKeyId', {
                type: 'password',
                autoComplete: 'new-password',
                placeholder: haveKeys && last ? t('storeStorage.form.savedEndsIn', { last }) : '',
              })}
            </Field>
            <Field id="store-storage-secretAccessKey" label={t('storeStorage.form.secretAccessKey')}>
              {input('secretAccessKey', {
                type: 'password',
                autoComplete: 'new-password',
                placeholder: haveKeys ? t('storeStorage.form.savedSecret') : '',
              })}
            </Field>
          </div>
          <p className="text-xs text-secondary-500">{t('storeStorage.form.keysHelp')}</p>
        </div>

        <Fold id="store-storage-advanced" title={t('storeStorage.form.advanced')}>
          <div className="grid gap-4 md:grid-cols-2">
            <Field id="store-storage-jurisdiction" label={t('storeStorage.form.jurisdiction')} help={t('storeStorage.form.jurisdictionHelp')}>
              <select
                id="store-storage-jurisdiction"
                className="input"
                value={form.jurisdiction}
                onChange={(event) => set('jurisdiction', event.target.value)}
                disabled={locked}
              >
                {STORAGE_JURISDICTIONS.map((value) => (
                  <option key={value} value={value}>{t(`storeStorage.form.jurisdictions.${value}`)}</option>
                ))}
              </select>
            </Field>
            <Field id="store-storage-keyPrefix" label={t('storeStorage.form.keyPrefix')} help={t('storeStorage.form.keyPrefixHelp')}>
              {input('keyPrefix', { placeholder: 'pasalmanager', maxLength: 100 })}
            </Field>
          </div>
        </Fold>

        <StorageSetupGuide id="store-storage-form-guide" />
      </form>
    </Dialog>
  );
}
