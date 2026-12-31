import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n.jsx';
import { useBusinessSettings } from '@/lib/business/businessSettings';
import {
  getGoldLoanAccess,
  goldLoanErrorText,
  hasGoldLoansAddon,
  isAddonRequiredError,
  markGoldLoansAddonGone,
} from '@/lib/goldLoans/access';
import { useGoldLoansAddonVersion } from '@/lib/goldLoans/useGoldLoansAddon';

/**
 * Access flags for the gold loan screens plus one error handler.
 *
 * A 403 ADDON_REQUIRED means the add-on was switched off: hide the menu,
 * tab and settings until the business profile loads again, reload it, and
 * (on a gold-loan page) leave for the dashboard. Any other error shows the
 * backend's own message.
 */
export function useGoldLoansModule({ leaveOnAddonGone = true } = {}) {
  useGoldLoansAddonVersion();
  const { canViewFeature, canManageFeature } = useAuth();
  const { businessProfile, reloadSettings } = useBusinessSettings();
  const { t } = useI18n();
  const navigate = useNavigate();

  const access = useMemo(
    () => getGoldLoanAccess(canViewFeature, canManageFeature),
    [canManageFeature, canViewFeature],
  );

  const handleError = useCallback((error, fallback) => {
    if (isAddonRequiredError(error)) {
      markGoldLoansAddonGone(businessProfile);
      reloadSettings?.();
      if (leaveOnAddonGone) {
        navigate('/app', {
          replace: true,
          state: { notice: { title: t('goldLoans.addonGone'), tone: 'warn' } },
        });
      }
      return '';
    }
    return goldLoanErrorText(error, fallback || 'Request failed');
  }, [businessProfile, leaveOnAddonGone, navigate, reloadSettings, t]);

  return {
    ...access,
    enabled: hasGoldLoansAddon(businessProfile),
    handleError,
  };
}
