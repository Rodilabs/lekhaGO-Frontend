import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cloud, HardDrive, Loader2, Pencil, RefreshCw, Unplug } from 'lucide-react';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import Notice from '@/components/ui/Notice';
import Switch from '@/components/ui/Switch.jsx';
import StorageCheckResult from '@/components/onlineStore/storage/StorageCheckResult.jsx';
import StorageForm, { StorageSetupGuide } from '@/components/onlineStore/storage/StorageForm.jsx';
import StorageUsage from '@/components/onlineStore/storage/StorageUsage.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import {
  storageApi,
  storageCardState,
  storageErrorText,
  storageReadOnlyError,
} from '@/lib/onlineStore/storage.js';

const CARD_TONE = {
  connect: 'border-secondary-200/70 bg-surface/85 dark:border-slate-800',
  connected: 'border-emerald-300/70 bg-emerald-50/70 dark:border-emerald-400/30 dark:bg-emerald-500/10',
  off: 'border-secondary-200/70 bg-secondary-50/70 dark:border-slate-700 dark:bg-slate-800/40',
  failing: 'border-amber-300/70 bg-amber-50/70 dark:border-amber-400/30 dark:bg-amber-500/10',
};

const ICON_TONE = {
  connect: 'bg-primary/10 text-primary',
  connected: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  off: 'bg-secondary-100 text-secondary-500 dark:bg-slate-800 dark:text-secondary-300',
  failing: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
};

const ICONS = { connect: Cloud, connected: CheckCircle2, off: HardDrive, failing: AlertTriangle };

function ActionButton({ id, icon: Icon, label, busyLabel, busy, onClick, disabled, tone = 'secondary' }) {
  const className = tone === 'danger' ? 'btn-ghost text-rose-600' : tone === 'primary' ? 'btn-primary' : 'btn-secondary';
  return (
    <button id={id} type="button" className={`${className} inline-flex items-center gap-1.5`} onClick={onClick} disabled={disabled}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Icon size={15} />}
      {busy && busyLabel ? busyLabel : label}
    </button>
  );
}

/**
 * Own storage: where this shop's uploads go. Used by the shop owner
 * (Settings → Online store → Storage) and, with clientId, by the platform
 * admin on a client's page; both use the same answers.
 */
