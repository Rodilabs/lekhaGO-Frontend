import { useCallback } from 'react';
import { useI18n } from '@/lib/i18n';
import { useOptionalSnackbar } from '@/lib/snackbar';
import { printReceipt } from '@/lib/print/receiptPrinter';

/**
 * Prints a thermal receipt element: straight to the receipt printer when one
 * is connected, otherwise through the print window. Shows a short note when
 * the bill went to the printer, or when it had to fall back.
 */
export default function useReceiptPrint() {
  const { t } = useI18n();
  const snackbar = useOptionalSnackbar();

  return useCallback(
    async (source, { invoiceNo = '', prepareClone, notify = true, action } = {}) => {
      let result;
      try {
        result = await printReceipt(source, { prepareClone });
      } catch (error) {
        result = { mode: 'browser', error };
      }
      if (!notify) return result;
      if (result.mode === 'direct') {
        snackbar?.showSuccess({
          title: invoiceNo ? t('receiptPrinter.sent', { invoice: invoiceNo }) : t('receiptPrinter.sentNoNumber'),
          action,
        });
      } else if (result.error) {
        snackbar?.showError(t('receiptPrinter.fallback'));
      }
      return result;
    },
    [snackbar, t],
  );
}
