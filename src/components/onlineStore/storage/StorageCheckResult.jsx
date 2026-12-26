import { useEffect, useState } from 'react';
import Notice from '@/components/ui/Notice';
import { useI18n } from '@/lib/i18n.jsx';

/**
 * The server's test result: refused or worked, its warnings, and whether the
 * test file opens from the public link (a tiny hidden picture is loaded).
 * A public link that fails is a warning only; the connection still counts.
 */
export default function StorageCheckResult({ check, successText = '' }) {
  const { t } = useI18n();
  const url = check?.ok ? check?.publicCheckUrl || '' : '';
  const [publicState, setPublicState] = useState(url ? 'checking' : '');

  useEffect(() => {
    setPublicState(url ? 'checking' : '');
  }, [url]);

  if (!check) return null;
  const warnings = Array.isArray(check.warnings) ? check.warnings.filter(Boolean) : [];

  if (!check.ok) {
    return (
      <Notice
        tone="error"
        title={check.error ? t('storeStorage.check.failed', { error: check.error }) : t('storeStorage.check.failedNoReason')}
      />
    );
  }

  return (
    <div className="space-y-2">
      <Notice tone="success" title={successText || t('storeStorage.check.ok')} />
      {url ? (
        <img
          key={url}
          src={url}
          alt=""
          aria-hidden="true"
          className="hidden"
          onLoad={() => setPublicState('ok')}
          onError={() => setPublicState('failed')}
        />
      ) : null}
      {publicState === 'checking' ? <p className="text-xs text-secondary-500">{t('storeStorage.check.publicChecking')}</p> : null}
      {publicState === 'ok' ? <p className="text-sm font-medium text-emerald-600 dark:text-emerald-300">{t('storeStorage.check.publicOk')}</p> : null}
      {publicState === 'failed' ? <Notice tone="warn" title={t('storeStorage.check.publicFailed')} /> : null}
      {warnings.map((warning) => (
        <Notice key={warning} tone="warn" title={warning} />
      ))}
    </div>
  );
}