export default function StoragePanel({ clientId = '' }) {
  const { t } = useI18n();
  const client = useMemo(() => storageApi(clientId), [clientId]);
  const [storage, setStorage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [readOnlyText, setReadOnlyText] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [check, setCheck] = useState(null);
  const [usageComplete, setUsageComplete] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const clearNotes = () => {
    setError('');
    setMessage('');
    setCheck(null);
  };

  const handleError = (err) => {
    if (err?.payload?.storage) setStorage(err.payload.storage);
    if (storageReadOnlyError(err)) setReadOnlyText(storageErrorText(err));
    setError(storageErrorText(err, t('storeStorage.loadFailed')));
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const response = await client.get();
      setStorage(response?.storage || null);
      setReadOnlyText('');
    } catch (err) {
      if (storageReadOnlyError(err)) {
        setReadOnlyText(storageErrorText(err));
        setStorage(null);
      } else {
        setLoadError(storageErrorText(err, t('storeStorage.loadFailed')));
      }
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key, action) => {
    if (busy) return;
    setBusy(key);
    clearNotes();
    try {
      await action();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy('');
    }
  };

  const testAgain = () => run('check', async () => {
    const response = await client.check();
    if (response?.storage) setStorage(response.storage);
    setCheck(response?.check || null);
  });

  const refreshUsage = () => run('usage', async () => {
    const response = await client.usage();
    if (response?.storage) setStorage(response.storage);
    setUsageComplete(response?.complete === false ? false : null);
    setMessage(t('storeStorage.usage.refreshed'));
  });

  const switchOn = () => run('switch', async () => {
    const response = await client.save({ isEnabled: true });
    if (response?.storage) setStorage(response.storage);
    if (response?.check) setCheck(response.check);
    else setMessage(t('storeStorage.switchOn.done'));
  });

  const disconnect = async () => {
    setBusy('disconnect');
    clearNotes();
    try {
      const response = await client.remove();
      setStorage(response?.storage || { configured: false, status: 'not_connected', uploadsGoTo: 'platform' });
      setUsageComplete(null);
      setMessage(t('storeStorage.disconnect.done'));
      setConfirmOpen(false);
    } catch (err) {
      handleError(err);
      setConfirmOpen(false);
    } finally {
      setBusy('');
    }
  };

  if (loading && !storage) {
    return <p className="py-10 text-center text-sm text-secondary-500">{t('storeStorage.loading')}</p>;
  }

  if (loadError) {
    return (
      <div className="space-y-3">
        <Notice tone="error" title={loadError} />
        <button type="button" className="btn-secondary" onClick={load}>{t('storeStorage.retry')}</button>
      </div>
    );
  }

  const readOnly = Boolean(readOnlyText);
  const state = storageCardState(storage);
  const Icon = ICONS[state];
  const disabled = Boolean(busy) || readOnly;
  const lastError = storage?.lastError || '';

  const title = {
    connect: t('storeStorage.cards.connectTitle'),
    connected: t('storeStorage.cards.connectedTitle', { bucket: storage?.bucket || '' }),
    off: t('storeStorage.cards.offTitle'),
    failing: lastError
      ? t('storeStorage.cards.failingTitle', { error: lastError })
      : t('storeStorage.cards.failingTitleNoReason'),
  }[state];

  const editButton = (
    <ActionButton id="store-storage-edit" icon={Pencil} label={t('storeStorage.actions.edit')} onClick={() => { clearNotes(); setFormOpen(true); }} disabled={disabled} />
  );
  const testButton = (
    <ActionButton
      id="store-storage-test"
      icon={RefreshCw}
      label={t('storeStorage.actions.testAgain')}
      busyLabel={t('storeStorage.actions.testing')}
      busy={busy === 'check'}
      onClick={testAgain}
      disabled={disabled}
    />
  );
  const disconnectButton = (
    <ActionButton
      id="store-storage-disconnect"
      icon={Unplug}
      label={t('storeStorage.actions.disconnect')}
      onClick={() => { clearNotes(); setConfirmOpen(true); }}
      disabled={disabled}
      tone="danger"
    />
  );

  return (
    <div className="space-y-4" id="store-storage-panel">
      {readOnly ? <Notice tone="warn" title={readOnlyText} description={t('storeStorage.readOnly')} /> : null}

      <section className={`space-y-4 rounded-2xl border p-4 shadow-sm shadow-primary/10 ${CARD_TONE[state]}`} id={`store-storage-card-${state}`}>
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${ICON_TONE[state]}`}>
            <Icon size={18} />
          </div>
          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
            <p className={`break-words text-sm font-semibold ${
              state === 'connected' ? 'text-emerald-800 dark:text-emerald-200'
                : state === 'failing' ? 'text-amber-800 dark:text-amber-200'
                  : 'text-ink'
            }`}
            >
              {title}
            </p>
            {state === 'connect' ? (
              <>
                <p className="text-sm text-secondary-600 dark:text-secondary-300">{t('storeStorage.cards.connectLine1')}</p>
                <p className="text-sm text-secondary-600 dark:text-secondary-300">{t('storeStorage.cards.connectLine2')}</p>
              </>
            ) : null}
            {state === 'failing' ? (
              <p className="text-sm text-amber-800/90 dark:text-amber-200/90">{t('storeStorage.cards.failingLine')}</p>
            ) : null}
            {state !== 'connect' ? (
              <dl className="grid gap-x-4 gap-y-0.5 pt-1 text-xs text-secondary-500 sm:grid-cols-[auto_1fr]">
                <dt>{t('storeStorage.cards.bucket')}</dt>
                <dd className="break-all font-mono text-secondary-700 dark:text-secondary-300">{storage?.bucket || '—'}</dd>
                <dt>{t('storeStorage.cards.publicLink')}</dt>
                <dd className="break-all font-mono text-secondary-700 dark:text-secondary-300">{storage?.publicBaseUrl || '—'}</dd>
                {storage?.hint?.accessKeyIdEnd ? (
                  <dd className="sm:col-span-2">{t('storeStorage.cards.keyEnds', { last: storage.hint.accessKeyIdEnd })}</dd>
                ) : null}
              </dl>
            ) : null}
          </div>
        </div>

        {state === 'off' ? (
          <Switch
            id="store-storage-enabled"
            checked={false}
            onChange={(value) => { if (value) switchOn(); }}
            label={busy === 'switch' ? t('storeStorage.actions.testing') : t('storeStorage.cards.offSwitch')}
            hint={t('storeStorage.cards.offSwitchHint')}
            disabled={disabled}
          />
        ) : null}

        {state === 'connected' ? <StorageUsage usage={storage?.usage} complete={usageComplete} /> : null}

        <div className="flex flex-wrap gap-2">
          {state === 'connect' ? (
            <ActionButton
              id="store-storage-connect"
              icon={Cloud}
              label={t('storeStorage.actions.connect')}
              onClick={() => { clearNotes(); setFormOpen(true); }}
              disabled={disabled}
              tone="primary"
            />
          ) : null}
          {state === 'connected' ? (
            <>
              {testButton}
              <ActionButton
                id="store-storage-usage-refresh"
                icon={HardDrive}
                label={t('storeStorage.actions.refreshUsage')}
                busyLabel={t('storeStorage.actions.counting')}
                busy={busy === 'usage'}
                onClick={refreshUsage}
                disabled={disabled}
              />
              {editButton}
              {disconnectButton}
            </>
          ) : null}
          {state === 'failing' ? (
            <>
              {testButton}
              {editButton}
              {disconnectButton}
            </>
          ) : null}
          {state === 'off' ? (
            <>
              {editButton}
              {disconnectButton}
            </>
          ) : null}
        </div>
      </section>

      {error ? <Notice tone="error" title={error} /> : null}
      {message ? <Notice tone="success" title={message} /> : null}
      {check ? <StorageCheckResult check={check} /> : null}

      {state === 'connect' ? <StorageSetupGuide /> : null}

      <StorageForm
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        storage={storage}
        client={client}
        readOnly={readOnly}
        onStorageChange={(next) => {
          setStorage(next);
          setUsageComplete(null);
        }}
        onReadOnly={(err) => setReadOnlyText(storageErrorText(err))}
      />

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={disconnect}
        confirming={busy === 'disconnect'}
        title={t('storeStorage.disconnect.title')}
        description={t('storeStorage.disconnect.body')}
        confirmLabel={t('storeStorage.disconnect.confirm')}
      />
    </div>
  );
}
