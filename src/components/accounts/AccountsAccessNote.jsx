import { Lock } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { FEATURE_DISABLED } from '@/lib/accounts/access.js';

/**
 * Shown in place of a report the person may not open: cost prices are hidden
 * from them, or the platform has switched Reports off for this shop.
 */
export default function AccountsAccessNote({ code, message }) {
  const { t } = useI18n();
  const disabled = code === FEATURE_DISABLED;
  return (
    <div className="card flex items-start gap-3">
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300">
        <Lock size={18} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-ink dark:text-slate-100">
          {disabled ? t('accounts.access.featureDisabled') : t('accounts.access.costHiddenTitle')}
        </p>
        {disabled ? (
          message ? <p className="mt-1 text-sm text-secondary-600 dark:text-secondary-300">{message}</p> : null
        ) : (
          <p className="mt-1 text-sm text-secondary-600 dark:text-secondary-300">
            {message || t('accounts.access.costHiddenBody')}
          </p>
        )}
      </div>
    </div>
  );
}
