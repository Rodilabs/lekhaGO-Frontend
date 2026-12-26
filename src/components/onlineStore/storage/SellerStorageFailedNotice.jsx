import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { SELLER_STORAGE_FAILED_EVENT } from '@/lib/api';
import { useI18n } from '@/lib/i18n.jsx';
import { useOptionalSnackbar } from '@/lib/snackbar.jsx';
import { storageSettingsPath } from '@/lib/onlineStore/storage.js';

/**
 * When the shop's own bucket refuses an upload (502 SELLER_STORAGE_FAILED),
 * the upload screen shows the server's message as it always does. For the
 * owner this adds a snackbar with a "Check storage" link. Renders nothing.
 */
export default function SellerStorageFailedNotice({ enabled = false }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const snackbar = useOptionalSnackbar();
  const showSnackbar = snackbar?.showSnackbar;

  useEffect(() => {
    if (!enabled || typeof showSnackbar !== 'function') return undefined;
    const handle = (event) => {
      showSnackbar({
        id: 'seller-storage-failed',
        tone: 'error',
        title: t('storeStorage.uploadFailed.title'),
        description: event?.detail?.message || '',
        duration: 10_000,
        action: {
          label: t('storeStorage.uploadFailed.checkStorage'),
          onClick: () => navigate(storageSettingsPath()),
        },
      });
    };
    window.addEventListener(SELLER_STORAGE_FAILED_EVENT, handle);
    return () => window.removeEventListener(SELLER_STORAGE_FAILED_EVENT, handle);
  }, [enabled, navigate, showSnackbar, t]);

  return null;
}
